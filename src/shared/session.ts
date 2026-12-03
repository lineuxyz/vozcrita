import type { AudioSource, Transcript, TranscriptKind, TranscriptSegment } from './types'

/** Every speech model in the app consumes mono audio at this rate. */
export const SAMPLE_RATE_HZ = 16_000

/** One stretch of continuous speech cut out of a recording by the voice detector. */
export interface AudioChunk {
  readonly source: AudioSource
  /** Offset of the chunk's first sample from the start of the recording. */
  readonly startMs: number
  /** Mono PCM in the range -1..1 at SAMPLE_RATE_HZ. */
  readonly samples: Float32Array
}

export type SessionStage = 'transcribing' | 'polishing' | 'saving'

export type SessionEvent =
  | { readonly type: 'segment'; readonly sessionId: string; readonly segment: TranscriptSegment }
  | { readonly type: 'stage'; readonly sessionId: string; readonly stage: SessionStage }
  | { readonly type: 'chunk-failed'; readonly sessionId: string }

/** Why the language model could not be used; the interface turns each into advice. */
export type ModelErrorCode =
  | 'missing-key'
  | 'invalid-key'
  | 'rate-limited'
  | 'refused'
  | 'truncated'
  | 'network'
  | 'unavailable'
  | 'unknown'

export interface SessionResult {
  /** Null when the recording contained no speech; nothing is saved in that case. */
  readonly transcript: Transcript | null
  /** Set when the text was saved without polishing or notes because the model failed. */
  readonly polishError: ModelErrorCode | null
  /** Stretches of audio the speech model could not transcribe. */
  readonly failedChunks: number
}

export interface SessionStart {
  readonly sessionId: string
  readonly kind: TranscriptKind
}
