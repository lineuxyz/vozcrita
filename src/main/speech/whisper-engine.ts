import { availableParallelism } from 'node:os'
import { initWhisper } from '@fugood/whisper.node'
import { SAMPLE_RATE_HZ } from '@shared/session'
import { isNonSpeech, toPcm16 } from './audio-format'
import type { SpeechEngine, SpeechRequest, SpeechResult } from './speech-engine'

/** The part of the whisper library this engine uses; tests supply a stand-in. */
export interface WhisperContext {
  transcribeData(
    audio: ArrayBuffer | SharedArrayBuffer,
    options: { language: string; temperature: number; maxThreads: number }
  ): { promise: Promise<WhisperOutput> }
  release(): Promise<void>
}

interface WhisperOutput {
  readonly language?: string
  readonly segments: readonly { readonly t0: number; readonly t1: number; readonly text: string }[]
}

export type WhisperLoader = (options: {
  filePath: string
  useGpu: boolean
}) => Promise<WhisperContext>

const loadWithWhisperCpp: WhisperLoader = (options) => initWhisper(options)

/** whisper.cpp refuses input shorter than about a second, so short chunks are padded. */
const MIN_INPUT_SAMPLES = SAMPLE_RATE_HZ
const MAX_THREADS = 8

export type SpeechErrorCode = 'model-missing' | 'engine-failed'

export class SpeechError extends Error {
  readonly code: SpeechErrorCode

  constructor(code: SpeechErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'SpeechError'
    this.code = code
  }
}

export interface WhisperEngineOptions {
  /** Path of the selected model file, or null while it has not been downloaded. */
  readonly resolveModelPath: () => string | null
  /** Loads a model file; whisper.cpp unless a test replaces it. */
  readonly load?: WhisperLoader
}

export interface WhisperEngine extends SpeechEngine {
  /** Frees the model from memory; the next request loads it again. */
  dispose(): Promise<void>
}

interface LoadedModel {
  readonly path: string
  readonly context: WhisperContext
}

/** Speech recognition with whisper.cpp, running locally (Metal on Apple Silicon). */
export function createWhisperEngine(options: WhisperEngineOptions): WhisperEngine {
  const load = options.load ?? loadWithWhisperCpp
  let loaded: LoadedModel | null = null
  let lastTurn: Promise<unknown> = Promise.resolve()

  /**
   * Runs one piece of work at a time, in the order it was asked for. The model
   * is a single native object: it must not transcribe two things at once, nor
   * be freed or swapped while it is transcribing.
   */
  function inTurn<T>(work: () => Promise<T>): Promise<T> {
    const turn = lastTurn.then(work)
    // The next turn starts whether this one succeeded or not.
    lastTurn = turn.catch(() => undefined)
    return turn
  }

  async function unload(): Promise<void> {
    const model = loaded
    loaded = null
    await model?.context.release()
  }

  /** Loads the model on first use and reloads when the person picks another one. */
  async function contextFor(path: string): Promise<WhisperContext> {
    if (loaded?.path === path) return loaded.context
    await unload()
    // Kept only once loading succeeded, so a failed load is tried again next time.
    const context = await load({ filePath: path, useGpu: true })
    loaded = { path, context }
    return context
  }

  async function recognize(path: string, request: SpeechRequest): Promise<SpeechResult> {
    try {
      const context = await contextFor(path)
      const { promise } = context.transcribeData(toPcm16(request.samples, MIN_INPUT_SAMPLES), {
        language: request.language,
        temperature: 0,
        maxThreads: Math.min(MAX_THREADS, availableParallelism())
      })
      const result = await promise

      return {
        language: result.language ?? request.language,
        segments: result.segments
          .filter((segment) => !isNonSpeech(segment.text))
          .map((segment) => ({ startMs: segment.t0, endMs: segment.t1, text: segment.text.trim() }))
      }
    } catch (error: unknown) {
      if (error instanceof SpeechError) throw error
      const reason = error instanceof Error ? error.message : 'unknown failure'
      throw new SpeechError('engine-failed', `Speech recognition failed: ${reason}`, {
        cause: error
      })
    }
  }

  return {
    async transcribe(request) {
      // The model is the one selected when the audio arrives, not when its turn comes.
      const path = options.resolveModelPath()
      if (!path) {
        throw new SpeechError('model-missing', 'The speech model has not been downloaded yet')
      }
      return inTurn(() => recognize(path, request))
    },
    dispose: () => inTurn(unload)
  }
}
