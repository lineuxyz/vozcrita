import { join } from 'node:path'
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  nativeTheme,
  Notification,
  safeStorage,
  session
} from 'electron'
import { EVENTS, type AppInfo, type RecorderStatus } from '@shared/api'
import type { Settings } from '@shared/settings'
import icon from '../../resources/icon.png?asset'
import { createCommandRouter, type CommandRouter } from './app/command-router'
import { createCore, type Core } from './app/core'
import { createLogger, type Logger } from './app/logger'
import { configureMedia } from './app/media'
import { createMeetingWatch, type MeetingWatch } from './app/meeting-watch'
import { createShortcutBinding, type ShortcutBinding } from './app/shortcut'
import { createAppTray, type AppTray } from './app/tray'
import type { TrayInput } from './app/tray-menu'
import { createMainWindow } from './app/window'
import { toIpcResult } from './ipc/envelope'
import type { Handlers } from './ipc/handlers'
import { createTrustCheck, type TrustCheck } from './ipc/trust'
import type { SecretBox } from './storage/api-key-vault'

const APP_ID = 'app.vozcrita.desktop'
const HELPER_NAME = 'mic-users'
const NOT_RECORDING: RecorderStatus = { phase: 'idle', kind: null }

const devServerUrl = (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) || null
const rendererFile = join(__dirname, '../renderer/index.html')
const isTrusted: TrustCheck = createTrustCheck({ devServerUrl, rendererFile })

let mainWindow: BrowserWindow | null = null
/**
 * The icon in the menu bar or system tray; null until the app has started. Kept
 * here for as long as the app runs: a tray nothing refers to is thrown away by
 * the garbage collector, and its icon disappears with it.
 */
let appTray: AppTray | null = null
let isQuitting = false
/** False while the window's page loads, and after it crashed: it cannot take commands then. */
let isPageListening = false
/** Set once the app has started: reports a problem, or drops recordings a window left behind. */
let logProblem: (message: string, error: unknown) => void = () => undefined
let dropOpenRecordings: () => void = () => undefined

// Chromium on Linux only captures what the computer is playing with this switch,
// and it has to be set before the app is ready.
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('enable-features', 'PulseaudioLoopbackForScreenShare')
}

/**
 * On Linux with no keyring running, Electron "encrypts" with a password that is
 * the same on every computer. That protects nothing, so the key is not stored.
 */
const WEAK_LINUX_BACKENDS: ReadonlySet<string> = new Set(['basic_text', 'unknown'])

function canKeepSecrets(): boolean {
  if (!safeStorage.isEncryptionAvailable()) return false
  if (process.platform !== 'linux') return true
  return !WEAK_LINUX_BACKENDS.has(safeStorage.getSelectedStorageBackend())
}

const secretBox: SecretBox = {
  isAvailable: canKeepSecrets,
  encrypt: (plainText) => safeStorage.encryptString(plainText),
  decrypt: (cipher) => safeStorage.decryptString(cipher)
}

function appInfo(): AppInfo {
  const platform =
    process.platform === 'darwin' || process.platform === 'win32' ? process.platform : 'linux'
  return { platform, version: app.getVersion() }
}

function broadcast(channel: string, payload: unknown): void {
  BrowserWindow.getAllWindows()
    .filter((window) => !window.isDestroyed())
    .forEach((window) => window.webContents.send(channel, payload))
}

function notify(body: string, onClick?: () => void): void {
  if (!Notification.isSupported()) return
  const notification = new Notification({ title: 'Vozcrita', body, silent: true })
  if (onClick) notification.on('click', onClick)
  notification.show()
}

function openWindow(): BrowserWindow {
  const window = createMainWindow({
    preloadPath: join(__dirname, '../preload/index.js'),
    devServerUrl,
    rendererFile,
    iconPath: icon,
    isTrusted,
    onLoadFailed: (error) => logProblem('Could not load the interface', error)
  })
  // A page that crashed, reloaded or closed can no longer finish its recording.
  window.webContents.on('render-process-gone', () => dropOpenRecordings())
  window.webContents.on('did-start-loading', () => dropOpenRecordings())
  // On macOS the app keeps living in the Dock, and on Windows in the system
  // tray, so closing only hides the window and a recording in progress is not lost.
  window.on('close', (event) => {
    if (isQuitting || !livesOnWithoutWindow()) return
    event.preventDefault()
    window.hide()
  })
  // Windows logging off or shutting down (the event only exists there): from
  // here on the window must close for real, or it would hold the session back.
  window.on('session-end', () => {
    isQuitting = true
  })
  return window
}

/**
 * Whether closing the window leaves the app running. On Windows that takes a
 * tray icon to bring the window back from; Linux may have no tray, so there
 * closing the window still quits.
 */
function livesOnWithoutWindow(): boolean {
  if (process.platform === 'darwin') return true
  return process.platform === 'win32' && appTray?.isAvailable === true
}

function liveWindow(): BrowserWindow | null {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
}

function showWindow(): void {
  const window = liveWindow()
  if (!window) {
    mainWindow = openWindow()
    return
  }
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
}

async function copyText(text: string): Promise<void> {
  await clipboard.writeText(text)
  if (!mainWindow?.isFocused()) notify('Texto copiado. É só colar.')
}

/**
 * Delivers the global shortcut and the tray menu to the interface. The shortcut
 * works from any app; the window appears without taking the keyboard away.
 */
