import { afterEach, beforeEach, describe, expect, test, vi, type Mock } from 'vitest'
import type { SessionResult } from '@shared/session'
import { SAMPLE_RATE_HZ } from '@shared/session'
import { openMicrophone, startCapture, type CaptureListeners } from './capture'
import { startRecording, type Recording, type RecordingListeners } from './recording'

vi.mock('./capture', () => ({
  openMicrophone: vi.fn(() => Promise.resolve({ getTracks: () => [] })),
  openSystemAudio: vi.fn(() => Promise.resolve(null)),
  startCapture: vi.fn()
}))

const SESSION_ID = 'session-1'
const RESULT: SessionResult = { transcript: null, polishError: null, failedChunks: 0 }
const LISTENERS: RecordingListeners = {
  onLevel: () => undefined,
  onChunkRejected: () => undefined,
  onSourceLost: () => undefined
}

type FakeSession = Record<'start' | 'pushAudio' | 'finish' | 'cancel' | 'onEvent', Mock>

function fakeSession(): FakeSession {
  return {
    start: vi.fn(() => Promise.resolve({ sessionId: SESSION_ID, kind: 'dictation' })),
    pushAudio: vi.fn(() => Promise.resolve()),
    finish: vi.fn(() => Promise.resolve(RESULT)),
    cancel: vi.fn(() => Promise.resolve()),
    onEvent: vi.fn()
  }
}

async function recordWith(stop: () => Promise<void>): Promise<Recording> {
  vi.mocked(startCapture).mockResolvedValue({ stop })
  return startRecording('dictation', LISTENERS)
}

const FRAME_SAMPLES = 480
const FRAME_MS = (FRAME_SAMPLES / SAMPLE_RATE_HZ) * 1000

/** Feeds the recording a second of "speech" from the microphone, as the audio capture would. */
function speakForOneSecond(): void {
  const { onFrame } = vi.mocked(startCapture).mock.calls[0][1] as CaptureListeners
  Array.from({ length: Math.ceil(1000 / FRAME_MS) }, (_, index) => {
    const loudness = index % 7 < 5 ? 0.3 : 0.05
    return Float32Array.from({ length: FRAME_SAMPLES }, (_sample, i) => Math.sin(i / 3) * loudness)
  }).forEach((frame) => onFrame('mic', frame))
}

describe('a recording', () => {
  let session: FakeSession

  beforeEach(() => {
    session = fakeSession()
    vi.stubGlobal('window', { vozcrita: { session } })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  test('stops listening and has the core save the result when finished', async () => {
    const stop = vi.fn(() => Promise.resolve())
    const recording = await recordWith(stop)

    const result = await recording.finish()

    expect(stop).toHaveBeenCalledOnce()
    expect(session.finish).toHaveBeenCalledWith(SESSION_ID, expect.any(Number))
    expect(result).toBe(RESULT)
  })

  test('still saves what was said when the audio capture fails to close', async () => {
    const recording = await recordWith(() => Promise.reject(new Error('context already closed')))

    const result = await recording.finish()

    expect(session.finish).toHaveBeenCalledWith(SESSION_ID, expect.any(Number))
    expect(result).toBe(RESULT)
  })

  test('still closes the session when a cancelled capture fails to close', async () => {
    const recording = await recordWith(() => Promise.reject(new Error('context already closed')))

    await expect(recording.cancel()).rejects.toThrow('context already closed')

    expect(session.cancel).toHaveBeenCalledWith(SESSION_ID)
    expect(session.finish).not.toHaveBeenCalled()
  })

  test('a pause sends what was being said and then hears nothing until resumed', async () => {
    const recording = await recordWith(() => Promise.resolve())

    speakForOneSecond()
    recording.pause()
    const sentAtPause = session.pushAudio.mock.calls.length
    speakForOneSecond()
    await recording.finish()

    expect(sentAtPause).toBe(1)
    expect(session.pushAudio).toHaveBeenCalledTimes(1)
  })

  test('hears again after being resumed', async () => {
    const recording = await recordWith(() => Promise.resolve())

    recording.pause()
    recording.resume()
    speakForOneSecond()
    await recording.finish()

    expect(session.pushAudio).toHaveBeenCalledTimes(1)
  })

  test('silences the microphone itself while paused', async () => {
    const track = { enabled: true, stop: vi.fn() }
    vi.mocked(openMicrophone).mockResolvedValueOnce({
      getTracks: () => [track]
    } as unknown as MediaStream)
    const recording = await recordWith(() => Promise.resolve())

    recording.pause()
    const isEnabledWhilePaused = track.enabled
    recording.resume()

    expect(isEnabledWhilePaused).toBe(false)
    expect(track.enabled).toBe(true)
  })

  test('reports silence on the level meter as soon as it is paused', async () => {
    const levels: number[] = []
    vi.mocked(startCapture).mockResolvedValue({ stop: () => Promise.resolve() })
    const recording = await startRecording('dictation', {
      ...LISTENERS,
      onLevel: (_source, level) => levels.push(level)
    })

    speakForOneSecond()
    recording.pause()

    expect(levels.at(-1)).toBe(0)
  })
})
