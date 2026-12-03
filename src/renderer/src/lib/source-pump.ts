import {
  createSegmenterState,
  feedFrame,
  flushSegmenter,
  type SpeechChunk
} from '@shared/segmenter'
import { PAUSE_THRESHOLDS } from '@shared/pauses'
import { SAMPLE_RATE_HZ, type AudioChunk } from '@shared/session'
import type { AudioSource } from '@shared/types'

export interface PumpStep {
  /** A finished stretch of speech, ready for transcription, when this frame closed one. */
  readonly chunk: AudioChunk | null
  /** Loudness of the frame (RMS, 0..1). */
  readonly level: number
  readonly speaking: boolean
}

export interface SourcePump {
  push(frame: Float32Array): PumpStep
  /** Returns the speech still in progress, if any, and starts over. */
  flush(): AudioChunk | null
  /**
   * For when the recording is paused: returns the speech in progress, if any,
   * and moves the timeline on by a long pause, so that what is said after the
   * break reads as a new thought and not as the end of the same sentence.
   */
  interrupt(): AudioChunk | null
}

const MS_PER_SECOND = 1000
const INTERRUPTION_SAMPLES = Math.round((PAUSE_THRESHOLDS.longMs / MS_PER_SECOND) * SAMPLE_RATE_HZ)

/**
 * Follows one audio source (the microphone or the computer's sound) frame by
 * frame and cuts it into stretches of speech.
 */
export function createSourcePump(source: AudioSource): SourcePump {
  let state = createSegmenterState()

  const tagged = (chunk: SpeechChunk | null): AudioChunk | null =>
    chunk ? { source, startMs: chunk.startMs, samples: chunk.samples } : null

  return {
    push(frame) {
      const step = feedFrame(state, frame)
      state = step.state
      return { chunk: tagged(step.chunk), level: step.level, speaking: step.speaking }
    },
    flush() {
      const chunk = tagged(flushSegmenter(state))
      state = createSegmenterState()
      return chunk
    },
    interrupt() {
      const chunk = tagged(flushSegmenter(state))
      state = {
        ...createSegmenterState(),
        elapsedSamples: state.elapsedSamples + INTERRUPTION_SAMPLES
      }
      return chunk
    }
  }
}
