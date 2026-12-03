import { describe, expect, test } from 'vitest'
import { isNonSpeech, toPcm16 } from './audio-format'

describe('toPcm16', () => {
  test('scales samples from -1..1 to 16-bit integers', () => {
    const pcm = new Int16Array(toPcm16(new Float32Array([0, 0.5, -0.5, 1, -1]), 5))

    expect(Array.from(pcm)).toEqual([0, 16384, -16384, 32767, -32768])
  })

  test('clips samples outside the valid range instead of wrapping', () => {
    const pcm = new Int16Array(toPcm16(new Float32Array([2, -2]), 2))

    expect(Array.from(pcm)).toEqual([32767, -32768])
  })

  test('pads short audio with silence up to the minimum length', () => {
    const pcm = new Int16Array(toPcm16(new Float32Array([1]), 4))

    expect(Array.from(pcm)).toEqual([32767, 0, 0, 0])
  })

  test('leaves audio longer than the minimum at its own length', () => {
    expect(toPcm16(new Float32Array(10), 4).byteLength).toBe(20)
  })
})

describe('isNonSpeech', () => {
  test.each(['[BLANK_AUDIO]', '(música)', ' [Music] ', '*risos*', '', '   ', '♪♪'])(
    'treats %j as a sound annotation, not speech',
    (text) => {
      expect(isNonSpeech(text)).toBe(true)
    }
  )

  test.each(['olá mundo', 'Sim.', 'item (opcional) da lista', '[1] primeira nota'])(
    'keeps %j as speech',
    (text) => {
      expect(isNonSpeech(text)).toBe(false)
    }
  )
})
