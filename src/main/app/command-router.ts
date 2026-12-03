import type { AppCommand } from '@shared/api'

/** The little the router needs from the app's window; `index.ts` supplies the real one. */
export interface WindowControl {
  /** True when a window exists, even a hidden one. */
  hasWindow(): boolean
  isVisible(): boolean
  /** True once the window's page has said it takes commands; false while it loads or after a crash. */
  isListening(): boolean
  /** Opens a window. Its page says when it is listening (see `pageIsListening`). */
  open(): void
  /** Gets a window whose page is not listening back on its feet: reloads it if it crashed. */
  revive(): void
  /** Shows the window without taking the keyboard away from the app in use. */
  showInactive(): void
  /** Shows the window and brings it to the front. */
  showInFront(): void
  send(command: AppCommand): void
}

export interface CommandRouter {
  run(command: AppCommand): void
  /** To be called when a page starts taking commands: it gets the one asked for meanwhile. */
  pageIsListening(): void
}

/** Commands the person can only follow up on by looking at the window. */
const NEEDS_THE_WINDOW_IN_FRONT: ReadonlySet<AppCommand> = new Set([
  'start-meeting',
  'open-settings'
])

/** Commands about a recording in progress, which only a page already listening can have. */
const ACTS_ON_A_RECORDING: ReadonlySet<AppCommand> = new Set(['toggle-pause', 'stop-recording'])

/**
 * Delivers what the person asked for outside the window (the global shortcut,
 * the tray menu) to the interface, getting the window ready first. A command
 * asked of a page that cannot hear it yet is kept until the page says it can.
 */
export function createCommandRouter(windows: WindowControl): CommandRouter {
  /** Asked for while no page was listening. Only the latest wish counts. */
  let waiting: AppCommand | null = null

  function present(command: AppCommand): void {
    if (NEEDS_THE_WINDOW_IN_FRONT.has(command)) {
      windows.showInFront()
    } else if (command === 'toggle-dictation' && !windows.isVisible()) {
      // Dictation goes into another app: the window appears, the keyboard stays there.
      windows.showInactive()
    }
  }

  return {
    run(command) {
      if (windows.isListening()) {
        present(command)
        windows.send(command)
        return
      }
      if (ACTS_ON_A_RECORDING.has(command)) return
      waiting = command
      if (!windows.hasWindow()) {
        windows.open()
        return
      }
      windows.revive()
      present(command)
    },
    pageIsListening() {
      if (!waiting) return
      const command = waiting
      waiting = null
      windows.send(command)
    }
  }
}
