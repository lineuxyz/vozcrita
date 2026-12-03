import { createHash } from 'node:crypto'
import { createWriteStream, existsSync, mkdirSync, statSync } from 'node:fs'
import { rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { SpeechModelState, SpeechModelStatus } from '@shared/api'
import { SPEECH_MODEL_CATALOG, type SpeechModelId } from '@shared/settings'

export interface SpeechModel {
  readonly id: string
  readonly label: string
  readonly fileName: string
  readonly url: string
  readonly sizeBytes: number
  /** Hex SHA-256 of the file, checked after every download. */
  readonly sha256: string
}

const HUGGING_FACE_WHISPER = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main'

interface ModelFile {
  readonly fileName: string
  readonly sha256: string
}

/**
 * Whisper models in whisper.cpp's ggml format, published by its author.
 * Sizes (in the shared catalog) and checksums come from the repository's file metadata.
 */
const MODEL_FILES: Readonly<Record<SpeechModelId, ModelFile>> = {
  'large-v3-turbo-q5': {
    fileName: 'ggml-large-v3-turbo-q5_0.bin',
    sha256: '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2'
  },
  'small-q8': {
    fileName: 'ggml-small-q8_0.bin',
    sha256: '49c8fb02b65e6049d5fa6c04f81f53b867b5ec9540406812c643f177317f779f'
  },
  'base-q8': {
    fileName: 'ggml-base-q8_0.bin',
    sha256: 'c577b9a86e7e048a0b7eada054f4dd79a56bbfa911fbdacf900ac5b567cbb7d9'
  }
}

export const SPEECH_MODELS: readonly SpeechModel[] = SPEECH_MODEL_CATALOG.map((entry) => ({
  id: entry.id,
  label: entry.label,
  sizeBytes: entry.sizeBytes,
  fileName: MODEL_FILES[entry.id].fileName,
  url: `${HUGGING_FACE_WHISPER}/${MODEL_FILES[entry.id].fileName}`,
  sha256: MODEL_FILES[entry.id].sha256
}))

export interface ModelStore {
  status(modelId: string): SpeechModelStatus
  /** Absolute path of the model file, or null until it has been downloaded. */
  pathFor(modelId: string): string | null
  download(modelId: string): Promise<void>
}

export interface ModelStoreOptions {
  /** Folder where model files live; created on first download. */
  readonly directory: string
  readonly models?: readonly SpeechModel[]
  readonly fetch?: typeof fetch
  readonly onStatus?: (status: SpeechModelStatus) => void
  /** How long the server may stay silent before the download is given up. */
  readonly stallTimeoutMs?: number
}

/** Minimum change in progress worth telling the interface about. */
const PROGRESS_STEP = 0.01
const PARTIAL_SUFFIX = '.part'
const DEFAULT_STALL_TIMEOUT_MS = 60_000

interface StallWatch {
  /** Aborts when nothing has arrived for the whole timeout. */
  readonly signal: AbortSignal
  /** Called whenever the server shows it is still there. */
  touch(): void
  stop(): void
}

function watchForStall(timeoutMs: number): StallWatch {
  const controller = new AbortController()
  let timer: NodeJS.Timeout | undefined

  function touch(): void {
    clearTimeout(timer)
    timer = setTimeout(
      () => controller.abort(new Error('Download stalled: the server stopped sending')),
      timeoutMs
    )
  }

  return { signal: controller.signal, touch, stop: () => clearTimeout(timer) }
}

interface Transfer {
  readonly state: SpeechModelState
  readonly progress: number
}

interface DownloadMeter {
  /** Lets the bytes through while counting and hashing them. */
  readonly stream: Transform
  /** Whether what went through is, byte for byte, the model that was asked for. */
  isTheModel(): boolean
}

function meterDownload(
  model: SpeechModel,
  onPiece: () => void,
  onProgress: (progress: number) => void
): DownloadMeter {
  const hash = createHash('sha256')
  let received = 0
  let reported = 0

  const stream = new Transform({
    transform(piece: Buffer, _encoding, done) {
      onPiece()
      received += piece.length
      if (received > model.sizeBytes) {
        // Whatever this is, it is not the model: stop before it fills the disk.
        done(new Error('Download is larger than the model should be'))
        return
      }
      hash.update(piece)
      const progress = Math.min(received / model.sizeBytes, 1)
      if (progress - reported >= PROGRESS_STEP) {
        reported = progress
        onProgress(progress)
      }
      done(null, piece)
    }
  })

  return {
    stream,
    isTheModel: () => received === model.sizeBytes && hash.digest('hex') === model.sha256
  }
}

export function createModelStore(options: ModelStoreOptions): ModelStore {
  const models = options.models ?? SPEECH_MODELS
  const fetchModel = options.fetch ?? fetch
  const notify = options.onStatus ?? (() => undefined)
  const stallTimeoutMs = options.stallTimeoutMs ?? DEFAULT_STALL_TIMEOUT_MS
  const transfers = new Map<string, Transfer>()
  const downloads = new Map<string, Promise<void>>()

  function requireModel(modelId: string): SpeechModel {
    const model = models.find((candidate) => candidate.id === modelId)
    if (!model) throw new Error(`Unknown speech model: ${modelId}`)
    return model
  }

  function filePath(model: SpeechModel): string {
    return join(options.directory, model.fileName)
  }

  function isOnDisk(model: SpeechModel): boolean {
    const path = filePath(model)
    return existsSync(path) && statSync(path).size === model.sizeBytes
  }

  function status(modelId: string): SpeechModelStatus {
    const model = requireModel(modelId)
    const underway = transfers.get(modelId)
    // A finished download whose file has since been deleted counts as missing again.
    const stillUnderway = underway && underway.state !== 'ready' ? underway : null
    const transfer: Transfer = isOnDisk(model)
      ? { state: 'ready', progress: 1 }
      : (stillUnderway ?? { state: 'missing', progress: 0 })

    return { id: model.id, label: model.label, sizeBytes: model.sizeBytes, ...transfer }
  }

  function report(modelId: string, transfer: Transfer): void {
    transfers.set(modelId, transfer)
    notify(status(modelId))
  }

  async function fetchToDisk(model: SpeechModel): Promise<void> {
    const target = filePath(model)
    const partial = `${target}${PARTIAL_SUFFIX}`
    mkdirSync(options.directory, { recursive: true })
    const stall = watchForStall(stallTimeoutMs)

    try {
      stall.touch()
      const response = await fetchModel(model.url, { signal: stall.signal })
      if (!response.ok || !response.body) {
        throw new Error(`Download failed with HTTP ${response.status}`)
      }

      const meter = meterDownload(model, stall.touch, (progress) =>
        report(model.id, { state: 'downloading', progress })
      )
      await pipeline(
        Readable.fromWeb(response.body as never),
        meter.stream,
        createWriteStream(partial),
        { signal: stall.signal }
      )

      if (!meter.isTheModel()) {
        throw new Error('Downloaded file failed the checksum verification')
      }
      await rename(partial, target)
    } catch (error: unknown) {
      await rm(partial, { force: true })
      // An aborted stream reports a generic "aborted"; the reason says what actually happened.
      throw stall.signal.aborted ? stall.signal.reason : error
    } finally {
      stall.stop()
    }
  }

  async function runDownload(model: SpeechModel): Promise<void> {
    report(model.id, { state: 'downloading', progress: 0 })
    try {
      await fetchToDisk(model)
      report(model.id, { state: 'ready', progress: 1 })
    } catch (error: unknown) {
      report(model.id, { state: 'failed', progress: 0 })
      throw error
    } finally {
      downloads.delete(model.id)
    }
  }

  function download(modelId: string): Promise<void> {
    try {
      const model = requireModel(modelId)
      if (isOnDisk(model)) return Promise.resolve()

      const running = downloads.get(modelId) ?? runDownload(model)
      downloads.set(modelId, running)
      return running
    } catch (error: unknown) {
      return Promise.reject(error)
    }
  }

  function pathFor(modelId: string): string | null {
    const model = requireModel(modelId)
    return isOnDisk(model) ? filePath(model) : null
  }

  return { status, pathFor, download }
}
