import { globalShortcut } from 'electron'
import type { Logger } from './logger'

export interface ShortcutBinding {
  /**
   * Binds the accelerator, replacing whichever was bound before. Answers false,
   * and keeps the previous one, when the system refuses the new combination.
   */
  apply(accelerator: string): boolean
  /** The accelerator the system accepted, or null while no shortcut is bound. */
  current(): string | null
  release(): void
}

/** Keeps one system-wide shortcut registered and follows changes to it. */
export function createShortcutBinding(onPress: () => void, logger: Logger): ShortcutBinding {
  let current: string | null = null

  function release(): void {
    if (current) globalShortcut.unregister(current)
    current = null
  }

  function apply(accelerator: string): boolean {
    if (accelerator === current) return true
    try {
      // The new combination is taken first and the old one dropped only then,
      // so a refused change never leaves the person without a shortcut.
      // `register` answers false when another app already owns the combination.
      if (!globalShortcut.register(accelerator, onPress)) {
        logger.error('Shortcut unavailable', new Error(`${accelerator} is taken by another app`))
        return false
      }
    } catch (error: unknown) {
      logger.error(`Shortcut "${accelerator}" is not valid`, error)
      return false
    }
    release()
    current = accelerator
    return true
  }

  return { apply, current: () => current, release }
}
