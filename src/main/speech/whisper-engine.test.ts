import { describe, expect, test } from 'vitest'
import { createWhisperEngine, SpeechError, type WhisperLoader } from './whisper-engine'

const AUDIO = { samples: new Float32Array(1600), language: 'pt' }

interface FakeLibrary {
  readonly loader: WhisperLoader
  /** What happened, in order: "load a.bin", "start a.bin", "end a.bin", "release a.bin". */
  readonly log: string[]
}

function fakeLibrary(options: { failLoads?: number; transcribeMs?: number } = {}): FakeLibrary {
  const log: string[] = []
  let failuresLeft = options.failLoads ?? 0

  const loader: WhisperLoader = async ({ filePath }) => {
    log.push(`load ${filePath}`)
    if (failuresLeft > 0) {
      failuresLeft -= 1
      throw new Error('could not read the model')
    }
    return {
      transcribeData: () => ({
        promise: (async () => {
          log.push(`start ${filePath}`)
          await new Promise((resolve) => setTimeout(resolve, options.transcribeMs ?? 0))
          log.push(`end ${filePath}`)
          return { language: 'pt', segments: [{ t0: 0, t1: 900, text: ' olá ' }] }
        })()
      }),
      release: async () => void log.push(`release ${filePath}`)
    }
  }
  return { loader, log }
}

describe('whisper engine', () => {
  test('transcribes with the selected model and trims what it heard', async () => {
    const { loader } = fakeLibrary()
    const engine = createWhisperEngine({ resolveModelPath: () => 'a.bin', load: loader })

    const result = await engine.transcribe(AUDIO)

    expect(result).toEqual({ language: 'pt', segments: [{ startMs: 0, endMs: 900, text: 'olá' }] })
  })

  test('reports a missing model without trying to load anything', async () => {
    const { loader, log } = fakeLibrary()
    const engine = createWhisperEngine({ resolveModelPath: () => null, load: loader })

    await expect(engine.transcribe(AUDIO)).rejects.toMatchObject({ code: 'model-missing' })
    expect(log).toEqual([])
  })

  test('loads the model once and runs one transcription at a time', async () => {
    const { loader, log } = fakeLibrary({ transcribeMs: 10 })
    const engine = createWhisperEngine({ resolveModelPath: () => 'a.bin', load: loader })

    await Promise.all([engine.transcribe(AUDIO), engine.transcribe(AUDIO)])

    expect(log).toEqual(['load a.bin', 'start a.bin', 'end a.bin', 'start a.bin', 'end a.bin'])
  })

  test('tries to load the model again after a failed load', async () => {
    const { loader, log } = fakeLibrary({ failLoads: 1 })
    const engine = createWhisperEngine({ resolveModelPath: () => 'a.bin', load: loader })

    await expect(engine.transcribe(AUDIO)).rejects.toBeInstanceOf(SpeechError)
    const second = await engine.transcribe(AUDIO)

    expect(second.segments).toHaveLength(1)
    expect(log.filter((entry) => entry === 'load a.bin')).toHaveLength(2)
  })

  test('switches model only after the transcription in progress has ended', async () => {
    const { loader, log } = fakeLibrary({ transcribeMs: 10 })
    let path = 'a.bin'
    const engine = createWhisperEngine({ resolveModelPath: () => path, load: loader })

    const first = engine.transcribe(AUDIO)
    path = 'b.bin'
    await Promise.all([first, engine.transcribe(AUDIO)])

    expect(log).toEqual([
      'load a.bin',
      'start a.bin',
      'end a.bin',
      'release a.bin',
      'load b.bin',
      'start b.bin',
      'end b.bin'
    ])
  })

  test('frees the model on dispose, after pending work', async () => {
    const { loader, log } = fakeLibrary({ transcribeMs: 10 })
    const engine = createWhisperEngine({ resolveModelPath: () => 'a.bin', load: loader })

    const pending = engine.transcribe(AUDIO)
    await Promise.all([pending, engine.dispose()])

    expect(log.at(-1)).toBe('release a.bin')
    expect(log.indexOf('end a.bin')).toBeLessThan(log.indexOf('release a.bin'))
  })
})
