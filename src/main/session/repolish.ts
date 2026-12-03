import type { TranscriptPatch } from '@shared/schemas'
import type { SessionResult } from '@shared/session'
import type { Settings } from '@shared/settings'
import type { Transcript } from '@shared/types'
import type { Polisher } from '../polish/polisher'
import type { TranscriptRepository } from '../storage/transcript-repository'
import { refineTranscript, type LogError, type Refinement } from './refine'

export interface RepolishDependencies {
  readonly transcripts: TranscriptRepository
  readonly getSettings: () => Settings
  /** Returns null when there is no API key. */
  readonly getPolisher: () => Polisher | null
  readonly logError: LogError
}

export type Repolish = (transcriptId: string) => Promise<SessionResult>

/** Null when the model produced nothing: what is already saved is worth more than an empty answer. */
function toPatch(transcript: Transcript, refinement: Refinement): TranscriptPatch | null {
  if (transcript.kind === 'meeting') {
    if (!refinement.notes) return null
    return { notes: refinement.notes, ...(refinement.title ? { title: refinement.title } : {}) }
  }
  return refinement.polishedText ? { polishedText: refinement.polishedText } : null
}

/**
 * Runs the language model again over a transcript that is already saved: for a
 * recording made without a key, or one whose polishing failed.
 */
export function createRepolisher(dependencies: RepolishDependencies): Repolish {
  const { transcripts, getSettings, getPolisher, logError } = dependencies

  return async function repolish(transcriptId: string): Promise<SessionResult> {
    const transcript = transcripts.findById(transcriptId)
    if (!transcript) throw new Error(`Transcript not found: ${transcriptId}`)

    const polisher = getPolisher()
    if (!polisher) return { transcript, polishError: 'missing-key', failedChunks: 0 }

    const refinement = await refineTranscript(
      polisher,
      {
        kind: transcript.kind,
        segments: transcript.segments,
        language: transcript.language,
        style: getSettings().polishStyle
      },
      logError
    )
    if (refinement.polishError) {
      return { transcript, polishError: refinement.polishError, failedChunks: 0 }
    }

    const patch = toPatch(transcript, refinement)
    if (!patch) return { transcript, polishError: null, failedChunks: 0 }

    const updated = transcripts.update(transcriptId, patch)
    return { transcript: updated ?? transcript, polishError: null, failedChunks: 0 }
  }
}
