import type { AudioChunk, SessionResult } from '@shared/session'
import type { AudioSource, TranscriptKind } from '@shared/types'
import { createSourcePump, type SourcePump } from '../lib/source-pump'
import { createStopwatch } from '../lib/stopwatch'
import { openMicrophone, openSystemAudio, startCapture, type CaptureStreams } from './capture'

export interface RecordingListeners {
  /** Loudness of the latest frame of a source (RMS, 0..1). */
  onLevel(source: AudioSource, level: number): void
  /** A stretch of speech could not be handed to the app core. */
  onChunkRejected(): void
  onSourceLost(source: AudioSource): void
}

export interface Recording {
  readonly sessionId: string
  readonly kind: TranscriptKind
  /** False when a meeting is being recorded from the microphone alone. */
  readonly hasSystemAudio: boolean
  /** Running time, not counting the time spent paused. */
  elapsedMs(): number
  /**
   * Stops hearing without ending the recording: what was being said is sent for
   * transcription and nothing reaches the app until `resume`. The microphone
   * stays open (reopening it could fail), but its sound is switched off.
   */
  pause(): void
  resume(): void
  /** Stops listening, sends the speech still in progress, and has the core save the result. */
  finish(): Promise<SessionResult>
  /** Stops listening and throws the recording away. */
  cancel(): Promise<void>
}

const SOURCES: readonly AudioSource[] = ['mic', 'system']

function tracksOf(streams: CaptureStreams): MediaStreamTrack[] {
  const all = streams.system ? [streams.mic, streams.system] : [streams.mic]
  return all.flatMap((stream) => stream.getTracks())
}

function stopStreams(streams: CaptureStreams): void {
  tracksOf(streams).forEach((track) => track.stop())
}

/** A switched-off track delivers silence, so nothing said during a pause is even captured. */
function setHearing(streams: CaptureStreams, isHearing: boolean): void {
  tracksOf(streams).forEach((track) => {
    track.enabled = isHearing
  })
}

/**
 * Opens the audio sources, starts a session in the app core and feeds it every
 * stretch of speech as soon as the voice detector closes it.
 */
export async function startRecording(
  kind: TranscriptKind,
  listeners: RecordingListeners
): Promise<Recording> {
  const mic = await openMicrophone(kind)
  const streams: CaptureStreams = {
    mic,
    system: kind === 'meeting' ? await openSystemAudio() : null
  }
  const api = window.vozcrita.session

  let sessionId: string | null = null
  try {
    sessionId = (await api.start(kind)).sessionId
    return await record(kind, sessionId, streams, listeners)
  } catch (error: unknown) {
    stopStreams(streams)
    if (sessionId) await api.cancel(sessionId).catch(() => undefined)
    throw error
  }
}

async function record(
  kind: TranscriptKind,
  sessionId: string,
  streams: CaptureStreams,
  listeners: RecordingListeners
): Promise<Recording> {
  const api = window.vozcrita.session
  const pumps: Readonly<Record<AudioSource, SourcePump>> = {
    mic: createSourcePump('mic'),
    system: createSourcePump('system')
  }
  const inFlight = new Set<Promise<void>>()

  function send(chunk: AudioChunk): void {
    const delivery = api
      .pushAudio(sessionId, chunk)
      .catch(() => listeners.onChunkRejected())
      .finally(() => inFlight.delete(delivery))
    inFlight.add(delivery)
  }

  let isPaused = false

  const capture = await startCapture(streams, {
    onFrame(source, frame) {
      if (isPaused) return
      const step = pumps[source].push(frame)
      listeners.onLevel(source, step.level)
      if (step.chunk) send(step.chunk)
    },
    onSourceLost: listeners.onSourceLost
  })
  const clock = createStopwatch()

  return {
    sessionId,
    kind,
    hasSystemAudio: streams.system !== null,
    elapsedMs: clock.elapsedMs,
    pause() {
      if (isPaused) return
      isPaused = true
      clock.pause()
      setHearing(streams, false)
      SOURCES.forEach((source) => {
        const interrupted = pumps[source].interrupt()
        if (interrupted) send(interrupted)
        listeners.onLevel(source, 0)
      })
    },
    resume() {
      if (!isPaused) return
      isPaused = false
      setHearing(streams, true)
      clock.resume()
    },
    async finish() {
      const durationMs = clock.elapsedMs()
      try {
        await capture.stop()
      } catch {
        // The speech is already in the pumps and the core; a capture that will not
        // close must not cost the person what they said, so the save goes ahead.
      }
      Object.values(pumps).forEach((pump) => {
        const last = pump.flush()
        if (last) send(last)
      })
      await Promise.all(inFlight)
      return api.finish(sessionId, durationMs)
    },
    async cancel() {
      try {
        await capture.stop()
      } finally {
        // Whatever happened to the capture, the core must not be left with an open session.
        await api.cancel(sessionId)
      }
    }
  }
}
