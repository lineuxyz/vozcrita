/** Domain model shared by the main process and the renderer. */

export type TranscriptKind = 'dictation' | 'meeting'

/** Stored as a transcript's language when it could not be told (ISO 639: undetermined). */
export const UNDETERMINED_LANGUAGE = 'und'

/** Where a piece of audio came from: the user's microphone or the computer's output. */
export type AudioSource = 'mic' | 'system'

export interface TranscriptSegment {
  readonly startMs: number
  readonly endMs: number
  readonly text: string
  readonly source: AudioSource
}

export interface MeetingTopic {
  readonly title: string
  readonly points: readonly string[]
}

export interface ActionItem {
  readonly task: string
  readonly owner: string | null
}

export interface MeetingNotes {
  readonly summary: string
  readonly topics: readonly MeetingTopic[]
  readonly decisions: readonly string[]
  readonly actionItems: readonly ActionItem[]
}

export interface Transcript {
  readonly id: string
  readonly kind: TranscriptKind
  readonly title: string
  /** Text exactly as the speech model produced it. */
  readonly rawText: string
  /** Text after the language model fixed punctuation and paragraphs; null if not polished. */
  readonly polishedText: string | null
  readonly notes: MeetingNotes | null
  readonly segments: readonly TranscriptSegment[]
  readonly language: string
  readonly durationMs: number
  readonly createdAt: number
}

export type NewTranscript = Omit<Transcript, 'id' | 'createdAt'>

export interface TranscriptSummary {
  readonly id: string
  readonly kind: TranscriptKind
  readonly title: string
  readonly preview: string
  readonly durationMs: number
  readonly createdAt: number
}

/** The text a person most likely wants to read or copy. */
export function bestText(transcript: Pick<Transcript, 'rawText' | 'polishedText'>): string {
  return transcript.polishedText ?? transcript.rawText
}
