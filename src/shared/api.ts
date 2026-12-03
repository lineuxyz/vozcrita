import type { ListOptions, TranscriptPatch } from './schemas'
import type { AudioChunk, SessionEvent, SessionResult, SessionStart } from './session'
import type { Settings, SettingsPatch } from './settings'
import type { Transcript, TranscriptKind, TranscriptSummary } from './types'

/**
 * The contract between the interface (renderer) and the app core (main process).
 * The preload script implements it over IPC and exposes it as `window.vozcrita`.
 */

export type Unsubscribe = () => void

export interface ApiKeyStatus {
  readonly present: boolean
  /** Last characters of the stored key, so the person can tell which one it is. */
  readonly hint: string | null
}

export type SpeechModelState = 'missing' | 'downloading' | 'ready' | 'failed'

export interface SpeechModelStatus {
  readonly id: string
  readonly label: string
  readonly sizeBytes: number
  readonly state: SpeechModelState
  /** Download progress from 0 to 1; meaningful while `state` is `downloading`. */
  readonly progress: number
}

/** A call the app noticed on this computer, offered to the person for recording. */
export interface MeetingSignal {
  /** Human-readable name of the calling app, e.g. "Zoom". */
  readonly appName: string
}

/**
 * Where a recording stands. The interface tells the app core, so the icon in
 * the menu bar (or system tray) can show it and offer the right actions.
 */
export const RECORDER_PHASES = ['idle', 'starting', 'recording', 'paused', 'finishing'] as const

export interface RecorderStatus {
  readonly phase: (typeof RECORDER_PHASES)[number]
  /** Null while nothing is being recorded. */
  readonly kind: TranscriptKind | null
}

/** Something the person asked for outside the window: the global shortcut or the tray menu. */
export const APP_COMMANDS = [
  'toggle-dictation',
  'start-meeting',
  'toggle-pause',
  'stop-recording',
  'open-settings'
] as const

export type AppCommand = (typeof APP_COMMANDS)[number]

export interface AppInfo {
  readonly platform: 'darwin' | 'win32' | 'linux'
  readonly version: string
}

export interface VozcritaApi {
  readonly transcripts: {
    list(options?: ListOptions): Promise<TranscriptSummary[]>
    get(id: string): Promise<Transcript | null>
    update(id: string, patch: TranscriptPatch): Promise<Transcript | null>
    remove(id: string): Promise<boolean>
    /** Runs the language model again over a saved transcript (after fixing the key, for example). */
    polish(id: string): Promise<SessionResult>
  }
  readonly settings: {
    get(): Promise<Settings>
    update(patch: SettingsPatch): Promise<Settings>
  }
  readonly apiKey: {
    status(): Promise<ApiKeyStatus>
    save(key: string): Promise<ApiKeyStatus>
    clear(): Promise<ApiKeyStatus>
  }
  readonly speech: {
    status(): Promise<SpeechModelStatus>
    download(): Promise<void>
    onStatus(listener: (status: SpeechModelStatus) => void): Unsubscribe
  }
  readonly session: {
    start(kind: TranscriptKind): Promise<SessionStart>
    pushAudio(sessionId: string, chunk: AudioChunk): Promise<void>
    finish(sessionId: string, durationMs: number): Promise<SessionResult>
    cancel(sessionId: string): Promise<void>
    onEvent(listener: (event: SessionEvent) => void): Unsubscribe
  }
  readonly meeting: {
    onDetected(listener: (signal: MeetingSignal) => void): Unsubscribe
    onEnded(listener: () => void): Unsubscribe
  }
  readonly app: {
    info(): Promise<AppInfo>
    copyText(text: string): Promise<void>
    /** Fires when the person uses the global shortcut or the tray menu. */
    onCommand(listener: (command: AppCommand) => void): Unsubscribe
    /** Tells the app core where the recording stands, for the tray. */
    reportRecorder(status: RecorderStatus): Promise<void>
  }
}

/** Request/response channels (renderer asks, main answers). */
export const CHANNELS = {
  transcriptsList: 'transcripts:list',
  transcriptsGet: 'transcripts:get',
  transcriptsUpdate: 'transcripts:update',
  transcriptsRemove: 'transcripts:remove',
  transcriptsPolish: 'transcripts:polish',
  settingsGet: 'settings:get',
  settingsUpdate: 'settings:update',
  apiKeyStatus: 'api-key:status',
  apiKeySave: 'api-key:save',
  apiKeyClear: 'api-key:clear',
  speechStatus: 'speech:status',
  speechDownload: 'speech:download',
  sessionStart: 'session:start',
  sessionPushAudio: 'session:push-audio',
  sessionFinish: 'session:finish',
  sessionCancel: 'session:cancel',
  appInfo: 'app:info',
  appCopyText: 'app:copy-text',
  appReportRecorder: 'app:report-recorder'
} as const

/** Broadcast channels (main tells every window). */
export const EVENTS = {
  speechStatus: 'event:speech-status',
  session: 'event:session',
  meetingDetected: 'event:meeting-detected',
  meetingEnded: 'event:meeting-ended',
  command: 'event:command'
} as const

/** Every request/response channel answers with this envelope, so failures carry a code. */
export type IpcResult<T> =
  | { readonly success: true; readonly data: T }
  | { readonly success: false; readonly error: { readonly code: string; readonly message: string } }
