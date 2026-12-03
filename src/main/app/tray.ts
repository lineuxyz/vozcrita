import { join } from 'node:path'
import {
  Menu,
  nativeImage,
  Tray,
  type MenuItemConstructorOptions,
  type NativeImage
} from 'electron'
import type { AppCommand } from '@shared/api'
import type { Logger } from './logger'
import { describeTray, type TrayInput, type TrayMenuItem } from './tray-menu'

export interface TrayActions {
  readonly onCommand: (command: AppCommand) => void
  readonly onShowWindow: () => void
  readonly onQuit: () => void
}

export interface TrayOptions extends TrayActions {
  /** Folder holding the tray images written by scripts/build-icons.mjs. */
  readonly imagesDirectory: string
  readonly platform: NodeJS.Platform
  readonly logger: Logger
  /** What to show until the first change comes in. */
  readonly initial: TrayInput
}

export interface AppTray {
  /** False when the system has no tray; the app then works without one. */
  readonly isAvailable: boolean
  /** Follows a change in the recording, the shortcut or the speech model. */
  update(change: Partial<TrayInput>): void
}

/**
 * macOS: a "template" image, which the system paints light or dark. The name has
 * to end in `Template`, and the `@2x` file beside it is picked up for sharp screens.
 */
const MAC_IMAGE = 'trayTemplate.png'
/** Windows: one file with an image for each screen scale. */
const WINDOWS_IMAGE = 'tray.ico'
const COLOUR_IMAGE = 'tray.png'

const NO_TRAY: AppTray = { isAvailable: false, update: () => undefined }

/** Image files to try, best first. */
function imageNames(platform: NodeJS.Platform): readonly string[] {
  if (platform === 'darwin') return [MAC_IMAGE]
  if (platform === 'win32') return [WINDOWS_IMAGE, COLOUR_IMAGE]
  return [COLOUR_IMAGE]
}

function loadImage(directory: string, platform: NodeJS.Platform): NativeImage {
  for (const name of imageNames(platform)) {
    // A file that is missing or unreadable comes back as an empty image, not an error.
    const image = nativeImage.createFromPath(join(directory, name))
    if (!image.isEmpty()) return image
  }
  throw new Error(`No tray image could be read from ${directory}`)
}

function toMenuEntry(item: TrayMenuItem, actions: TrayActions): MenuItemConstructorOptions {
  switch (item.type) {
    case 'separator':
      return { type: 'separator' }
    case 'status':
      return { label: item.label, enabled: false }
    case 'show-window':
      return { label: item.label, click: () => actions.onShowWindow() }
    case 'quit':
      return { label: item.label, click: () => actions.onQuit() }
    case 'command':
      return {
        label: item.label,
        enabled: item.isEnabled,
        click: () => actions.onCommand(item.command),
        // Only shown beside the label: the shortcut itself is bound system-wide
        // (see shortcut.ts), and binding it here too would run it twice.
        ...(item.acceleratorHint
          ? { accelerator: item.acceleratorHint, registerAccelerator: false }
          : {})
      }
  }
}

function isSameInput(one: TrayInput, other: TrayInput): boolean {
  return (
    one.status.phase === other.status.phase &&
    one.status.kind === other.status.kind &&
    one.canRecord === other.canRecord &&
    one.shortcut === other.shortcut
  )
}

function openTray(options: TrayOptions): Tray | null {
  try {
    return new Tray(loadImage(options.imagesDirectory, options.platform))
  } catch (error: unknown) {
    // Some Linux desktops have no tray at all. The window does everything the
    // tray does, so the app carries on without one.
    options.logger.error('No tray icon; carrying on without one', error)
    return null
  }
}

/** Keeps a tray that exists showing the current state. */
function keepUpToDate(tray: Tray, options: TrayOptions): AppTray {
  const { platform, logger } = options
  let shown: TrayInput = options.initial

  function render(): void {
    const model = describeTray(shown)
    try {
      tray.setToolTip(model.tooltip)
      // Only the macOS menu bar has room for text beside the icon.
      if (platform === 'darwin') tray.setTitle(model.title)
      // Linux only notices a changed menu when it is set again, so it is rebuilt whole.
      const template = model.items.map((item) => toMenuEntry(item, options))
      tray.setContextMenu(Menu.buildFromTemplate(template))
    } catch (error: unknown) {
      // A tray that stopped answering must not fail a recording or a settings change.
      logger.error('Could not update the tray', error)
    }
  }

  // macOS opens the menu on any click and Linux has no click at all. Windows
  // opens the menu on a right click only; there a left click brings the app back.
  if (platform === 'win32') tray.on('click', () => options.onShowWindow())
  render()

  return {
    isAvailable: true,
    update(change) {
      const next: TrayInput = { ...shown, ...change }
      if (isSameInput(next, shown)) return
      shown = next
      render()
    }
  }
}

/**
 * The icon in the macOS menu bar or in the Windows/Linux system tray: it says
 * whether the app is recording and offers the actions that fit the moment.
 */
export function createAppTray(options: TrayOptions): AppTray {
  const tray = openTray(options)
  return tray ? keepUpToDate(tray, options) : NO_TRAY
}
