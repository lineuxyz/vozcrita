import type { AppInfo } from '@shared/api'

type Platform = AppInfo['platform']

/** The parts of a keyboard event that decide a shortcut. */
export interface KeyPress {
  readonly code: string
  readonly metaKey: boolean
  readonly ctrlKey: boolean
  readonly altKey: boolean
  readonly shiftKey: boolean
}

const MAC_SYMBOLS: Readonly<Record<string, string>> = {
  CommandOrControl: '⌘',
  Command: '⌘',
  Control: '⌃',
  Alt: '⌥',
  Shift: '⇧'
}

const SPELLED_OUT: Readonly<Record<string, string>> = {
  CommandOrControl: 'Ctrl',
  Control: 'Ctrl',
  Super: 'Win'
}

const KEY_NAMES: Readonly<Record<string, string>> = { Space: 'Espaço' }

const LETTER = /^Key([A-Z])$/
const DIGIT = /^Digit([0-9])$/
const FUNCTION_KEY = /^F([1-9]|1[0-9]|2[0-4])$/

/** The keys of a shortcut, one by one, named in the conventions of the person's system. */
export function shortcutKeys(accelerator: string, platform: Platform): readonly string[] {
  const names = platform === 'darwin' ? MAC_SYMBOLS : SPELLED_OUT
  return accelerator.split('+').map((part) => names[part] ?? KEY_NAMES[part] ?? part)
}

/** A shortcut as one piece of text, for sentences and for screen readers. */
export function shortcutLabel(accelerator: string, platform: Platform): string {
  return shortcutKeys(accelerator, platform).join(platform === 'darwin' ? ' ' : ' + ')
}

function keyName(code: string): string | null {
  if (code === 'Space') return 'Space'
  return LETTER.exec(code)?.[1] ?? DIGIT.exec(code)?.[1] ?? FUNCTION_KEY.exec(code)?.[0] ?? null
}

/**
 * Turns a key press into an Electron accelerator. Returns null until the press
 * is a usable shortcut: a letter, digit, space or function key held together
 * with Command, Control or Alt.
 */
export function acceleratorFromKeys(press: KeyPress, platform: Platform): string | null {
  const key = keyName(press.code)
  if (!key) return null
  if (!press.metaKey && !press.ctrlKey && !press.altKey) return null

  const meta = platform === 'darwin' ? 'Command' : 'Super'
  const modifiers = [
    press.metaKey ? meta : null,
    press.ctrlKey ? 'Control' : null,
    press.altKey ? 'Alt' : null,
    press.shiftKey ? 'Shift' : null
  ].filter((part): part is string => part !== null)

  return [...modifiers, key].join('+')
}
