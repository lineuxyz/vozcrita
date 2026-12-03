import { formatTimestamp, toTurns } from '@shared/pauses'
import type { AudioSource, TranscriptSegment } from '@shared/types'
import { strings } from '../strings'

type Props = {
  segments: readonly TranscriptSegment[]
}

const SPEAKERS: Readonly<Record<AudioSource, string>> = {
  mic: strings.recorder.you,
  system: strings.recorder.others
}

/** A meeting as it was said: one block per speaker turn, with the time it began. */
export function Dialogue({ segments }: Props) {
  return (
    <ol className="flex flex-col gap-5">
      {toTurns(segments).map((turn) => (
        <li key={`${turn.source}-${turn.startMs}`}>
          <p className="flex items-baseline gap-2 text-meta text-muted">
            <span className="font-medium text-ink">{SPEAKERS[turn.source]}</span>
            <time className="tabular-nums">{formatTimestamp(turn.startMs)}</time>
          </p>
          <p className="spoken mt-0.5 text-ink">{turn.text}</p>
        </li>
      ))}
    </ol>
  )
}
