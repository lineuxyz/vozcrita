import {
  useCallback,
  useEffect,
  useReducer,
  useRef,
  type ActionDispatch,
  type RefObject
} from 'react'
import type { SessionResult } from '@shared/session'
import type { AudioSource, TranscriptKind } from '@shared/types'
import { startRecording, type Recording } from '../audio/recording'
import { errorCode } from '../lib/errors'
import {
  IDLE_RECORDER,
  recorderReducer,
  type RecorderAction,
  type RecorderState
} from '../lib/recorder-state'

type Levels = Readonly<Record<AudioSource, number>>

const SILENCE: Levels = { mic: 0, system: 0 }

export interface FinishedRecording {
  readonly kind: TranscriptKind
  readonly result: SessionResult
  /** True when the recording ended by itself because the microphone went away. */
  readonly wasMicLost: boolean
}

export interface Recorder {
  readonly state: RecorderState
  start(kind: TranscriptKind): void
  /** Pauses a recording that is running, or sets a paused one going again. */
  togglePause(): void
  /** Stops and saves; the outcome arrives through `onFinished`. */
  stop(): void
  discard(): void
  dismissFailure(): void
  /** Loudness right now (RMS, 0..1), read by the voice line on every frame. */
  readLevel(): number
  /** How long the recording under way has run; the clock reads it on its own schedule. */
  readElapsedMs(): number
}

/** Throws a recording away when there is nobody left to tell about it. */
function abandon(recording: Recording): void {
  // It is being discarded either way, so a failure to cancel changes nothing for the person.
  recording.cancel().catch(() => undefined)
}

/** Feeds the session's events for the recording under way into the recorder's state. */
function useSessionEvents(
  recording: RefObject<Recording | null>,
  dispatch: ActionDispatch<[RecorderAction]>
): void {
  useEffect(
    () =>
      window.vozcrita.session.onEvent((event) => {
        if (event.sessionId !== recording.current?.sessionId) return
        if (event.type === 'segment') dispatch({ type: 'segment', segment: event.segment })
        else if (event.type === 'stage') dispatch({ type: 'stage', stage: event.stage })
        else dispatch({ type: 'chunk-failed' })
      }),
    [recording, dispatch]
  )
}

/**
 * One recording at a time: opens the audio, follows the session's events and
 * reports the saved transcript when it ends.
 */
export function useRecorder(onFinished: (finished: FinishedRecording) => void): Recorder {
  const [state, dispatch] = useReducer(recorderReducer, IDLE_RECORDER)
  const recording = useRef<Recording | null>(null)
  const isBusy = useRef(false)
  /** Mirrors the paused phase, for callbacks that run between renders. */
  const isPaused = useRef(false)
  const isMounted = useRef(false)
  /** Set when the microphone goes away before the recording has finished opening. */
  const wasMicLostEarly = useRef(false)
  const levels = useRef<Levels>(SILENCE)
  const finishedHandler = useRef(onFinished)

  useEffect(() => {
    finishedHandler.current = onFinished
  }, [onFinished])

  useSessionEvents(recording, dispatch)

  // A recording nobody is listening to any more (the interface was torn down by a
  // hot reload, say) would keep the microphone and the core's session open.
  useEffect(() => {
    isMounted.current = true
    return () => {
      isMounted.current = false
      const current = recording.current
      recording.current = null
      if (current) abandon(current)
    }
  }, [])

  const finish = useCallback(async (wasMicLost: boolean): Promise<void> => {
    const current = recording.current
    if (!current || isBusy.current) return
    isBusy.current = true
    dispatch({ type: 'finishing' })
    try {
      const result = await current.finish()
      dispatch({ type: 'done' })
      finishedHandler.current({ kind: current.kind, result, wasMicLost })
    } catch (error: unknown) {
      dispatch({ type: 'failed', code: errorCode(error) })
    } finally {
      recording.current = null
      levels.current = SILENCE
      isBusy.current = false
    }
  }, [])

  const start = useCallback(
    (kind: TranscriptKind): void => {
      if (recording.current || isBusy.current) return
      isBusy.current = true
      isPaused.current = false
      wasMicLostEarly.current = false
      dispatch({ type: 'starting', kind })
      startRecording(kind, {
        onLevel: (source, level) => {
          levels.current = { ...levels.current, [source]: level }
        },
        onChunkRejected: () => dispatch({ type: 'chunk-failed' }),
        onSourceLost: (source) => {
          dispatch({ type: 'source-lost', source })
          if (source !== 'mic') return
          // Until the recording has opened there is nothing to finish; it is done right after.
          if (recording.current) void finish(true)
          else wasMicLostEarly.current = true
        }
      })
        .then(
          (started) => {
            if (!isMounted.current) return abandon(started)
            recording.current = started
            dispatch({ type: 'started', hasSystemAudio: started.hasSystemAudio })
          },
          (error: unknown) => dispatch({ type: 'failed', code: errorCode(error) })
        )
        .finally(() => {
          isBusy.current = false
          if (wasMicLostEarly.current) void finish(true)
        })
    },
    [finish]
  )

  const discard = useCallback((): void => {
    const current = recording.current
    if (!current || isBusy.current) return
    recording.current = null
    levels.current = SILENCE
    dispatch({ type: 'done' })
    abandon(current)
  }, [])

  const togglePause = useCallback((): void => {
    const current = recording.current
    if (!current || isBusy.current) return
    if (isPaused.current) current.resume()
    else current.pause()
    isPaused.current = !isPaused.current
    dispatch({ type: isPaused.current ? 'paused' : 'resumed' })
  }, [])

  const stop = useCallback((): void => void finish(false), [finish])
  const dismissFailure = useCallback((): void => dispatch({ type: 'dismiss-failure' }), [])
  const readLevel = useCallback(
    (): number => Math.max(levels.current.mic, levels.current.system),
    []
  )
  const readElapsedMs = useCallback((): number => recording.current?.elapsedMs() ?? 0, [])

  return { state, start, togglePause, stop, discard, dismissFailure, readLevel, readElapsedMs }
}
