import { describe, expect, test } from 'vitest'
import { RECORDER_PHASES, type RecorderStatus } from '@shared/api'
import { describeTray, type TrayInput, type TrayMenuItem } from './tray-menu'

const SHORTCUT = 'CommandOrControl+Shift+Space'
const IDLE: RecorderStatus = { phase: 'idle', kind: null }

function input(patch: Partial<TrayInput> = {}): TrayInput {
  return { status: IDLE, canRecord: true, shortcut: SHORTCUT, ...patch }
}

function itemsFor(patch: Partial<TrayInput> = {}): readonly TrayMenuItem[] {
  return describeTray(input(patch)).items
}

/** What every menu ends with, whatever is going on. */
const ALWAYS: readonly TrayMenuItem[] = [
  { type: 'separator' },
  { type: 'show-window', label: 'Abrir o Vozcrita' },
  {
    type: 'command',
    label: 'Ajustes…',
    command: 'open-settings',
    isEnabled: true,
    acceleratorHint: null
  },
  { type: 'separator' },
  { type: 'quit', label: 'Sair do Vozcrita' }
]

const EVERY_STATUS: readonly RecorderStatus[] = RECORDER_PHASES.flatMap((phase) => [
  { phase, kind: null },
  { phase, kind: 'dictation' as const },
  { phase, kind: 'meeting' as const }
])

