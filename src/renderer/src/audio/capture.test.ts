import { afterEach, describe, expect, test, vi, type Mock } from 'vitest'
import { startCapture, type CaptureListeners, type CaptureStreams } from './capture'

vi.mock('./frame-worklet.js?url&no-inline', () => ({ default: 'frame-worklet.js' }))

const LISTENERS: CaptureListeners = { onFrame: () => undefined, onSourceLost: () => undefined }

function fakeStream(): MediaStream {
  return { getTracks: () => [], getAudioTracks: () => [] } as unknown as MediaStream
}

const STREAMS: CaptureStreams = { mic: fakeStream(), system: null }

type ContextParts = {
  addModule: () => Promise<void>
  resume: () => Promise<void>
}

/** Installs the few Web Audio pieces the capture touches and returns the context's `close`. */
function stubWebAudio({ addModule, resume }: ContextParts): Mock<() => Promise<void>> {
  const close = vi.fn(() => Promise.resolve())
  const node = { connect: (): unknown => node, port: {} }
  class FakeAudioContext {
    readonly destination = {}
    readonly audioWorklet = { addModule }
    readonly close = close
    readonly resume = resume
    readonly createMediaStreamSource = (): unknown => node
  }
  vi.stubGlobal('AudioContext', FakeAudioContext)
  vi.stubGlobal('GainNode', function GainNode() {
    return node
  })
  vi.stubGlobal('AudioWorkletNode', function AudioWorkletNode() {
    return node
  })
  return close
}

describe('starting the audio capture', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test('keeps the audio context open while the capture runs and closes it on stop', async () => {
    const close = stubWebAudio({
      addModule: () => Promise.resolve(),
      resume: () => Promise.resolve()
    })

    const capture = await startCapture(STREAMS, LISTENERS)
    expect(close).not.toHaveBeenCalled()
    await capture.stop()

    expect(close).toHaveBeenCalledOnce()
  })

  test('closes the audio context when the frame worklet fails to load', async () => {
    const close = stubWebAudio({
      addModule: () => Promise.reject(new Error('worklet missing')),
      resume: () => Promise.resolve()
    })

    await expect(startCapture(STREAMS, LISTENERS)).rejects.toThrow('worklet missing')

    expect(close).toHaveBeenCalledOnce()
  })

  test('closes the audio context when it cannot be resumed', async () => {
    const close = stubWebAudio({
      addModule: () => Promise.resolve(),
      resume: () => Promise.reject(new Error('not allowed to start'))
    })

    await expect(startCapture(STREAMS, LISTENERS)).rejects.toThrow('not allowed to start')

    expect(close).toHaveBeenCalledOnce()
  })
})
