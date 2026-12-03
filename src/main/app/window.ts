import { BrowserWindow, nativeTheme, shell } from 'electron'
import type { TrustCheck } from '../ipc/trust'

export interface WindowOptions {
  readonly preloadPath: string
  readonly devServerUrl: string | null
  readonly rendererFile: string
  readonly iconPath: string
  readonly isTrusted: TrustCheck
  /** Called when the interface itself cannot be loaded. */
  readonly onLoadFailed: (error: unknown) => void
}

const WINDOW_SIZE = { width: 1080, height: 720, minWidth: 820, minHeight: 520 } as const

/** Matches the page background, so the window does not flash white while loading. */
const BACKGROUND = { light: '#FFFFFF', dark: '#17181B' } as const

function isWebLink(url: string): boolean {
  return url.startsWith('https://')
}

export function createMainWindow(options: WindowOptions): BrowserWindow {
  const window = new BrowserWindow({
    ...WINDOW_SIZE,
    show: false,
    title: 'Vozcrita',
    backgroundColor: nativeTheme.shouldUseDarkColors ? BACKGROUND.dark : BACKGROUND.light,
    autoHideMenuBar: true,
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 18, y: 18 } }
      : {}),
    ...(process.platform === 'linux' ? { icon: options.iconPath } : {}),
    webPreferences: {
      preload: options.preloadPath,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      // Recording goes on while the window is hidden behind the app being dictated into.
      backgroundThrottling: false
    }
  })

  window.once('ready-to-show', () => window.show())

  // The interface is a single page: links open in the browser, and nothing navigates away.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isWebLink(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event, url) => {
    if (!options.isTrusted(url)) event.preventDefault()
  })

  const loading = options.devServerUrl
    ? window.loadURL(options.devServerUrl)
    : window.loadFile(options.rendererFile)
  loading.catch(options.onLoadFailed)
  return window
}
