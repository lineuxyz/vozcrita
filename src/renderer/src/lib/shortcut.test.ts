import { describe, expect, test } from 'vitest'
import { acceleratorFromKeys, shortcutKeys, shortcutLabel, type KeyPress } from './shortcut'

function press(overrides: Partial<KeyPress>): KeyPress {
  return {
    code: 'Space',
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    ...overrides
  }
}

describe('shortcutLabel', () => {
  test('uses the Mac symbols on macOS', () => {
    expect(shortcutLabel('CommandOrControl+Shift+Space', 'darwin')).toBe('⌘ ⇧ Espaço')
    expect(shortcutLabel('Control+Alt+D', 'darwin')).toBe('⌃ ⌥ D')
  })

  test('spells the keys out on Windows and Linux', () => {
    expect(shortcutLabel('CommandOrControl+Shift+Space', 'win32')).toBe('Ctrl + Shift + Espaço')
    expect(shortcutLabel('Alt+F9', 'linux')).toBe('Alt + F9')
  })
})

describe('shortcutKeys', () => {
  test('gives one entry per key, to be drawn as separate key caps', () => {
    expect(shortcutKeys('CommandOrControl+Shift+Space', 'darwin')).toEqual(['⌘', '⇧', 'Espaço'])
    expect(shortcutKeys('Control+Alt+D', 'win32')).toEqual(['Ctrl', 'Alt', 'D'])
  })
})

describe('acceleratorFromKeys', () => {
  test('builds an accelerator from a key held with modifiers', () => {
    expect(acceleratorFromKeys(press({ metaKey: true, shiftKey: true }), 'darwin')).toBe(
      'Command+Shift+Space'
    )
    expect(acceleratorFromKeys(press({ code: 'KeyD', ctrlKey: true, altKey: true }), 'win32')).toBe(
      'Control+Alt+D'
    )
    expect(acceleratorFromKeys(press({ code: 'Digit1', altKey: true }), 'linux')).toBe('Alt+1')
    expect(acceleratorFromKeys(press({ code: 'F9', ctrlKey: true }), 'linux')).toBe('Control+F9')
  })

  test('refuses a key with no Command, Control or Alt, which would hijack typing', () => {
    expect(acceleratorFromKeys(press({ code: 'KeyD' }), 'darwin')).toBeNull()
    expect(acceleratorFromKeys(press({ code: 'KeyD', shiftKey: true }), 'darwin')).toBeNull()
  })

  test('waits while only modifiers are down, and ignores keys it cannot bind', () => {
    expect(
      acceleratorFromKeys(press({ code: 'ShiftLeft', metaKey: true, shiftKey: true }), 'darwin')
    ).toBeNull()
    expect(acceleratorFromKeys(press({ code: 'Backquote', metaKey: true }), 'darwin')).toBeNull()
  })
})
