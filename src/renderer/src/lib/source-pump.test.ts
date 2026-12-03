import { describe, expect, test } from 'vitest'
import { PAUSE_THRESHOLDS } from '@shared/pauses'
import { SAMPLE_RATE_HZ } from '@shared/session'
import { createSourcePump } from './source-pump'

const FRAME_SAMPLES = 480
const FRAME_MS = (FRAME_SAMPLES / SAMPLE_RATE_HZ) * 1000

const silence = (): Float32Array => new Float32Array(FRAME_SAMPLES)

/** A frame of "speech": a loud tone whose loudness wobbles the way syllables do. */
function speech(index: number): Float32Array {
  const loudness = index % 7 < 5 ? 0.3 : 0.05
  return Float32Array.from({ length: FRAME_SAMPLES }, (_, i) => Math.sin(i / 3) * loudness)
}

function framesFor(durationMs: number): number {
  return Math.ceil(durationMs / FRAME_MS)
}

describe('source pump', () => {
  test('cuts a stretch of speech followed by silence into one chunk tagged with its source', () => {
    const pump = createSourcePump('system')
    const frames = [
      ...Array.from({ length: framesFor(500) }, silence),
      ...Array.from({ length: framesFor(900) }, (_, index) => speech(index)),
      ...Array.from({ length: framesFor(1200) }, silence)
    ]

    const chunks = frames.flatMap((frame) => pump.push(frame).chunk ?? [])

    expect(chunks).toHaveLength(1)
    expect(chunks[0].source).toBe('system')
    expect(chunks[0].startMs).toBeGreaterThan(100)
    expect(chunks[0].startMs).toBeLessThan(600)
    expect(chunks[0].samples.length).toBeGreaterThan(SAMPLE_RATE_HZ * 0.8)
  })

  test('reports how loud each frame is, for the voice line', () => {
    const pump = createSourcePump('mic')

    expect(pump.push(silence()).level).toBe(0)
    expect(pump.push(speech(0)).level).toBeGreaterThan(0.1)
  })

  test('hands over speech still in progress when the recording stops', () => {
    const pump = createSourcePump('mic')
    Array.from({ length: framesFor(300) }, silence).forEach((frame) => pump.push(frame))
    Array.from({ length: framesFor(900) }, (_, index) => speech(index)).forEach((frame) =>
      pump.push(frame)
    )

    const last = pump.flush()

    expect(last?.source).toBe('mic')
    expect(pump.flush()).toBeNull()
  })

  test('an interruption hands over the speech in progress and leaves a long pause on the timeline', () => {
    const pump = createSourcePump('mic')
    const say = (durationMs: number): void =>
      Array.from({ length: framesFor(durationMs) }, (_, index) => speech(index)).forEach((frame) =>
        pump.push(frame)
      )
    say(1000)

    const before = pump.interrupt()
    say(1000)
    const after = pump.flush()

    if (!before || !after) throw new Error('Both stretches of speech should have been handed over')
    const endOfFirstMs = before.startMs + (before.samples.length / SAMPLE_RATE_HZ) * 1000
    expect(after.startMs - endOfFirstMs).toBeGreaterThanOrEqual(PAUSE_THRESHOLDS.longMs)
  })

  test('an interruption with nothing being said hands over nothing', () => {
    const pump = createSourcePump('mic')
    Array.from({ length: framesFor(400) }, silence).forEach((frame) => pump.push(frame))

    expect(pump.interrupt()).toBeNull()
  })
})
