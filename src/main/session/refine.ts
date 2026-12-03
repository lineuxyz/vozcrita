import type { ModelErrorCode } from '@shared/session'
import type { PolishStyle } from '@shared/settings'
import { clampTitle } from '@shared/title'
import type { MeetingNotes, TranscriptKind, TranscriptSegment } from '@shared/types'
import { ModelError } from '../polish/language-model'
import type { Polisher } from '../polish/polisher'

/** What the language model added to a transcript, or why it could not. */
export interface Refinement {
  readonly title: string | null
  readonly polishedText: string | null
  readonly notes: MeetingNotes | null
  readonly polishError: ModelErrorCode | null
}

export const NOT_REFINED: Refinement = {
  title: null,
  polishedText: null,
  notes: null,
  polishError: null
}

export interface RefineInput {
  readonly kind: TranscriptKind
  readonly segments: readonly TranscriptSegment[]
  readonly language: string
  readonly style: PolishStyle
}

export type LogError = (message: string, error: unknown) => void

function toErrorCode(error: unknown): ModelErrorCode {
  return error instanceof ModelError ? error.code : 'unknown'
}

/**
 * Polishes a dictation or writes the notes of a meeting. A failing model never
 * loses the recording: the failure comes back as `polishError` and the caller
 * keeps the raw text.
 */
export async function refineTranscript(
  polisher: Polisher | null,
  input: RefineInput,
  logError: LogError
): Promise<Refinement> {
  if (!polisher) return NOT_REFINED

  try {
    if (input.kind === 'meeting') {
      const summary = await polisher.summarizeMeeting(input.segments, { language: input.language })
      return { ...NOT_REFINED, title: clampTitle(summary.title) || null, notes: summary.notes }
    }
    const polishedText = await polisher.polishDictation(input.segments, {
      language: input.language,
      style: input.style
    })
    return { ...NOT_REFINED, polishedText: polishedText || null }
  } catch (error: unknown) {
    logError('Polishing failed; keeping the raw transcript', error)
    return { ...NOT_REFINED, polishError: toErrorCode(error) }
  }
}
