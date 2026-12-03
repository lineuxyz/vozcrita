import { useEffect, useState, type RefObject } from 'react'
import { Mic, Pause, Play, Square, Trash2 } from 'lucide-react'
import { formatTimestamp } from '@shared/pauses'
import type { Recorder } from '../hooks/useRecorder'
import type { RecorderPhase } from '../lib/recorder-state'
import { strings } from '../strings'
import { Button } from './Button'
import { VoiceLine } from './VoiceLine'

const CLOCK_INTERVAL_MS = 250

type ClockProps = {
  readElapsedMs: () => number
  /** While false the clock stands still on the last time it showed. */
  isRunning: boolean
}

/**
 * The recording's running time. It keeps its own tick, so the four updates a
 * second repaint these few characters and nothing else on the page.
 */
function Clock({ readElapsedMs, isRunning }: ClockProps) {
  const [elapsedMs, setElapsedMs] = useState(0)

  useEffect(() => {
    if (!isRunning) return
    const timer = setInterval(() => setElapsedMs(readElapsedMs()), CLOCK_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [isRunning, readElapsedMs])

  return (
    <time className={`font-mono text-ui tabular-nums ${isRunning ? 'text-ink' : 'text-muted'}`}>
      {formatTimestamp(elapsedMs)}
    </time>
  )
}

const LAMP_AT_REST = 'bg-line'
/** Red and breathing while the microphone is heard, a hollow ring while paused. */
const LAMPS: Partial<Readonly<Record<RecorderPhase, string>>> = {
  recording: 'animate-lamp bg-live',
  paused: 'border-2 border-muted'
}

type Props = {
  recorder: Recorder
  canStart: boolean
  onStartDictation: () => void
  /** The dock's buttons come and go with the recording; the view moves the focus between them. */
  startButton: RefObject<HTMLButtonElement | null>
  stopButton: RefObject<HTMLButtonElement | null>
}

/** The recorder itself: lamp, clock, voice line and the buttons that matter right now. */
export function RecorderDock({
  recorder,
  canStart,
  onStartDictation,
  startButton,
  stopButton
}: Props) {
  const { state } = recorder
  const isRecording = state.phase === 'recording'
  const isPaused = state.phase === 'paused'
  const isIdle = state.phase === 'idle'

  return (
    <footer className="@container shrink-0 border-t border-line px-(--gutter) py-3">
      <div className="flex items-center gap-4 @2xl:gap-5">
        <div className="flex shrink-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className={`size-2.5 rounded-full ${LAMPS[state.phase] ?? LAMP_AT_REST}`}
          />
          {/* A new clock for each recording, so each one starts from zero. */}
          <Clock
            key={isIdle ? 'at-rest' : 'in-session'}
            readElapsedMs={recorder.readElapsedMs}
            isRunning={isRecording}
          />
        </div>

        <VoiceLine readLevel={recorder.readLevel} isActive={isRecording} />

        {isRecording || isPaused ? (
          <div className="flex shrink-0 items-center gap-1.5">
            {/* In a narrow window the bin alone, so that "stop" always fits. */}
            <Button
              variant="quiet"
              aria-label={strings.recorder.discard}
              className="px-2.5 @2xl:px-3.5"
              icon={<Trash2 aria-hidden="true" className="size-4 @2xl:hidden" />}
              onClick={recorder.discard}
            >
              <span className="hidden @2xl:inline">{strings.recorder.discard}</span>
            </Button>
            {/* Wide enough for either label, so the buttons beside it stay put. */}
            <Button
              className="min-w-28"
              icon={
                isPaused ? (
                  <Play aria-hidden="true" className="size-3.5" fill="currentColor" />
                ) : (
                  <Pause aria-hidden="true" className="size-3.5" fill="currentColor" />
                )
              }
              onClick={recorder.togglePause}
            >
              {isPaused ? strings.recorder.resume : strings.recorder.pause}
            </Button>
            {/* Red only while the microphone is being heard: a paused recording is not. */}
            <Button
              ref={stopButton}
              variant={isPaused ? 'primary' : 'live'}
              icon={<Square aria-hidden="true" className="size-3" fill="currentColor" />}
              onClick={recorder.stop}
            >
              {state.kind === 'meeting' ? strings.recorder.stopMeeting : strings.recorder.stop}
            </Button>
          </div>
        ) : (
          <Button
            ref={startButton}
            variant="primary"
            icon={<Mic aria-hidden="true" className="size-4" />}
            disabled={!canStart || !isIdle}
            onClick={onStartDictation}
          >
            {strings.recorder.start}
          </Button>
        )}
      </div>
    </footer>
  )
}