const commands: CommandRouter = createCommandRouter({
  hasWindow: () => liveWindow() !== null,
  isVisible: () => liveWindow()?.isVisible() ?? false,
  isListening: () => liveWindow() !== null && isPageListening,
  open: () => {
    mainWindow = openWindow()
  },
  revive: () => {
    const contents = liveWindow()?.webContents
    // A page that is only loading will say so when it is done; a crashed one never will.
    if (contents?.isCrashed()) contents.reload()
  },
  showInactive: () => liveWindow()?.showInactive(),
  showInFront: showWindow,
  send: (command) => broadcast(EVENTS.command, command)
})

function registerHandlers(handlers: Handlers, logger: Logger): void {
  Object.entries(handlers).forEach(([channel, handler]) => {
    ipcMain.handle(channel, (event, ...args: unknown[]) =>
      toIpcResult(
        () => {
          if (!isTrusted(event.senderFrame?.url ?? '')) throw new Error('Untrusted sender')
          return handler(...args)
        },
        (error) => logger.error(`Request ${channel} failed`, error)
      )
    )
  })
}

function macHelperPath(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'bin', HELPER_NAME)
    : join(app.getAppPath(), 'resources', 'bin', HELPER_NAME)
}

/**
 * The tray images are plain files, not bundled assets: Electron recognises the
 * macOS template image and its `@2x` twin by their file names, which bundling
 * would change. Packaged, electron-builder copies them beside the app.
 */
function trayImagesDirectory(): string {
  return app.isPackaged ? join(process.resourcesPath, 'tray') : join(app.getAppPath(), 'resources')
}

function openTray(logger: Logger, initial: TrayInput): AppTray {
  return createAppTray({
    imagesDirectory: trayImagesDirectory(),
    platform: process.platform,
    logger,
    initial,
    onCommand: commands.run,
    onShowWindow: showWindow,
    // The same request as the system's own "quit": `before-quit` does the tidying up.
    onQuit: () => app.quit()
  })
}

function start(): void {
  const logger = createLogger({ filePath: join(app.getPath('logs'), 'vozcrita.log') })
  const shortcut: ShortcutBinding = createShortcutBinding(
    () => commands.run('toggle-dictation'),
    logger
  )
  const meetings: MeetingWatch = createMeetingWatch({
    macHelperPath: macHelperPath(),
    logger,
    broadcast,
    onDetectedInBackground: (appName) => {
      if (mainWindow?.isFocused()) return
      notify(`Chamada em andamento (${appName}). Clique para gravar e anotar.`, showWindow)
    }
  })

  /** Answers false when the system refused the shortcut; everything else always applies. */
  function applySettings(settings: Settings): boolean {
    nativeTheme.themeSource = settings.theme
    meetings.setEnabled(settings.meetingDetection)
    const isShortcutAccepted = shortcut.apply(settings.dictationShortcut)
    // The tray shows the shortcut in effect, and the speech model may have changed too.
    appTray?.update({ shortcut: shortcut.current(), canRecord: core.canRecord() })
    return isShortcutAccepted
  }

  const core: Core = createCore({
    databasePath: join(app.getPath('userData'), 'vozcrita.db'),
    modelsDirectory: join(app.getPath('userData'), 'models'),
    secretBox,
    logger,
    broadcast,
    copyText,
    appInfo,
    onSettingsChanged: applySettings,
    onRecorderStatus: (status) => {
      appTray?.update({ status })
      // The interface reports as soon as it is on screen: from then on it takes commands.
      isPageListening = true
      commands.pageIsListening()
    },
    onSpeechStatus: (status) => appTray?.update({ canRecord: status.state === 'ready' })
  })

  logProblem = logger.error
  dropOpenRecordings = () => {
    isPageListening = false
    core.cancelSessions()
    // The page that was recording is gone, and can no longer say that it stopped.
    appTray?.update({ status: NOT_RECORDING })
  }
  app.setAppUserModelId(APP_ID)
  configureMedia(session.defaultSession, { isTrusted, logger })
  registerHandlers(core.handlers, logger)
  applySettings(core.getSettings())
  mainWindow = openWindow()
  appTray = openTray(logger, {
    status: NOT_RECORDING,
    canRecord: core.canRecord(),
    shortcut: shortcut.current()
  })

  app.on('activate', showWindow)
  app.on('second-instance', showWindow)
  // Quitting waits for the speech model to be freed and the database to be
  // closed; Electron does not wait for promises on its own.
  let shutdown: Promise<void> | null = null
  let hasShutDown = false
  app.on('before-quit', (event) => {
    isQuitting = true
    if (hasShutDown) return
    event.preventDefault()
    shutdown ??= shutDown()
  })

  async function shutDown(): Promise<void> {
    shortcut.release()
    meetings.setEnabled(false)
    core.cancelSessions()
    try {
      await core.dispose()
    } catch (error: unknown) {
      logger.error('Could not shut down cleanly', error)
    } finally {
      hasShutDown = true
      // Not from inside the event that asked to quit. When there is nothing to
      // wait for, this line runs while Electron is still handling that first
      // request, and Electron then takes its answer ("not yet") as the final
      // one: the windows close and the app stays running.
      setImmediate(() => app.quit())
    }
  }
  logger.info(`Vozcrita ${app.getVersion()} started`)
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
  // Covers a failure inside `start` too (a database that cannot be opened, for
  // instance): without this the app would keep running with no window at all.
  app
    .whenReady()
    .then(start)
    .catch((error: unknown) => {
      const reason = error instanceof Error ? error.message : String(error)
      process.stderr.write(`Vozcrita could not start: ${reason}\n`)
      dialog.showErrorBox('O Vozcrita não conseguiu abrir', reason)
      app.exit(1)
    })
}
