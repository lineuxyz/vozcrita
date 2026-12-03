import { SAMPLE_RATE_HZ } from '@shared/session'
import type { AudioSource, TranscriptKind } from '@shared/types'
import workletUrl from './frame-worklet.js?url&no-inline'

const FRAME_PROCESSOR = 'vozcrita-frames'

export type CaptureFailure = 'mic-denied' | 'mic-missing' | 'mic-failed'

/** The microphone could not be opened; `code` says why, in terms the interface can explain. */
export class CaptureError extends Error {
  readonly code: CaptureFailure

  constructor(code: CaptureFailure, options?: ErrorOptions) {
    super(`Could not open the microphone (${code})`, options)
    this.name = 'CaptureError'
    this.code = code
  }
}

function microphoneFailure(error: unknown): CaptureFailure {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'mic-denied'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'mic-missing'
  return 'mic-failed'
}

function stopStream(stream: MediaStream): void {
  stream.getTracks().forEach((track) => track.stop())
}

/**
 * Opens the microphone. In a meeting, echo cancellation keeps the other
 * people's voices (coming out of the speakers) from being heard twice.
 */
export async function openMicrophone(kind: TranscriptKind): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: false,
      audio: {
        channelCount: 1,
        echoCancellation: kind === 'meeting',
        noiseSuppression: true,
        autoGainControl: true
      }
    })
  } catch (error: unknown) {
    throw new CaptureError(microphoneFailure(error), { cause: error })
  }
}

/**
 * Opens the sound the computer is playing: the other side of a call. The
 * browser API for it is screen sharing, so the picture is dropped at once.
 * Returns null when the system does not allow it; the caller then records the
 * microphone alone and says so.
 */
export async function openSystemAudio(): Promise<MediaStream | null> {
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
    stream.getVideoTracks().forEach((track) => {
      track.stop()
      stream.removeTrack(track)
    })
    const [audio] = stream.getAudioTracks()
    if (audio?.readyState === 'live') return stream

    stopStream(stream)
    return null
  } catch {
    // Refused permission and unsupported systems both end up here; either way
    // there is no system audio, which the interface reports to the person.
    return null
  }
}

export interface CaptureStreams {
  readonly mic: MediaStream
  readonly system: MediaStream | null
}

export interface CaptureListeners {
  /** Called about 33 times a second per source with 30 ms of mono audio at 16 kHz. */
  onFrame(source: AudioSource, frame: Float32Array): void
  /** Called when a source stops by itself (device unplugged, permission revoked). */
  onSourceLost(source: AudioSource): void
}

export interface Capture {
  stop(): Promise<void>
}

/** Builds the audio graph that cuts each stream into frames, and sets it running. */
async function runGraph(
  context: AudioContext,
  streams: CaptureStreams,
  listeners: CaptureListeners
): Promise<void> {
  await context.audioWorklet.addModule(workletUrl)

  // The graph only runs while it leads to an output, so it ends in a muted one.
  const mute = new GainNode(context, { gain: 0 })
  mute.connect(context.destination)

  function attach(source: AudioSource, stream: MediaStream): void {
    const framer = new AudioWorkletNode(context, FRAME_PROCESSOR, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: 1,
      channelCountMode: 'explicit'
    })
    framer.port.onmessage = (event: MessageEvent<Float32Array>) => {
      listeners.onFrame(source, event.data)
    }
    context.createMediaStreamSource(stream).connect(framer).connect(mute)
    stream.getAudioTracks().forEach((track) => {
      track.addEventListener('ended', () => listeners.onSourceLost(source), { once: true })
    })
  }

  attach('mic', streams.mic)
  if (streams.system) attach('system', streams.system)
  await context.resume()
}

/** Turns live streams into fixed-size frames at the rate the speech model expects. */
export async function startCapture(
  streams: CaptureStreams,
  listeners: CaptureListeners
): Promise<Capture> {
  // The context resamples whatever the devices deliver to 16 kHz.
  const context = new AudioContext({ sampleRate: SAMPLE_RATE_HZ })
  try {
    await runGraph(context, streams, listeners)
  } catch (error: unknown) {
    // A context left open keeps an audio thread alive, and the browser only allows a
    // few. The failure worth reporting is the one above, not one from closing.
    context.close().catch(() => undefined)
    throw error
  }

  return {
    async stop() {
      stopStream(streams.mic)
      if (streams.system) stopStream(streams.system)
      await context.close()
    }
  }
}