describe('tray menu', () => {
  test('offers a dictation and a meeting while nothing is being recorded', () => {
    const items = itemsFor()

    expect(items).toEqual([
      { type: 'status', label: 'Pronto para ouvir' },
      {
        type: 'command',
        label: 'Novo ditado',
        command: 'toggle-dictation',
        isEnabled: true,
        acceleratorHint: SHORTCUT
      },
      {
        type: 'command',
        label: 'Gravar reunião',
        command: 'start-meeting',
        isEnabled: true,
        acceleratorHint: null
      },
      ...ALWAYS
    ])
  })

  test('says the speech model is missing and greys out recording until it is downloaded', () => {
    const items = itemsFor({ canRecord: false })

    expect(items.slice(0, 3)).toEqual([
      { type: 'status', label: 'Falta baixar o modelo de voz' },
      expect.objectContaining({ label: 'Novo ditado', isEnabled: false }),
      expect.objectContaining({ label: 'Gravar reunião', isEnabled: false })
    ])
    expect(items.slice(3)).toEqual(ALWAYS)
  })

  test('shows no shortcut beside the dictation when the system has none bound', () => {
    const items = itemsFor({ shortcut: null })

    expect(items[1]).toMatchObject({ label: 'Novo ditado', acceleratorHint: null })
  })

  test('offers to pause or finish a dictation being recorded, with the shortcut that ends it', () => {
    const items = itemsFor({ status: { phase: 'recording', kind: 'dictation' } })

    expect(items).toEqual([
      { type: 'status', label: 'Gravando ditado' },
      {
        type: 'command',
        label: 'Pausar',
        command: 'toggle-pause',
        isEnabled: true,
        acceleratorHint: null
      },
      {
        type: 'command',
        label: 'Terminar ditado',
        command: 'stop-recording',
        isEnabled: true,
        acceleratorHint: SHORTCUT
      },
      ...ALWAYS
    ])
  })

  test('offers to pause or finish a meeting being recorded, without the dictation shortcut', () => {
    const items = itemsFor({ status: { phase: 'recording', kind: 'meeting' } })

    expect(items.slice(0, 3)).toEqual([
      { type: 'status', label: 'Gravando reunião' },
      expect.objectContaining({ label: 'Pausar', command: 'toggle-pause' }),
      {
        type: 'command',
        label: 'Terminar reunião',
        command: 'stop-recording',
        isEnabled: true,
        acceleratorHint: null
      }
    ])
    expect(items.slice(3)).toEqual(ALWAYS)
  })

  test('offers to resume or finish a paused dictation', () => {
    const items = itemsFor({ status: { phase: 'paused', kind: 'dictation' } })

    expect(items).toEqual([
      { type: 'status', label: 'Ditado em pausa' },
      {
        type: 'command',
        label: 'Retomar',
        command: 'toggle-pause',
        isEnabled: true,
        acceleratorHint: null
      },
      {
        type: 'command',
        label: 'Terminar ditado',
        command: 'stop-recording',
        isEnabled: true,
        // The shortcut ends a paused dictation too, so the menu says so.
        acceleratorHint: SHORTCUT
      },
      ...ALWAYS
    ])
  })

  test('offers to resume or finish a paused meeting', () => {
    const items = itemsFor({ status: { phase: 'paused', kind: 'meeting' } })

    expect(items.slice(0, 3)).toEqual([
      { type: 'status', label: 'Reunião em pausa' },
      expect.objectContaining({ label: 'Retomar', command: 'toggle-pause' }),
      expect.objectContaining({ label: 'Terminar reunião', command: 'stop-recording' })
    ])
  })

  test('keeps recording actions usable when the model went missing mid-recording', () => {
    const items = itemsFor({ status: { phase: 'recording', kind: 'meeting' }, canRecord: false })

    expect(items[0]).toEqual({ type: 'status', label: 'Gravando reunião' })
    expect(items[1]).toMatchObject({ label: 'Pausar', isEnabled: true })
    expect(items[2]).toMatchObject({ label: 'Terminar reunião', isEnabled: true })
  })

  test('falls back to neutral wording when a recording arrives without its kind', () => {
    const recording = itemsFor({ status: { phase: 'recording', kind: null } })
    const paused = itemsFor({ status: { phase: 'paused', kind: null } })

    expect(recording.slice(0, 3)).toEqual([
      { type: 'status', label: 'Gravando' },
      expect.objectContaining({ label: 'Pausar' }),
      expect.objectContaining({ label: 'Terminar gravação', acceleratorHint: null })
    ])
    expect(paused.slice(0, 3)).toEqual([
      { type: 'status', label: 'Gravação em pausa' },
      expect.objectContaining({ label: 'Retomar' }),
      expect.objectContaining({ label: 'Terminar gravação' })
    ])
  })

  test('offers no recording action while the microphone opens or the recording is saved', () => {
    const starting = itemsFor({ status: { phase: 'starting', kind: 'dictation' } })
    const finishing = itemsFor({ status: { phase: 'finishing', kind: 'meeting' } })

    expect(starting).toEqual([{ type: 'status', label: 'Abrindo o microfone…' }, ...ALWAYS])
    expect(finishing).toEqual([{ type: 'status', label: 'Salvando…' }, ...ALWAYS])
  })

  test('always starts with the state and ends with open, settings and quit', () => {
    EVERY_STATUS.forEach((status) => {
      const items = itemsFor({ status })

      expect(items[0]?.type).toBe('status')
      expect(items.slice(-ALWAYS.length)).toEqual(ALWAYS)
    })
  })

  test('writes no exclamation mark and no trailing period anywhere', () => {
    const texts = EVERY_STATUS.flatMap((status) =>
      [true, false].flatMap((canRecord) => {
        const tray = describeTray(input({ status, canRecord }))
        const labels = tray.items.flatMap((item) => (item.type === 'separator' ? [] : [item.label]))
        return [...labels, tray.tooltip, tray.title]
      })
    )

    texts.forEach((text) => {
      expect(text).not.toContain('!')
      expect(text).not.toMatch(/\.$/)
    })
  })

  test('does not change what it was given', () => {
    const given = Object.freeze(
      input({ status: Object.freeze({ phase: 'recording', kind: 'dictation' }) })
    )

    expect(() => describeTray(given)).not.toThrow()
    expect(given).toEqual({
      status: { phase: 'recording', kind: 'dictation' },
      canRecord: true,
      shortcut: SHORTCUT
    })
  })
})

describe('tray tooltip', () => {
  test('names the app and the state', () => {
    expect(describeTray(input()).tooltip).toBe('Vozcrita – Pronto para ouvir')
    expect(describeTray(input({ canRecord: false })).tooltip).toBe(
      'Vozcrita – Falta baixar o modelo de voz'
    )
    expect(describeTray(input({ status: { phase: 'paused', kind: 'meeting' } })).tooltip).toBe(
      'Vozcrita – Reunião em pausa'
    )
  })
})

describe('tray title (macOS menu bar)', () => {
  test('says a recording is running or paused, with a space to stand off the icon', () => {
    expect(describeTray(input({ status: { phase: 'recording', kind: 'dictation' } })).title).toBe(
      ' Gravando'
    )
    expect(describeTray(input({ status: { phase: 'paused', kind: 'meeting' } })).title).toBe(
      ' Em pausa'
    )
  })

  test('is empty the rest of the time', () => {
    const quiet: readonly RecorderStatus[] = [
      IDLE,
      { phase: 'starting', kind: 'dictation' },
      { phase: 'finishing', kind: 'meeting' }
    ]

    quiet.forEach((status) => expect(describeTray(input({ status })).title).toBe(''))
  })
})
