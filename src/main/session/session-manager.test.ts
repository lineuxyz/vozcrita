import { beforeEach, describe, expect, test } from 'vitest'
import { DEFAULT_SETTINGS, type Settings } from '@shared/settings'
import type { AudioChunk, SessionEvent } from '@shared/session'
import { ModelError } from '../polish/language-model'
import type { Polisher } from '../polish/polisher'
import type { SpeechEngine, SpeechResult } from '../speech/speech-engine'
import { openDatabase } from '../storage/database'
import {
  createTranscriptRepository,
  type TranscriptRepository
} from '../storage/transcript-repository'
import { createSessionManager, type SessionManager } from './session-manager'

const CREATED_AT = 1_800_000_000_000

function chunk(startMs: number, marker: number, source: AudioChunk['source'] = 'mic'): AudioChunk {
  return { source, startMs, samples: new Float32Array([marker]) }
}

/** An engine whose reply for each chunk is looked up by the chunk's first sample. */
function scriptedEngine(
  script: Record<number, string | Error>,
  delaysMs: Record<number, number> = {}
): SpeechEngine {
  return {
    async transcribe({ samples }): Promise<SpeechResult> {
      const marker = samples[0]
      await new Promise((resolve) => setTimeout(resolve, delaysMs[marker] ?? 0))
      const reply = script[marker]
      if (reply instanceof Error) throw reply
      return { language: 'pt', segments: [{ startMs: 100, endMs: 900, text: reply }] }
    }
  }
}

const workingPolisher: Polisher = {
  async polishDictation(segments) {
    return `${segments.map((segment) => segment.text).join(', ')}.`.replace(/^./, (c) =>
      c.toUpperCase()
    )
  },
  async summarizeMeeting() {
    return {
      title: 'Orçamento',
      notes: { summary: 'Resumo.', topics: [], decisions: ['Aprovar'], actionItems: [] }
    }
  }
}

function failingPolisher(error: Error): Polisher {
  return {
    polishDictation: () => Promise.reject(error),
    summarizeMeeting: () => Promise.reject(error)
  }
}

