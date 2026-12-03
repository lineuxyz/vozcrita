/**
 * The contract every speech-to-text backend fulfils. The session manager only
 * knows this interface, so the engine (local Whisper today) can be swapped.
 */

export interface SpeechRequest {
  /** Mono PCM in the range -1..1 at 16 kHz. */
  readonly samples: Float32Array
  /** ISO 639-1 code, or `auto` to let the model detect the language. */
  readonly language: string
}

export interface RecognizedSegment {
  /** Offsets relative to the first sample of the request. */
  readonly startMs: number
  readonly endMs: number
  readonly text: string
}

export interface SpeechResult {
  readonly segments: readonly RecognizedSegment[]
  /** Language the model used: the requested one, or the one it detected. */
  readonly language: string
}

export interface SpeechEngine {
  transcribe(request: SpeechRequest): Promise<SpeechResult>
}
