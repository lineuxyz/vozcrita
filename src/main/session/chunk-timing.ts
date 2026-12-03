import { DEFAULT_SEGMENTER_CONFIG } from '@shared/segmenter'
import { SAMPLE_RATE_HZ, type AudioChunk } from '@shared/session'
import type { TranscriptSegment } from '@shared/types'
import type { RecognizedSegment } from '../speech/speech-engine'

const MS_PER_SECOND = 1000

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high)
}

/**
 * Turns what the speech engine recognized in one chunk into segments on the
 * recording's timeline.
 *
 * A chunk carries a little silence around the voice (so no syllable is cut off)
 * and the engine tends to stretch its first and last segment over that silence.
 * Left alone, a pause between two chunks would look about half a second shorter
 * than it was, and the pause hints given to the language model would be wrong.
 * So segment times are held inside the part of the chunk where the voice was.
 */
export function placeSegments(
  chunk: AudioChunk,
  recognized: readonly RecognizedSegment[]
): TranscriptSegment[] {
  const chunkEndMs = chunk.startMs + (chunk.samples.length / SAMPLE_RATE_HZ) * MS_PER_SECOND
  const voiceStartMs = chunk.startMs + DEFAULT_SEGMENTER_CONFIG.preRollMs
  const voiceEndMs = chunkEndMs - DEFAULT_SEGMENTER_CONFIG.tailMs
  const hasPadding = voiceEndMs > voiceStartMs

  return recognized
    .map((segment) => {
      const startMs = chunk.startMs + segment.startMs
      const endMs = chunk.startMs + segment.endMs
      return {
        startMs: hasPadding ? clamp(startMs, voiceStartMs, voiceEndMs) : startMs,
        endMs: hasPadding ? clamp(endMs, voiceStartMs, voiceEndMs) : endMs,
        text: segment.text.trim(),
        source: chunk.source
      }
    })
    .filter((segment) => segment.text.length > 0)
}