describe('session manager', () => {
  let transcripts: TranscriptRepository
  let events: SessionEvent[]
  let settings: Settings
  let polisher: Polisher | null

  function manager(engine: SpeechEngine): SessionManager {
    let nextId = 0
    return createSessionManager({
      speech: engine,
      transcripts,
      getSettings: () => settings,
      getPolisher: () => polisher,
      emit: (event) => events.push(event),
      newId: () => `session-${++nextId}`,
      now: () => CREATED_AT,
      logError: () => undefined
    })
  }

  beforeEach(() => {
    let nextTranscriptId = 0
    transcripts = createTranscriptRepository(openDatabase(':memory:'), {
      now: () => CREATED_AT,
      newId: () => `transcript-${++nextTranscriptId}`
    })
    events = []
    settings = DEFAULT_SETTINGS
    polisher = workingPolisher
  })

  test('emits each recognized segment offset to the recording timeline', async () => {
    const sessions = manager(scriptedEngine({ 1: 'olá mundo' }))
    const { sessionId } = sessions.start('dictation')

    sessions.pushAudio(sessionId, chunk(5000, 1))
    await sessions.finish(sessionId, { durationMs: 6000 })

    expect(events).toContainEqual({
      type: 'segment',
      sessionId,
      segment: { startMs: 5100, endMs: 5900, text: 'olá mundo', source: 'mic' }
    })
  })

  test('transcribes chunks in the order they were pushed even if the engine is slower on the first', async () => {
    const sessions = manager(scriptedEngine({ 1: 'primeiro', 2: 'segundo' }, { 1: 20, 2: 0 }))
    const { sessionId } = sessions.start('dictation')
    polisher = null

    sessions.pushAudio(sessionId, chunk(0, 1))
    sessions.pushAudio(sessionId, chunk(2000, 2))
    const result = await sessions.finish(sessionId, { durationMs: 4000 })

    expect(result.transcript?.rawText).toBe('primeiro segundo')
  })

  test('saves a polished dictation titled after its text', async () => {
    const sessions = manager(scriptedEngine({ 1: 'comprar pão', 2: 'e leite' }))
    const { sessionId } = sessions.start('dictation')

    sessions.pushAudio(sessionId, chunk(0, 1))
    sessions.pushAudio(sessionId, chunk(2000, 2))
    const result = await sessions.finish(sessionId, { durationMs: 4000 })

    expect(result.polishError).toBeNull()
    expect(result.transcript).toMatchObject({
      kind: 'dictation',
      rawText: 'comprar pão e leite',
      polishedText: 'Comprar pão, e leite.',
      title: 'Comprar pão, e leite',
      language: 'pt',
      durationMs: 4000,
      createdAt: CREATED_AT
    })
    expect(transcripts.findById(result.transcript!.id)).toEqual(result.transcript)
  })

  test('saves the raw text when polishing is unavailable', async () => {
    polisher = null
    const sessions = manager(scriptedEngine({ 1: 'sem chave configurada' }))
    const { sessionId } = sessions.start('dictation')

    sessions.pushAudio(sessionId, chunk(0, 1))
    const result = await sessions.finish(sessionId, { durationMs: 1000 })

    expect(result.transcript?.polishedText).toBeNull()
    expect(result.transcript?.title).toBe('sem chave configurada')
    expect(result.polishError).toBeNull()
  })

  test('skips polishing when the person turned it off', async () => {
    settings = { ...DEFAULT_SETTINGS, polishEnabled: false }
    const sessions = manager(scriptedEngine({ 1: 'texto cru' }))
    const { sessionId } = sessions.start('dictation')

    sessions.pushAudio(sessionId, chunk(0, 1))
    const result = await sessions.finish(sessionId, { durationMs: 1000 })

    expect(result.transcript?.polishedText).toBeNull()
  })

  test('keeps the transcript and reports why when polishing fails', async () => {
    polisher = failingPolisher(new ModelError('invalid-key', 'rejected'))
    const sessions = manager(scriptedEngine({ 1: 'texto importante' }))
    const { sessionId } = sessions.start('dictation')

    sessions.pushAudio(sessionId, chunk(0, 1))
    const result = await sessions.finish(sessionId, { durationMs: 1000 })

    expect(result.polishError).toBe('invalid-key')
    expect(result.transcript?.rawText).toBe('texto importante')
    expect(result.transcript?.polishedText).toBeNull()
    expect(transcripts.list()).toHaveLength(1)
  })

  test('saves a meeting as a dialogue with notes and the model title', async () => {
    const sessions = manager(scriptedEngine({ 1: 'vamos ao orçamento', 2: 'pode ser' }))
    const { sessionId } = sessions.start('meeting')

    sessions.pushAudio(sessionId, chunk(0, 1, 'system'))
    sessions.pushAudio(sessionId, chunk(3000, 2, 'mic'))
    const result = await sessions.finish(sessionId, { durationMs: 5000 })

    expect(result.transcript).toMatchObject({
      kind: 'meeting',
      title: 'Orçamento',
      rawText: '[00:00] Participantes: vamos ao orçamento\n[00:03] Você: pode ser',
      polishedText: null
    })
    expect(result.transcript?.notes?.decisions).toEqual(['Aprovar'])
  })

  test('names a meeting after its date when notes could not be written', async () => {
    polisher = failingPolisher(new ModelError('network', 'offline'))
    const sessions = manager(scriptedEngine({ 1: 'reunião sem internet' }))
    const { sessionId } = sessions.start('meeting')

    sessions.pushAudio(sessionId, chunk(0, 1, 'system'))
    const result = await sessions.finish(sessionId, { durationMs: 1000 })

    expect(result.polishError).toBe('network')
    expect(result.transcript?.notes).toBeNull()
    expect(result.transcript?.title).toMatch(/^Reunião de /)
  })

  test('saves nothing when no speech was recognized', async () => {
    const sessions = manager(scriptedEngine({ 1: '   ' }))
    const { sessionId } = sessions.start('dictation')

    sessions.pushAudio(sessionId, chunk(0, 1))
    const result = await sessions.finish(sessionId, { durationMs: 1000 })

    expect(result.transcript).toBeNull()
    expect(transcripts.list()).toHaveLength(0)
  })

  test('keeps what was recognized when one chunk fails and counts the failure', async () => {
    polisher = null
    const sessions = manager(scriptedEngine({ 1: new Error('decoder crashed'), 2: 'sobrou isto' }))
    const { sessionId } = sessions.start('dictation')

    sessions.pushAudio(sessionId, chunk(0, 1))
    sessions.pushAudio(sessionId, chunk(2000, 2))
    const result = await sessions.finish(sessionId, { durationMs: 4000 })

    expect(result.failedChunks).toBe(1)
    expect(result.transcript?.rawText).toBe('sobrou isto')
    expect(events).toContainEqual({ type: 'chunk-failed', sessionId })
  })

  test('fails the session when every chunk fails', async () => {
    const sessions = manager(scriptedEngine({ 1: new Error('model not loaded') }))
    const { sessionId } = sessions.start('dictation')

    sessions.pushAudio(sessionId, chunk(0, 1))

    await expect(sessions.finish(sessionId, { durationMs: 1000 })).rejects.toThrow(
      'model not loaded'
    )
    expect(transcripts.list()).toHaveLength(0)
  })

  test('reports each stage of finishing in order', async () => {
    const sessions = manager(scriptedEngine({ 1: 'etapas' }))
    const { sessionId } = sessions.start('dictation')

    sessions.pushAudio(sessionId, chunk(0, 1))
    await sessions.finish(sessionId, { durationMs: 1000 })

    const stages = events.flatMap((event) => (event.type === 'stage' ? [event.stage] : []))
    expect(stages).toEqual(['transcribing', 'polishing', 'saving'])
  })

  test('discards a cancelled session', async () => {
    const sessions = manager(scriptedEngine({ 1: 'não era para salvar' }))
    const { sessionId } = sessions.start('dictation')

    sessions.pushAudio(sessionId, chunk(0, 1))
    sessions.cancel(sessionId)

    await expect(sessions.finish(sessionId, { durationMs: 1000 })).rejects.toThrow(
      /unknown session/i
    )
    expect(transcripts.list()).toHaveLength(0)
  })

  test('refuses more audio once the recording is being finished', async () => {
    const sessions = manager(scriptedEngine({ 1: 'primeira parte' }, { 1: 20 }))
    const { sessionId } = sessions.start('dictation')
    sessions.pushAudio(sessionId, chunk(0, 1))

    const finishing = sessions.finish(sessionId, { durationMs: 1000 })

    expect(() => sessions.pushAudio(sessionId, chunk(2000, 1))).toThrow(/finish/i)
    await finishing
  })

  test('does not transcribe audio still queued when a recording is discarded', async () => {
    const heard: number[] = []
    const engine: SpeechEngine = {
      async transcribe({ samples }) {
        heard.push(samples[0])
        await new Promise((resolve) => setTimeout(resolve, 10))
        return { language: 'pt', segments: [{ startMs: 0, endMs: 500, text: 'descartado' }] }
      }
    }
    const sessions = manager(engine)
    const { sessionId } = sessions.start('dictation')

    sessions.pushAudio(sessionId, chunk(0, 1))
    sessions.pushAudio(sessionId, chunk(1000, 2))
    sessions.pushAudio(sessionId, chunk(2000, 3))
    await new Promise((resolve) => setTimeout(resolve, 2)) // the first chunk is now being heard
    sessions.cancel(sessionId)
    await new Promise((resolve) => setTimeout(resolve, 60))

    expect(heard).toEqual([1])
    expect(events).toEqual([])
  })

  test('saves nothing when the recording is discarded while it is being formatted', async () => {
    polisher = {
      ...workingPolisher,
      polishDictation: async () => {
        await new Promise((resolve) => setTimeout(resolve, 20))
        return 'Texto formatado.'
      }
    }
    const sessions = manager(scriptedEngine({ 1: 'texto' }))
    const { sessionId } = sessions.start('dictation')
    sessions.pushAudio(sessionId, chunk(0, 1))

    const finishing = sessions.finish(sessionId, { durationMs: 1000 })
    await new Promise((resolve) => setTimeout(resolve, 5))
    sessions.cancel(sessionId)
    const result = await finishing

    expect(result.transcript).toBeNull()
    expect(transcripts.list()).toHaveLength(0)
  })

  test('drops every open recording at once when the window goes away', () => {
    const sessions = manager(scriptedEngine({}))
    const first = sessions.start('dictation')
    const second = sessions.start('meeting')

    sessions.cancelAll()

    expect(() => sessions.pushAudio(first.sessionId, chunk(0, 1))).toThrow(/unknown session/i)
    expect(() => sessions.pushAudio(second.sessionId, chunk(0, 1))).toThrow(/unknown session/i)
  })

  test('labels the transcript with the language most of the audio was in', async () => {
    const languages: Record<number, string> = { 1: 'en', 2: 'pt', 3: 'pt' }
    const engine: SpeechEngine = {
      async transcribe({ samples }) {
        return {
          language: languages[samples[0]],
          segments: [{ startMs: 0, endMs: 500, text: 'fala' }]
        }
      }
    }
    polisher = null
    const sessions = manager(engine)
    const { sessionId } = sessions.start('dictation')

    sessions.pushAudio(sessionId, chunk(0, 1))
    sessions.pushAudio(sessionId, chunk(1000, 2))
    sessions.pushAudio(sessionId, chunk(2000, 3))
    const { transcript } = await sessions.finish(sessionId, { durationMs: 3000 })

    expect(transcript?.language).toBe('pt')
  })

  test('records the language as undetermined instead of "auto" when the engine could not tell', async () => {
    const engine: SpeechEngine = {
      async transcribe() {
        return { language: 'auto', segments: [{ startMs: 0, endMs: 500, text: 'fala' }] }
      }
    }
    polisher = null
    settings = { ...DEFAULT_SETTINGS, language: 'auto' }
    const sessions = manager(engine)
    const { sessionId } = sessions.start('dictation')

    sessions.pushAudio(sessionId, chunk(0, 1))
    const { transcript } = await sessions.finish(sessionId, { durationMs: 1000 })

    expect(transcript?.language).toBe('und')
  })

  test('shortens a meeting title the model wrote too long, so the meeting is still saved', async () => {
    polisher = {
      ...workingPolisher,
      summarizeMeeting: async () => ({
        title: 'Orçamento '.repeat(40),
        notes: { summary: 'Resumo.', topics: [], decisions: [], actionItems: [] }
      })
    }
    const sessions = manager(scriptedEngine({ 1: 'vamos falar do orçamento' }))
    const { sessionId } = sessions.start('meeting')

    sessions.pushAudio(sessionId, chunk(0, 1))
    const { transcript } = await sessions.finish(sessionId, { durationMs: 1000 })

    expect(transcript?.title.length).toBeLessThanOrEqual(120)
    expect(transcript?.title.startsWith('Orçamento Orçamento')).toBe(true)
  })

  test('rejects audio for a session that does not exist', () => {
    const sessions = manager(scriptedEngine({}))

    expect(() => sessions.pushAudio('nope', chunk(0, 1))).toThrow(/unknown session/i)
  })
})
