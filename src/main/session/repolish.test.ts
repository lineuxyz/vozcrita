import { beforeEach, describe, expect, test } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/settings'
import type { SessionResult } from '@shared/session'
import type { NewTranscript } from '@shared/types'
import { ModelError } from '../polish/language-model'
import type { Polisher } from '../polish/polisher'
import { openDatabase } from '../storage/database'
import {
  createTranscriptRepository,
  type TranscriptRepository
} from '../storage/transcript-repository'
import { createRepolisher } from './repolish'

const DICTATION: NewTranscript = {
  kind: 'dictation',
  title: 'Oi tudo bem',
  rawText: 'oi tudo bem',
  polishedText: null,
  notes: null,
  segments: [{ startMs: 0, endMs: 900, text: 'oi tudo bem', source: 'mic' }],
  language: 'pt',
  durationMs: 1000
}

const MEETING: NewTranscript = {
  ...DICTATION,
  kind: 'meeting',
  title: 'Reunião de 3 de dezembro',
  rawText: '[00:00] Você: oi tudo bem'
}

const workingPolisher: Polisher = {
  polishDictation: async () => 'Oi, tudo bem?',
  summarizeMeeting: async () => ({
    title: 'Alinhamento',
    notes: { summary: 'Resumo.', topics: [], decisions: [], actionItems: [] }
  })
}

describe('repolish', () => {
  let transcripts: TranscriptRepository
  let polisher: Polisher | null

  function repolish(id: string): Promise<SessionResult> {
    return createRepolisher({
      transcripts,
      getSettings: () => DEFAULT_SETTINGS,
      getPolisher: () => polisher,
      logError: () => undefined
    })(id)
  }

  beforeEach(() => {
    transcripts = createTranscriptRepository(openDatabase(':memory:'))
    polisher = workingPolisher
  })

  test('stores the polished text of a dictation saved without it', async () => {
    const saved = transcripts.create(DICTATION)

    const result = await repolish(saved.id)

    expect(result.polishError).toBeNull()
    expect(result.transcript?.polishedText).toBe('Oi, tudo bem?')
    expect(transcripts.findById(saved.id)?.polishedText).toBe('Oi, tudo bem?')
  })

  test('stores the notes and the title of a meeting saved without them', async () => {
    const saved = transcripts.create(MEETING)

    const result = await repolish(saved.id)

    expect(result.transcript?.title).toBe('Alinhamento')
    expect(result.transcript?.notes?.summary).toBe('Resumo.')
  })

  test('reports a missing key and leaves the transcript untouched', async () => {
    const saved = transcripts.create(DICTATION)
    polisher = null

    const result = await repolish(saved.id)

    expect(result).toEqual({ transcript: saved, polishError: 'missing-key', failedChunks: 0 })
  })

  test('reports why the model failed and leaves the transcript untouched', async () => {
    const saved = transcripts.create(DICTATION)
    polisher = {
      polishDictation: () => Promise.reject(new ModelError('rate-limited', 'slow down')),
      summarizeMeeting: () => Promise.reject(new ModelError('rate-limited', 'slow down'))
    }

    const result = await repolish(saved.id)

    expect(result.polishError).toBe('rate-limited')
    expect(transcripts.findById(saved.id)?.polishedText).toBeNull()
  })

  test('keeps the polished text already saved when the model returns nothing', async () => {
    const saved = transcripts.create({ ...DICTATION, polishedText: 'Oi, tudo bem?' })
    polisher = { ...workingPolisher, polishDictation: async () => '' }

    const result = await repolish(saved.id)

    expect(result).toEqual({ transcript: saved, polishError: null, failedChunks: 0 })
    expect(transcripts.findById(saved.id)?.polishedText).toBe('Oi, tudo bem?')
  })

  test('rejects an id that does not exist', async () => {
    await expect(repolish('nope')).rejects.toThrow('Transcript not found')
  })
})
