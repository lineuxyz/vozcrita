import { z } from 'zod'
import { annotatePauses, formatDialogue, removePauseMarks } from '@shared/pauses'
import { meetingNotesSchema } from '@shared/schemas'
import type { PolishStyle } from '@shared/settings'
import type { MeetingNotes, TranscriptSegment } from '@shared/types'
import type { LanguageModel } from './language-model'
import { dictationSystemPrompt, MEETING_SYSTEM_PROMPT, wrapTranscript } from './prompts'

export interface DictationOptions {
  readonly language: string
  readonly style: PolishStyle
}

export interface MeetingOptions {
  readonly language: string
}

export interface MeetingSummary {
  readonly title: string
  readonly notes: MeetingNotes
}

export interface Polisher {
  /** Rewrites dictated speech as clean written text. Returns '' when nothing was said. */
  polishDictation(
    segments: readonly TranscriptSegment[],
    options: DictationOptions
  ): Promise<string>
  /** Produces a title and structured notes for a recorded meeting. */
  summarizeMeeting(
    segments: readonly TranscriptSegment[],
    options: MeetingOptions
  ): Promise<MeetingSummary>
}

const meetingSummarySchema = meetingNotesSchema.extend({ title: z.string().min(1) })

export function createPolisher(model: LanguageModel): Polisher {
  async function polishDictation(
    segments: readonly TranscriptSegment[],
    options: DictationOptions
  ): Promise<string> {
    const annotated = annotatePauses(segments)
    if (annotated.length === 0) return ''

    const text = await model.generateText({
      system: dictationSystemPrompt(options.style),
      user: wrapTranscript(options.language, annotated),
      // Dictation is interactive: the person is waiting to paste the result.
      effort: 'low'
    })

    return removePauseMarks(text)
  }

  async function summarizeMeeting(
    segments: readonly TranscriptSegment[],
    options: MeetingOptions
  ): Promise<MeetingSummary> {
    const dialogue = formatDialogue(segments)
    if (dialogue.length === 0) {
      throw new Error('Cannot summarize a meeting in which nothing was said')
    }

    const { title, ...notes } = await model.generateObject(
      {
        system: MEETING_SYSTEM_PROMPT,
        user: wrapTranscript(options.language, dialogue),
        effort: 'medium'
      },
      meetingSummarySchema
    )

    return { title, notes }
  }

  return { polishDictation, summarizeMeeting }
}
