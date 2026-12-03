import { beforeEach, describe, expect, test } from 'vitest'
import type { NewTranscript } from '@shared/types'
import { openDatabase, type AppDatabase } from './database'
import { createTranscriptRepository, type TranscriptRepository } from './transcript-repository'

const BASE_TIME = 1_700_000_000_000

function dictation(overrides: Partial<NewTranscript> = {}): NewTranscript {
  return {
    kind: 'dictation',
    title: 'Ideia do projeto',
    rawText: 'eu queria montar um projeto de transcrição',
    polishedText: null,
    notes: null,
    segments: [{ startMs: 0, endMs: 2000, text: 'eu queria montar um projeto', source: 'mic' }],
    language: 'pt',
    durationMs: 2000,
    ...overrides
  }
}

describe('transcript repository', () => {
  let database: AppDatabase
  let repository: TranscriptRepository
  let clock: number
  let nextId: number

  beforeEach(() => {
    database = openDatabase(':memory:')
    clock = BASE_TIME
    nextId = 0
    repository = createTranscriptRepository(database, {
      now: () => clock++,
      newId: () => `id-${++nextId}`
    })
  })

  test('creates a transcript and reads it back with id and creation time', () => {
    const created = repository.create(dictation())

    expect(created.id).toBe('id-1')
    expect(created.createdAt).toBe(BASE_TIME)
    expect(repository.findById('id-1')).toEqual(created)
  })

  test('returns null when the id does not exist', () => {
    expect(repository.findById('missing')).toBeNull()
  })

  test('preserves segments and meeting notes through storage', () => {
    const notes = {
      summary: 'Definimos o orçamento.',
      topics: [{ title: 'Orçamento', points: ['Teto de 10 mil'] }],
      decisions: ['Aprovar o teto'],
      actionItems: [{ task: 'Enviar planilha', owner: null }]
    }

    const created = repository.create(dictation({ kind: 'meeting', notes }))

    expect(repository.findById(created.id)?.notes).toEqual(notes)
    expect(repository.findById(created.id)?.segments).toEqual(created.segments)
  })

  test('lists summaries newest first', () => {
    repository.create(dictation({ title: 'Primeira' }))
    repository.create(dictation({ title: 'Segunda' }))

    const titles = repository.list().map((summary) => summary.title)

    expect(titles).toEqual(['Segunda', 'Primeira'])
  })

  test('uses polished text for the preview when available', () => {
    repository.create(dictation({ rawText: 'texto cru', polishedText: 'Texto polido.' }))

    expect(repository.list()[0].preview).toBe('Texto polido.')
  })

  test('filters the list by kind', () => {
    repository.create(dictation({ title: 'Ditado' }))
    repository.create(dictation({ kind: 'meeting', title: 'Reunião' }))

    const titles = repository.list({ kind: 'meeting' }).map((summary) => summary.title)

    expect(titles).toEqual(['Reunião'])
  })

  test('paginates with limit and offset', () => {
    repository.create(dictation({ title: 'A' }))
    repository.create(dictation({ title: 'B' }))
    repository.create(dictation({ title: 'C' }))

    const page = repository.list({ limit: 1, offset: 1 }).map((summary) => summary.title)

    expect(page).toEqual(['B'])
  })

  test('finds transcripts by a word regardless of accents and case', () => {
    repository.create(dictation({ title: 'Compras', rawText: 'lista de mercado' }))
    repository.create(dictation({ title: 'Planejamento', rawText: 'pauta da Reunião de equipe' }))

    const titles = repository.list({ query: 'reuniao' }).map((summary) => summary.title)

    expect(titles).toEqual(['Planejamento'])
  })

  test('matches word prefixes while the user is still typing', () => {
    repository.create(dictation({ title: 'Planejamento', rawText: 'transcrição da conversa' }))

    expect(repository.list({ query: 'transc' })).toHaveLength(1)
  })

  test('treats search punctuation as plain text instead of failing', () => {
    repository.create(dictation())

    expect(() => repository.list({ query: '"projeto" AND (' })).not.toThrow()
    expect(repository.list({ query: '   ' })).toHaveLength(1)
  })

  test('updates polished text and makes it searchable', () => {
    const created = repository.create(dictation())

    const updated = repository.update(created.id, {
      polishedText: 'Eu queria montar um aplicativo.'
    })

    expect(updated?.polishedText).toBe('Eu queria montar um aplicativo.')
    expect(repository.list({ query: 'aplicativo' })).toHaveLength(1)
  })

  test('returns null when updating an unknown id', () => {
    expect(repository.update('missing', { title: 'x' })).toBeNull()
  })

  test('deletes a transcript and removes it from search', () => {
    const created = repository.create(dictation())

    expect(repository.delete(created.id)).toBe(true)
    expect(repository.findById(created.id)).toBeNull()
    expect(repository.list({ query: 'projeto' })).toHaveLength(0)
    expect(repository.delete(created.id)).toBe(false)
  })

  test('rejects an invalid transcript before writing anything', () => {
    const invalid = { ...dictation(), kind: 'podcast' } as unknown as NewTranscript

    expect(() => repository.create(invalid)).toThrow()
    expect(repository.list()).toHaveLength(0)
  })
})
