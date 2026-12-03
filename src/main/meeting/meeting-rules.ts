import type { MeetingSignal } from '@shared/api'

/** A program currently capturing from the microphone, as reported by the operating system. */
export interface MicUser {
  /** Process id when the platform reports one. */
  readonly pid: number | null
  /** Bundle id, executable name or path: whatever the platform gives us to recognize the app. */
  readonly identifier: string
}

export interface OwnProcesses {
  readonly pids: ReadonlySet<number>
  /** Lowercase fragments that identify this app when no process id is available. */
  readonly identifiers: readonly string[]
}

interface KnownApp {
  readonly appName: string
  readonly pattern: RegExp
}

/** Apps whose use of the microphone means a call. Checked before browsers. */
const CALLING_APPS: readonly KnownApp[] = [
  { appName: 'Zoom', pattern: /zoom|cpthost/ },
  { appName: 'Microsoft Teams', pattern: /teams/ },
  { appName: 'Webex', pattern: /webex/ },
  { appName: 'Slack', pattern: /slack/ },
  { appName: 'Discord', pattern: /discord/ },
  { appName: 'FaceTime', pattern: /facetime/ },
  { appName: 'WhatsApp', pattern: /whatsapp/ },
  { appName: 'Skype', pattern: /skype/ },
  { appName: 'Telegram', pattern: /telegram/ }
]

/**
 * A browser holding the microphone is most often a web call (Google Meet and
 * the like), though it can also be a voice message or a dictation site.
 */
const BROWSER: KnownApp = {
  appName: 'Navegador',
  pattern: /chrome|chromium|firefox|safari|webkit|msedge|edge|brave|thebrowser|opera|vivaldi/
}

function isOwn(user: MicUser, own: OwnProcesses): boolean {
  if (user.pid !== null && own.pids.has(user.pid)) return true
  const identifier = user.identifier.toLowerCase()
  return own.identifiers.some((fragment) => identifier.includes(fragment))
}

/** Decides whether the programs using the microphone amount to a call, and names it. */
export function identifyMeeting(
  users: readonly MicUser[],
  own: OwnProcesses
): MeetingSignal | null {
  const identifiers = users
    .filter((user) => !isOwn(user, own))
    .map((user) => user.identifier.toLowerCase())

  const match = [...CALLING_APPS, BROWSER].find((app) =>
    identifiers.some((identifier) => app.pattern.test(identifier))
  )
  return match ? { appName: match.appName } : null
}

export const MEETING_TIMING = {
  /** The microphone must be held this long before we call it a meeting. */
  sustainMs: 4000,
  /** The microphone must be free this long before we call the meeting over (people mute). */
  releaseMs: 10_000
} as const

export interface TrackerState {
  /** Call seen but not yet announced, with the time it was first seen. */
  readonly pending: { readonly signal: MeetingSignal; readonly sinceMs: number } | null
  /** Call already announced. */
  readonly active: MeetingSignal | null
  /** When the microphone was last seen free during an active call. */
  readonly freeSinceMs: number | null
}

export type TrackerEvent =
  { readonly type: 'detected'; readonly signal: MeetingSignal } | { readonly type: 'ended' }

export interface TrackerStep {
  readonly state: TrackerState
  readonly event: TrackerEvent | null
}

export function createTrackerState(): TrackerState {
  return { pending: null, active: null, freeSinceMs: null }
}

/** Debounces raw observations into "a meeting started" and "the meeting ended". */
export function trackMeeting(
  state: TrackerState,
  observed: MeetingSignal | null,
  nowMs: number
): TrackerStep {
  if (state.active) {
    if (observed) return { state: { ...state, freeSinceMs: null }, event: null }

    const freeSinceMs = state.freeSinceMs ?? nowMs
    return nowMs - freeSinceMs >= MEETING_TIMING.releaseMs
      ? { state: createTrackerState(), event: { type: 'ended' } }
      : { state: { ...state, freeSinceMs }, event: null }
  }

  if (!observed) return { state: createTrackerState(), event: null }

  const pending = state.pending ?? { signal: observed, sinceMs: nowMs }
  return nowMs - pending.sinceMs >= MEETING_TIMING.sustainMs
    ? {
        state: { pending: null, active: observed, freeSinceMs: null },
        event: { type: 'detected', signal: observed }
      }
    : { state: { ...state, pending }, event: null }
}
