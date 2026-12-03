import type { AppCommand, RecorderStatus } from '@shared/api'
import type { TranscriptKind } from '@shared/types'

/**
 * What the icon in the menu bar (or system tray) shows and offers, as plain
 * data. Nothing here touches Electron: `tray.ts` turns it into a real menu.
 */

export interface TrayInput {
  readonly status: RecorderStatus
  /** False until the speech model has been downloaded. */
  readonly canRecord: boolean
  /** Electron accelerator of the dictation shortcut, or null while none is bound. */
  readonly shortcut: string | null
}

export type TrayMenuItem =
  | { readonly type: 'separator' }
  /** A greyed-out line that says where things stand. */
  | { readonly type: 'status'; readonly label: string }
  | {
      readonly type: 'command'
      readonly label: string
      readonly command: AppCommand
      readonly isEnabled: boolean
      /** A shortcut that does the same; shown beside the label, never bound by the menu. */
      readonly acceleratorHint: string | null
    }
  | { readonly type: 'show-window'; readonly label: string }
  | { readonly type: 'quit'; readonly label: string }

export interface TrayModel {
  readonly tooltip: string
  /** Text beside the icon in the macOS menu bar; empty while nothing is being recorded. */
  readonly title: string
  readonly items: readonly TrayMenuItem[]
}

const APP_NAME = 'Vozcrita'

interface KindWording {
  readonly recording: string
  readonly paused: string
  readonly finish: string
}

const KIND_WORDING: Readonly<Record<TranscriptKind, KindWording>> = {
  dictation: {
    recording: 'Gravando ditado',
    paused: 'Ditado em pausa',
    finish: 'Terminar ditado'
  },
  meeting: {
    recording: 'Gravando reunião',
    paused: 'Reunião em pausa',
    finish: 'Terminar reunião'
  }
}

/** For a recording reported without its kind; the interface should always send one. */
const NEUTRAL_WORDING: KindWording = {
  recording: 'Gravando',
  paused: 'Gravação em pausa',
  finish: 'Terminar gravação'
}

/** The leading space stands the text off the icon. */
const TITLES: Readonly<Partial<Record<RecorderStatus['phase'], string>>> = {
  recording: ' Gravando',
  paused: ' Em pausa'
}

const ALWAYS_OFFERED: readonly TrayMenuItem[] = [
  { type: 'separator' },
  { type: 'show-window', label: `Abrir o ${APP_NAME}` },
  commandItem('Ajustes…', 'open-settings'),
  { type: 'separator' },
  { type: 'quit', label: `Sair do ${APP_NAME}` }
]

interface CommandExtras {
  readonly isEnabled?: boolean
  readonly acceleratorHint?: string | null
}

function commandItem(label: string, command: AppCommand, extras: CommandExtras = {}): TrayMenuItem {
  return {
    type: 'command',
    label,
    command,
    isEnabled: extras.isEnabled ?? true,
    acceleratorHint: extras.acceleratorHint ?? null
  }
}

function wordingFor(kind: TranscriptKind | null): KindWording {
  return kind ? KIND_WORDING[kind] : NEUTRAL_WORDING
}

function stateLabel({ status, canRecord }: TrayInput): string {
  switch (status.phase) {
    case 'idle':
      return canRecord ? 'Pronto para ouvir' : 'Falta baixar o modelo de voz'
    case 'starting':
      return 'Abrindo o microfone…'
    case 'recording':
      return wordingFor(status.kind).recording
    case 'paused':
      return wordingFor(status.kind).paused
    case 'finishing':
      return 'Salvando…'
  }
}

function recordingActions({ status, canRecord, shortcut }: TrayInput): readonly TrayMenuItem[] {
  // The shortcut that starts a dictation also ends it, running or paused.
  const finish = commandItem(wordingFor(status.kind).finish, 'stop-recording', {
    acceleratorHint: status.kind === 'dictation' ? shortcut : null
  })
  switch (status.phase) {
    case 'idle':
      return [
        commandItem('Novo ditado', 'toggle-dictation', {
          isEnabled: canRecord,
          acceleratorHint: shortcut
        }),
        commandItem('Gravar reunião', 'start-meeting', { isEnabled: canRecord })
      ]
    case 'recording':
      return [commandItem('Pausar', 'toggle-pause'), finish]
    case 'paused':
      return [commandItem('Retomar', 'toggle-pause'), finish]
    case 'starting':
    case 'finishing':
      return []
  }
}

/** Describes the tray for one moment: its hover text, its title and its menu. */
export function describeTray(input: TrayInput): TrayModel {
  const state = stateLabel(input)
  return {
    tooltip: `${APP_NAME} – ${state}`,
    title: TITLES[input.status.phase] ?? '',
    items: [{ type: 'status', label: state }, ...recordingActions(input), ...ALWAYS_OFFERED]
  }
}
