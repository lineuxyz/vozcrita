import { describe, expect, test } from 'vitest'
import {
  createSegmenterState,
  DEFAULT_SEGMENTER_CONFIG,
  feedFrame,
  flushSegmenter,
  type SegmenterState,
  type SpeechChunk
} from './segmenter'
import { SAMPLE_RATE_HZ } from './session'

const FRAME_MS = 30
const FRAME_SAMPLES = (SAMPLE_RATE_HZ * FRAME_MS) / 1000
const TOLERANCE_MS = 2 * FRAME_MS

const SPEECH = 0.3
const QUIET = 0
const HUM = 0.02

/** A frame whose RMS is exactly `level` (alternating sign, constant magnitude). */
function frame(level: number): Float32Array {
  return Float32Array.from({ length: FRAME_SAMPLES }, (_, index) =>
    index % 2 === 0 ? level : -level
  )
}

function sound(durationMs: number, level: number): Float32Array[] {
  return Array.from({ length: Math.round(durationMs / FRAME_MS) }, () => frame(level))
}

/** Continuous talking: loud syllables with brief dips between them, as in real speech. */
function talking(durationMs: number): Float32Array[] {
  const syllableMs = 150
  const dipMs = 60
  const cycles = Math.ceil(durationMs / (syllableMs + dipMs))
  return Array.from({ length: cycles }, () => [
    ...sound(syllableMs, SPEECH),
    ...sound(dipMs, 0.005)
  ])
    .flat()
    .slice(0, Math.round(durationMs / FRAME_MS))
}

function run(frames: Float32Array[]): { chunks: SpeechChunk[]; state: SegmenterState } {
  return frames.reduce<{ chunks: SpeechChunk[]; state: SegmenterState }>(
    (accumulated, current) => {
      const step = feedFrame(accumulated.state, current)
      return {
        state: step.state,
        chunks: step.chunk ? [...accumulated.chunks, step.chunk] : accumulated.chunks
      }
    },
    { chunks: [], state: createSegmenterState() }
  )
}

function durationMs(chunk: SpeechChunk): number {
  return (chunk.samples.length / SAMPLE_RATE_HZ) * 1000
}

describe('speech segmenter', () => {
  test('emits nothing for silence', () => {
    const { chunks, state } = run(sound(3000, QUIET))

    expect(chunks).toEqual([])
    expect(flushSegmenter(state)).toBeNull()
  })

  test('cuts one chunk around an utterance, keeping a little audio before it', () => {
    const { chunks } = run([...sound(1000, QUIET), ...sound(1200, SPEECH), ...sound(1500, QUIET)])

    expect(chunks).toHaveLength(1)
    const expectedStart = 1000 - DEFAULT_SEGMENTER_CONFIG.preRollMs
    expect(Math.abs(chunks[0].startMs - expectedStart)).toBeLessThanOrEqual(TOLERANCE_MS)
    expect(durationMs(chunks[0])).toBeGreaterThanOrEqual(1200)
    expect(durationMs(chunks[0])).toBeLessThan(1200 + 1000)
  })

  test('separates utterances divided by a pause and reports where each began', () => {
    const { chunks } = run([
      ...sound(600, QUIET),
      ...sound(900, SPEECH),
      ...sound(1500, QUIET),
      ...sound(900, SPEECH),
      ...sound(1500, QUIET)
    ])

    expect(chunks).toHaveLength(2)
    const secondStart = 600 + 900 + 1500 - DEFAULT_SEGMENTER_CONFIG.preRollMs
    expect(Math.abs(chunks[1].startMs - secondStart)).toBeLessThanOrEqual(TOLERANCE_MS)
  })

  test('keeps a brief hesitation inside the same chunk', () => {
    const shortGapMs = DEFAULT_SEGMENTER_CONFIG.endSilenceMs / 2

    const { chunks } = run([
      ...sound(500, QUIET),
      ...sound(600, SPEECH),
      ...sound(shortGapMs, QUIET),
      ...sound(600, SPEECH),
      ...sound(1500, QUIET)
    ])

    expect(chunks).toHaveLength(1)
  })

  test('drops a click too short to be speech', () => {
    const clickMs = DEFAULT_SEGMENTER_CONFIG.minSpeechMs / 2

    const { chunks } = run([...sound(500, QUIET), ...sound(clickMs, SPEECH), ...sound(1500, QUIET)])

    expect(chunks).toEqual([])
  })

  test('splits speech that runs longer than the model window, without gaps', () => {
    const longMs = DEFAULT_SEGMENTER_CONFIG.maxSpeechMs * 2 + 2000

    const { chunks, state } = run([...sound(300, QUIET), ...talking(longMs)])
    const tail = flushSegmenter(state)
    const all = tail ? [...chunks, tail] : chunks

    expect(all.length).toBe(3)
    all.slice(1).forEach((chunk, index) => {
      const previousEnd = all[index].startMs + durationMs(all[index])
      expect(Math.abs(chunk.startMs - previousEnd)).toBeLessThanOrEqual(1)
    })
  })

  test('returns speech still in progress when flushed', () => {
    const { chunks, state } = run([...sound(400, QUIET), ...sound(800, SPEECH)])

    const tail = flushSegmenter(state)

    expect(chunks).toEqual([])
    expect(tail).not.toBeNull()
    expect(durationMs(tail!)).toBeGreaterThanOrEqual(800)
  })

  test('stops treating a steady hum as speech once it has heard enough of it', () => {
    const { chunks } = run([...sound(4000, HUM), ...sound(1000, SPEECH), ...sound(4000, HUM)])

    const speechStart = 4000 - DEFAULT_SEGMENTER_CONFIG.preRollMs
    const last = chunks.at(-1)!
    expect(chunks.length).toBeLessThanOrEqual(2)
    expect(Math.abs(last.startMs - speechStart)).toBeLessThanOrEqual(TOLERANCE_MS)
    expect(durationMs(last)).toBeLessThan(1000 + 1500)
  })

  test('reports the level of each frame and whether speech is active', () => {
    const quiet = feedFrame(createSegmenterState(), frame(QUIET))
    const loud = feedFrame(quiet.state, frame(SPEECH))

    expect(quiet.speaking).toBe(false)
    expect(loud.speaking).toBe(true)
    expect(loud.level).toBeCloseTo(SPEECH, 5)
  })

  test('does not modify the state it was given', () => {
    const initial = createSegmenterState()
    const snapshot = structuredClone(initial)

    feedFrame(initial, frame(SPEECH))

    expect(initial).toEqual(snapshot)
  })
})
