import type { SessionStage } from '@shared/session'
import type { AudioSource, TranscriptKind, TranscriptSegment } from '@shared/types'

export type RecorderPhase = 'idle' | 'starting' | 'recording' | 'paused' | 'finishing'

/** Whether the computer's own sound (the other side of a call) is being recorded. */
export type SystemAudio = 'off' | 'on' | 'unavailable'

export interface RecorderState {
  readonly phase: RecorderPhase
  readonly kind: TranscriptKind | null
  /** Speech recognized so far in this recording. */
  readonly segments: readonly TranscriptSegment[]
  /** What the app is doing once the recording has stopped. */
  readonly stage: SessionStage | null
  readonly systemAudio: SystemAudio
  readonly failedChunks: number
  /** Code of the failure that ended the last attempt, until dismissed. */
  readonly failure: string | null
}

export type RecorderAction =
  | { readonly type: 'starting'; readonly kind: TranscriptKind }
  | { readonly type: 'started'; readonly hasSystemAudio: boolean }
  | { readonly type: 'segment'; readonly segment: TranscriptSegment }
  | { readonly type: 'chunk-failed' }
  | { readonly type: 'source-lost'; readonly source: AudioSource }
  | { readonly type: 'paused' }
  | { readonly type: 'resumed' }
  | { readonly type: 'finishing' }
  | { readonly type: 'stage'; readonly stage: SessionStage }
  | { readonly type: 'done' }
  | { readonly type: 'failed'; readonly code: string }
  | { readonly type: 'dismiss-failure' }

export const IDLE_RECORDER: RecorderState = {
  phase: 'idle',
  kind: null,
  segments: [],
  stage: null,
  systemAudio: 'off',
  failedChunks: 0,
  failure: null
}

function systemAudioFor(kind: TranscriptKind | null, hasSystemAudio: boolean): SystemAudio {
  if (kind !== 'meeting') return 'off'
  return hasSystemAudio ? 'on' : 'unavailable'
}

export function recorderReducer(state: RecorderState, action: RecorderAction): RecorderState {
  switch (action.type) {
    case 'starting':
      return { ...IDLE_RECORDER, phase: 'starting', kind: action.kind }
    case 'started':
      return {
        ...state,
        phase: 'recording',
        systemAudio: systemAudioFor(state.kind, action.hasSystemAudio)
      }
    case 'segment':
      return { ...state, segments: [...state.segments, action.segment] }
    case 'chunk-failed':
      return { ...state, failedChunks: state.failedChunks + 1 }
    case 'source-lost':
      return action.source === 'system' ? { ...state, systemAudio: 'unavailable' } : state
    case 'paused':
      return state.phase === 'recording' ? { ...state, phase: 'paused' } : state
    case 'resumed':
      return state.phase === 'paused' ? { ...state, phase: 'recording' } : state
    case 'finishing':
      return { ...state, phase: 'finishing', stage: 'transcribing' }
    case 'stage':
      return { ...state, stage: action.stage }
    case 'done':
      return IDLE_RECORDER
    case 'failed':
      return { ...IDLE_RECORDER, failure: action.code }
    case 'dismiss-failure':
      return { ...state, failure: null }
  }
}
