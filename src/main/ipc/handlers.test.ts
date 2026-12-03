import { beforeEach, describe, expect, test } from 'vitest'
import { ZodError } from 'zod'
import { CHANNELS, type RecorderStatus } from '@shared/api'
import { SAMPLE_RATE_HZ, type AudioChunk } from '@shared/session'
import type { Settings } from '@shared/settings'
import { openDatabase } from '../storage/database'
import { createApiKeyVault } from '../storage/api-key-vault'
import { createSettingsRepository } from '../storage/settings-repository'
import {
  createTranscriptRepository,
  type TranscriptRepository
} from '../storage/transcript-repository'
import { createHandlers, type Handlers, type HandlerServices } from './handlers'

const plainBox = {
  isAvailable: () => true,
  encrypt: (text: string) => Buffer.from(text, 'utf8'),
  decrypt: (cipher: Buffer) => cipher.toString('utf8')
}

/** A combination the pretend system refuses, as if another app owned it. */
const TAKEN_SHORTCUT = 'Alt+F9'

interface Recorded {
  pushed: { sessionId: string; chunk: AudioChunk }[]
  copied: string[]
  settingsSeen: Settings[]
  downloads: string[]
  recorderStatuses: RecorderStatus[]
}

interface Built {
  handlers: Handlers
  recorded: Recorded
  transcripts: TranscriptRepository
  /** Makes the speech model look as if it was never downloaded. */
  removeModel: () => void
}

function build(): Built {
  const database = openDatabase(':memory:')
  const recorded: Recorded = {
    pushed: [],
    copied: [],
    settingsSeen: [],
    downloads: [],
    recorderStatuses: []
  }

  const transcripts = createTranscriptRepository(database)
  let modelPath: string | null = '/models/ggml-test.bin'

  const services: HandlerServices = {
    transcripts,
    settings: createSettingsRepository(database),
    vault: createApiKeyVault(database, plainBox, {}),
    models: {
      status: (id) => ({ id, label: id, sizeBytes: 1, state: 'missing', progress: 0 }),
      pathFor: () => modelPath,
      download: async (id) => void recorded.downloads.push(id)
    },
    sessions: {
      start: (kind) => ({ sessionId: 'session-1', kind }),
      pushAudio: (sessionId, chunk) => void recorded.pushed.push({ sessionId, chunk }),
      finish: async () => ({ transcript: null, polishError: null, failedChunks: 0 }),
      cancel: () => undefined,
      cancelAll: () => undefined
    },
    repolish: async () => ({ transcript: null, polishError: null, failedChunks: 0 }),
    copyText: async (text) => void recorded.copied.push(text),
    appInfo: () => ({ platform: 'darwin', version: '0.1.0' }),
    onSettingsChanged: (settings) => {
      recorded.settingsSeen.push(settings)
      return settings.dictationShortcut !== TAKEN_SHORTCUT
    },
    onRecorderStatus: (status) => void recorded.recorderStatuses.push(status)
  }

  return {
    handlers: createHandlers(services),
    recorded,
    transcripts,
    removeModel: () => {
      modelPath = null
    }
  }
}

