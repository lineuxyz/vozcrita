import { z } from 'zod'
import type { NewTranscript } from './types'

/** Runtime validation for data that crosses a boundary (IPC, disk, model output). */

const MAX_TITLE_LENGTH = 200
/** Far above what hours of speech produce, and small enough to refuse a runaway request. */
const MAX_TEXT_LENGTH = 2_000_000
const MAX_QUERY_LENGTH = 200
export const MAX_PAGE_SIZE = 200

export const transcriptKindSchema = z.enum(['dictation', 'meeting'])
export const audioSourceSchema = z.enum(['mic', 'system'])

export const segmentSchema = z.object({
  startMs: z.number().nonnegative(),
  endMs: z.number().nonnegative(),
  text: z.string(),
  source: audioSourceSchema
})

export const meetingNotesSchema = z.object({
  summary: z.string(),
  topics: z.array(z.object({ title: z.string(), points: z.array(z.string()) })),
  decisions: z.array(z.string()),
  actionItems: z.array(z.object({ task: z.string(), owner: z.string().nullable() }))
})

export const newTranscriptSchema = z.object({
  kind: transcriptKindSchema,
  title: z.string().min(1).max(MAX_TITLE_LENGTH),
  rawText: z.string().max(MAX_TEXT_LENGTH),
  polishedText: z.string().max(MAX_TEXT_LENGTH).nullable(),
  notes: meetingNotesSchema.nullable(),
  segments: z.array(segmentSchema),
  language: z.string().min(2),
  durationMs: z.number().nonnegative()
})

export const transcriptSchema = newTranscriptSchema.extend({
  id: z.string().min(1),
  createdAt: z.number().int().nonnegative()
})

export const transcriptPatchSchema = newTranscriptSchema
  .pick({ title: true, rawText: true, polishedText: true, notes: true, segments: true })
  .partial()

export const listOptionsSchema = z
  .object({
    query: z.string().max(MAX_QUERY_LENGTH),
    kind: transcriptKindSchema,
    limit: z.number().int().positive().max(MAX_PAGE_SIZE),
    offset: z.number().int().nonnegative()
  })
  .partial()

/** Declared from the domain types (not inferred) so read-only values can be passed in. */
export type TranscriptPatch = Partial<
  Pick<NewTranscript, 'title' | 'rawText' | 'polishedText' | 'notes' | 'segments'>
>
export type ListOptions = z.infer<typeof listOptionsSchema>
