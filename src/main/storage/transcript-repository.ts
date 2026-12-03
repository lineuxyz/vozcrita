import { randomUUID } from 'node:crypto'
import {
  MAX_PAGE_SIZE,
  newTranscriptSchema,
  transcriptPatchSchema,
  transcriptSchema,
  type ListOptions,
  type TranscriptPatch
} from '@shared/schemas'
import {
  bestText,
  type MeetingNotes,
  type NewTranscript,
  type Transcript,
  type TranscriptSummary
} from '@shared/types'
import { runInTransaction, type AppDatabase } from './database'

const DEFAULT_PAGE_SIZE = 50
const PREVIEW_LENGTH = 160

export interface TranscriptRepository {
  create(input: NewTranscript): Transcript
  findById(id: string): Transcript | null
  list(options?: ListOptions): TranscriptSummary[]
  update(id: string, patch: TranscriptPatch): Transcript | null
  delete(id: string): boolean
}

export interface RepositoryDependencies {
  readonly now: () => number
  readonly newId: () => string
}

const DEFAULT_DEPENDENCIES: RepositoryDependencies = {
  now: () => Date.now(),
  newId: () => randomUUID()
}

interface TranscriptRow {
  id: string
  kind: string
  title: string
  raw_text: string
  polished_text: string | null
  notes_json: string | null
  segments_json: string
  language: string
  duration_ms: number
  created_at: number
}

function rowToTranscript(row: TranscriptRow): Transcript {
  return transcriptSchema.parse({
    id: row.id,
    kind: row.kind,
    title: row.title,
    rawText: row.raw_text,
    polishedText: row.polished_text,
    notes: row.notes_json ? JSON.parse(row.notes_json) : null,
    segments: JSON.parse(row.segments_json),
    language: row.language,
    durationMs: row.duration_ms,
    createdAt: row.created_at
  })
}

function toPreview(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, PREVIEW_LENGTH)
}

function rowToSummary(row: TranscriptRow): TranscriptSummary {
  return {
    id: row.id,
    kind: row.kind as TranscriptSummary['kind'],
    title: row.title,
    preview: toPreview(bestText({ rawText: row.raw_text, polishedText: row.polished_text })),
    durationMs: row.duration_ms,
    createdAt: row.created_at
  }
}

function notesToText(notes: MeetingNotes | null): string {
  if (!notes) return ''
  return [
    notes.summary,
    ...notes.topics.flatMap((topic) => [topic.title, ...topic.points]),
    ...notes.decisions,
    ...notes.actionItems.map((item) => item.task)
  ].join('\n')
}

function searchableBody(transcript: Transcript): string {
  return [transcript.rawText, transcript.polishedText ?? '', notesToText(transcript.notes)].join(
    '\n'
  )
}

/**
 * Turns free text into an FTS5 query: every word must appear, each matched as a
 * prefix. Words are quoted so FTS operators typed by the user are inert.
 */
export function toFtsQuery(query: string): string | null {
  const words = query.match(/[\p{L}\p{N}]+/gu) ?? []
  return words.length > 0 ? words.map((word) => `"${word}"*`).join(' ') : null
}

function clampPageSize(limit: number | undefined): number {
  return Math.min(limit ?? DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE)
}

export function createTranscriptRepository(
  database: AppDatabase,
  dependencies: RepositoryDependencies = DEFAULT_DEPENDENCIES
): TranscriptRepository {
  const insertTranscript = database.prepare(`
    INSERT INTO transcripts
      (id, kind, title, raw_text, polished_text, notes_json, segments_json, language, duration_ms, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
  const updateTranscript = database.prepare(`
    UPDATE transcripts
       SET title = ?, raw_text = ?, polished_text = ?, notes_json = ?, segments_json = ?
     WHERE id = ?
  `)
  const selectById = database.prepare('SELECT * FROM transcripts WHERE id = ?')
  const deleteById = database.prepare('DELETE FROM transcripts WHERE id = ?')
  const insertIndex = database.prepare(
    'INSERT INTO transcripts_fts (id, title, body) VALUES (?, ?, ?)'
  )
  const deleteIndex = database.prepare('DELETE FROM transcripts_fts WHERE id = ?')

  function reindex(transcript: Transcript): void {
    deleteIndex.run(transcript.id)
    insertIndex.run(transcript.id, transcript.title, searchableBody(transcript))
  }

  function findById(id: string): Transcript | null {
    const row = selectById.get(id) as TranscriptRow | undefined
    return row ? rowToTranscript(row) : null
  }

  function create(input: NewTranscript): Transcript {
    const transcript: Transcript = {
      ...newTranscriptSchema.parse(input),
      id: dependencies.newId(),
      createdAt: dependencies.now()
    }

    runInTransaction(database, () => {
      insertTranscript.run(
        transcript.id,
        transcript.kind,
        transcript.title,
        transcript.rawText,
        transcript.polishedText,
        transcript.notes ? JSON.stringify(transcript.notes) : null,
        JSON.stringify(transcript.segments),
        transcript.language,
        transcript.durationMs,
        transcript.createdAt
      )
      reindex(transcript)
    })

    return transcript
  }

  function list(options: ListOptions = {}): TranscriptSummary[] {
    const ftsQuery = options.query ? toFtsQuery(options.query) : null
    const conditions = [
      ...(ftsQuery
        ? ['t.id IN (SELECT id FROM transcripts_fts WHERE transcripts_fts MATCH ?)']
        : []),
      ...(options.kind ? ['t.kind = ?'] : [])
    ]
    const parameters = [
      ...(ftsQuery ? [ftsQuery] : []),
      ...(options.kind ? [options.kind] : []),
      clampPageSize(options.limit),
      options.offset ?? 0
    ]
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''

    const rows = database
      .prepare(
        `SELECT t.* FROM transcripts t ${where}
          ORDER BY t.created_at DESC, t.rowid DESC
          LIMIT ? OFFSET ?`
      )
      .all(...parameters) as unknown as TranscriptRow[]

    return rows.map(rowToSummary)
  }

  function update(id: string, patch: TranscriptPatch): Transcript | null {
    const existing = findById(id)
    if (!existing) return null

    const updated: Transcript = { ...existing, ...transcriptPatchSchema.parse(patch) }

    runInTransaction(database, () => {
      updateTranscript.run(
        updated.title,
        updated.rawText,
        updated.polishedText,
        updated.notes ? JSON.stringify(updated.notes) : null,
        JSON.stringify(updated.segments),
        id
      )
      reindex(updated)
    })

    return updated
  }

  function remove(id: string): boolean {
    return runInTransaction(database, () => {
      deleteIndex.run(id)
      return Number(deleteById.run(id).changes) > 0
    })
  }

  return { create, findById, list, update, delete: remove }
}