describe('IPC handlers', () => {
  let handlers: Handlers
  let recorded: Recorded
  let transcripts: TranscriptRepository
  let removeModel: () => void

  beforeEach(() => {
    ;({ handlers, recorded, transcripts, removeModel } = build())
  })

  test('answers every channel the interface can call', () => {
    expect(Object.keys(handlers).toSorted()).toEqual(Object.values(CHANNELS).toSorted())
  })

  test('lists transcripts with or without options', () => {
    expect(handlers[CHANNELS.transcriptsList]()).toEqual([])
    expect(handlers[CHANNELS.transcriptsList]({ query: 'orçamento' })).toEqual([])
  })

  test('reads, renames and deletes a saved transcript', () => {
    const saved = transcripts.create({
      kind: 'dictation',
      title: 'Lista de compras',
      rawText: 'pão leite e café',
      polishedText: null,
      notes: null,
      segments: [],
      language: 'pt',
      durationMs: 2000
    })

    const renamed = handlers[CHANNELS.transcriptsUpdate](saved.id, { title: 'Mercado' })
    const found = handlers[CHANNELS.transcriptsGet](saved.id)
    handlers[CHANNELS.transcriptsRemove](saved.id)

    expect(renamed).toMatchObject({ id: saved.id, title: 'Mercado' })
    expect(found).toMatchObject({ title: 'Mercado', rawText: 'pão leite e café' })
    expect(handlers[CHANNELS.transcriptsGet](saved.id)).toBeNull()
  })

  test('takes a recording from start to finish, or drops it', async () => {
    const started = handlers[CHANNELS.sessionStart]('meeting')

    const finished = await handlers[CHANNELS.sessionFinish]('session-1', 90_000)

    expect(started).toEqual({ sessionId: 'session-1', kind: 'meeting' })
    expect(finished).toEqual({ transcript: null, polishError: null, failedChunks: 0 })
    expect(handlers[CHANNELS.sessionCancel]('session-1')).toBeUndefined()
    expect(() => handlers[CHANNELS.sessionFinish]('session-1', -5)).toThrow(ZodError)
  })

  test('refuses to start a recording while the speech model is not downloaded', () => {
    removeModel()

    expect(() => handlers[CHANNELS.sessionStart]('dictation')).toThrow(
      expect.objectContaining({ code: 'model-missing' })
    )
  })

  test('formats a saved transcript again on request', async () => {
    const result = await handlers[CHANNELS.transcriptsPolish]('abc')

    expect(result).toEqual({ transcript: null, polishError: null, failedChunks: 0 })
  })

  test('describes the app and the stored API key', () => {
    expect(handlers[CHANNELS.appInfo]()).toEqual({ platform: 'darwin', version: '0.1.0' })
    expect(handlers[CHANNELS.settingsGet]()).toMatchObject({ theme: 'system' })
    expect(handlers[CHANNELS.apiKeyStatus]()).toEqual({ present: false, hint: null })
  })

  test('rejects a request whose arguments have the wrong shape', () => {
    expect(() => handlers[CHANNELS.transcriptsGet](42)).toThrow(ZodError)
    expect(() => handlers[CHANNELS.transcriptsList]({ limit: -1 })).toThrow(ZodError)
    expect(() => handlers[CHANNELS.sessionStart]('podcast')).toThrow(ZodError)
    expect(() => handlers[CHANNELS.settingsUpdate]({ theme: 'neon' })).toThrow(ZodError)
  })

  test('saves a settings change and tells the app about it', () => {
    const updated = handlers[CHANNELS.settingsUpdate]({ theme: 'dark' }) as Settings

    expect(updated.theme).toBe('dark')
    expect(recorded.settingsSeen).toEqual([updated])
  })

  test('undoes a settings change the system refuses and says it failed', () => {
    const before = handlers[CHANNELS.settingsGet]() as Settings

    expect(() =>
      handlers[CHANNELS.settingsUpdate]({ dictationShortcut: TAKEN_SHORTCUT, theme: 'dark' })
    ).toThrow(/refused/i)

    expect(handlers[CHANNELS.settingsGet]()).toEqual(before)
    expect(recorded.settingsSeen.at(-1)).toEqual(before)
  })

  test('a settings change leaves the settings it does not mention alone', () => {
    handlers[CHANNELS.settingsUpdate]({ speechModel: 'base-q8' })

    const updated = handlers[CHANNELS.settingsUpdate]({ theme: 'dark' }) as Settings

    expect(updated).toMatchObject({ speechModel: 'base-q8', theme: 'dark' })
  })

  test('reports and downloads the speech model chosen in the settings', async () => {
    handlers[CHANNELS.settingsUpdate]({ speechModel: 'small-q8' })

    expect(handlers[CHANNELS.speechStatus]()).toMatchObject({ id: 'small-q8', state: 'missing' })
    await handlers[CHANNELS.speechDownload]()
    expect(recorded.downloads).toEqual(['small-q8'])
  })

  test('passes a stretch of audio on to its session', () => {
    const chunk: AudioChunk = { source: 'mic', startMs: 250, samples: new Float32Array(1600) }

    handlers[CHANNELS.sessionPushAudio]('session-1', chunk)

    expect(recorded.pushed).toEqual([{ sessionId: 'session-1', chunk }])
  })

  test('rejects audio that is empty, absurdly long or not audio at all', () => {
    const push = handlers[CHANNELS.sessionPushAudio]
    const tooLong = new Float32Array(SAMPLE_RATE_HZ * 60)

    expect(() => push('session-1', { source: 'mic', startMs: 0, samples: [] })).toThrow(ZodError)
    expect(() =>
      push('session-1', { source: 'mic', startMs: 0, samples: new Float32Array(0) })
    ).toThrow(ZodError)
    expect(() => push('session-1', { source: 'mic', startMs: 0, samples: tooLong })).toThrow(
      ZodError
    )
    expect(() =>
      push('session-1', { source: 'tape', startMs: 0, samples: new Float32Array(8) })
    ).toThrow(ZodError)
  })

  test('rejects audio with samples that are not numbers', () => {
    const samples = new Float32Array(1600)
    samples[800] = Number.NaN

    expect(() =>
      handlers[CHANNELS.sessionPushAudio]('session-1', { source: 'mic', startMs: 0, samples })
    ).toThrow(ZodError)
  })

  test('copies text for the person to paste elsewhere', async () => {
    await handlers[CHANNELS.appCopyText]('Olá, mundo.')

    expect(recorded.copied).toEqual(['Olá, mundo.'])
  })

  test('passes on where the recording stands, for the tray', () => {
    const status: RecorderStatus = { phase: 'recording', kind: 'meeting' }

    const answer = handlers[CHANNELS.appReportRecorder](status)
    handlers[CHANNELS.appReportRecorder]({ phase: 'idle', kind: null })

    expect(answer).toBeUndefined()
    expect(recorded.recorderStatuses).toEqual([status, { phase: 'idle', kind: null }])
  })

  test('rejects a recording status with an unknown phase or kind, or that is not a status', () => {
    const report = handlers[CHANNELS.appReportRecorder]

    expect(() => report({ phase: 'rewinding', kind: null })).toThrow(ZodError)
    expect(() => report({ phase: 'recording', kind: 'podcast' })).toThrow(ZodError)
    expect(() => report({ phase: 'recording' })).toThrow(ZodError)
    expect(() => report('recording')).toThrow(ZodError)
    expect(recorded.recorderStatuses).toEqual([])
  })

  test('stores an API key and reports only its last characters', () => {
    const status = handlers[CHANNELS.apiKeySave]('sk-ant-api03-abcdefghijklmnopqrstuvWXYZ')

    expect(status).toEqual({ present: true, hint: '…WXYZ' })
    expect(handlers[CHANNELS.apiKeyClear]()).toEqual({ present: false, hint: null })
  })
})
