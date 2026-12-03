import type { AudioSource, TranscriptSegment } from './types'

/**
 * Silence between two speech segments, in milliseconds, that we report to the
 * language model. A short pause usually reads as a comma or sentence end; a
 * long one as a new thought or paragraph. The model decides; these only inform it.
 */
export const PAUSE_THRESHOLDS = {
  shortMs: 600,
  longMs: 1500
} as const

const SHORT_PAUSE_MARK = '[pausa curta]'
const LONG_PAUSE_MARK = '[pausa longa]'

const SPEAKER_LABELS: Record<AudioSource, string> = {
  mic: 'Você',
  system: 'Participantes'
}

/** Either marker, with the spaces around it. Kept in step with the two constants above. */
const PAUSE_MARK_PATTERN = /[ \t]*\[pausa (?:curta|longa)\][ \t]*/g
const SPACES_AROUND_LINE_BREAK = / *\n */g

const MS_PER_SECOND = 1000
const SECONDS_PER_MINUTE = 60
const SECONDS_PER_HOUR = 3600

function spokenSegments(segments: readonly TranscriptSegment[]): TranscriptSegment[] {
  return segments
    .map((segment) => ({ ...segment, text: segment.text.trim() }))
    .filter((segment) => segment.text.length > 0)
    .toSorted((a, b) => a.startMs - b.startMs)
}

function pauseMark(gapMs: number): string | null {
  if (gapMs >= PAUSE_THRESHOLDS.longMs) return LONG_PAUSE_MARK
  if (gapMs >= PAUSE_THRESHOLDS.shortMs) return SHORT_PAUSE_MARK
  return null
}

/**
 * Joins segment texts into one line, inserting a marker wherever the speaker
 * paused. The result is input for the polishing model, never shown to the user.
 */
export function annotatePauses(segments: readonly TranscriptSegment[]): string {
  const spoken = spokenSegments(segments)

  return spoken
    .flatMap((segment, index) => {
      if (index === 0) return [segment.text]
      const mark = pauseMark(segment.startMs - spoken[index - 1].endMs)
      return mark ? [mark, segment.text] : [segment.text]
    })
    .join(' ')
}

/**
 * Takes pause markers out of a text. The language model is told never to write
 * them, and this makes sure a slip never reaches what the person pastes.
 */
export function removePauseMarks(text: string): string {
  return text.replace(PAUSE_MARK_PATTERN, ' ').replace(SPACES_AROUND_LINE_BREAK, '\n').trim()
}

/**
 * The plain text of a dictation: what was said, with a new paragraph wherever
 * the speaker stopped for a long pause. This is what the person gets when no
 * language model formats the text.
 */
export function paragraphsFromPauses(segments: readonly TranscriptSegment[]): string {
  const spoken = spokenSegments(segments)

  return spoken
    .map((segment, index) => {
      if (index === 0) return segment.text
      const gapMs = segment.startMs - spoken[index - 1].endMs
      return `${gapMs >= PAUSE_THRESHOLDS.longMs ? '\n\n' : ' '}${segment.text}`
    })
    .join('')
}

function padTwo(value: number): string {
  return String(value).padStart(2, '0')
}

export function formatTimestamp(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / MS_PER_SECOND))
  const hours = Math.floor(totalSeconds / SECONDS_PER_HOUR)
  const minutes = Math.floor((totalSeconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE)
  const seconds = totalSeconds % SECONDS_PER_MINUTE

  return hours > 0
    ? `${hours}:${padTwo(minutes)}:${padTwo(seconds)}`
    : `${padTwo(minutes)}:${padTwo(seconds)}`
}

/** Everything one side said before the other side spoke. */
export interface Turn {
  readonly startMs: number
  readonly source: AudioSource
  readonly text: string
}

/** Merges consecutive segments from the same source into speaker turns. */
export function toTurns(segments: readonly TranscriptSegment[]): Turn[] {
  return spokenSegments(segments).reduce<Turn[]>((turns, segment) => {
    const previous = turns.at(-1)
    if (previous && previous.source === segment.source) {
      return [...turns.slice(0, -1), { ...previous, text: `${previous.text} ${segment.text}` }]
    }
    return [...turns, { startMs: segment.startMs, source: segment.source, text: segment.text }]
  }, [])
}

/**
 * Renders a meeting as one line per speaker turn: `[mm:ss] Speaker: text`.
 * Consecutive segments from the same source become a single turn.
 */
export function formatDialogue(segments: readonly TranscriptSegment[]): string {
  return toTurns(segments)
    .map(
      (turn) => `[${formatTimestamp(turn.startMs)}] ${SPEAKER_LABELS[turn.source]}: ${turn.text}`
    )
    .join('\n')
}
