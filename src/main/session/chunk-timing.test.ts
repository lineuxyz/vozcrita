import { describe, expect, test } from 'vitest'
import { annotatePauses } from '@shared/pauses'
import { DEFAULT_SEGMENTER_CONFIG } from '@shared/segmenter'
import { SAMPLE_RATE_HZ, type AudioChunk } from '@shared/session'
import { placeSegments } from './chunk-timing'

const { preRollMs, tailMs } = DEFAULT_SEGMENTER_CONFIG

function chunkOf(startMs: number, durationMs: number): AudioChunk {
  return {
    source: 'mic',
    startMs,
    samples: new Float32Array((durationMs / 1000) * SAMPLE_RATE_HZ)
  }
}

describe('placeSegments', () => {
  test('moves segment times from the chunk to the recording timeline', () => {
    const placed = placeSegments(chunkOf(10_000, 4000), [
      { startMs: 1000, endMs: 2000, text: ' no meio ' }
    ])

    expect(placed).toEqual([{ startMs: 11_000, endMs: 12_000, text: 'no meio', source: 'mic' }])
  })

  test('leaves out the silence the chunk carries before and after the voice', () => {
    const placed = placeSegments(chunkOf(10_000, 3000), [
      { startMs: 0, endMs: 3000, text: 'a frase inteira' }
    ])

    expect(placed[0].startMs).toBe(10_000 + preRollMs)
    expect(placed[0].endMs).toBe(13_000 - tailMs)
  })

  test('drops segments with no text', () => {
    expect(placeSegments(chunkOf(0, 3000), [{ startMs: 0, endMs: 500, text: '  ' }])).toEqual([])
  })

  test('keeps the engine times for a chunk too short to carry padding', () => {
    const placed = placeSegments(chunkOf(5000, 400), [{ startMs: 100, endMs: 300, text: 'oi' }])

    expect(placed[0]).toMatchObject({ startMs: 5100, endMs: 5300 })
  })

  test('a pause between two chunks is reported at its real length', () => {
    // The voice stops 200 ms before the first chunk ends and starts 300 ms into the second:
    // a real pause of 1.5 s, which must read as a long one.
    const first = placeSegments(chunkOf(0, 3000), [{ startMs: 0, endMs: 3000, text: 'Primeiro.' }])
    const second = placeSegments(chunkOf(4000, 3000), [
      { startMs: 0, endMs: 3000, text: 'Depois.' }
    ])

    expect(second[0].startMs - first[0].endMs).toBe(1500)
    expect(annotatePauses([...first, ...second])).toBe('Primeiro. [pausa longa] Depois.')
  })
})
