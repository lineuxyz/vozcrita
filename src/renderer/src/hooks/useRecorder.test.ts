// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { SessionResult } from '@shared/session'
import { startRecording, type Recording, type RecordingListeners } from '../audio/recording'
import { useRecorder } from './useRecorder'

vi.mock('../audio/recording', () => ({ startRecording: vi.fn() }))

const RESULT: SessionResult = { transcript: null, polishError: null, failedChunks: 0 }
const ELAPSED_MS = 4200

function fakeRecording(): Recording {
  return {
    sessionId: 'session-1',
    kind: 'dictation',
    hasSystemAudio: false,
    elapsedMs: () => ELAPSED_MS,
    pause: vi.fn(),
    resume: vi.fn(),
    finish: vi.fn(() => Promise.resolve(RESULT)),
    cancel: vi.fn(() => Promise.resolve())
  }
}

type PendingStart = {
  listeners: () => RecordingListeners
  open: (recording: Recording) => Promise<void>
}

/** Leaves the microphone "opening" until the test decides it has opened. */
function holdStart(): PendingStart {
  let listeners: RecordingListeners | null = null
  let resolve: (recording: Recording) => void = () => undefined
  vi.mocked(startRecording).mockImplementation((_kind, given) => {
    listeners = given
    return new Promise<Recording>((done) => {
      resolve = done
    })
  })
  return {
    listeners: () => {
      if (!listeners) throw new Error('The recording was never started')
      return listeners
    },
    open: (recording) => act(async () => resolve(recording))
  }
}

describe('useRecorder', () => {
  beforeEach(() => {
    vi.stubGlobal('vozcrita', { session: { onEvent: () => () => undefined } })
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  test('saves what was said when the microphone is lost during a recording', async () => {
    const pending = holdStart()
    const onFinished = vi.fn()
    const { result } = renderHook(() => useRecorder(onFinished))
    act(() => result.current.start('dictation'))
    await pending.open(fakeRecording())

    act(() => pending.listeners().onSourceLost('mic'))

    await waitFor(() =>
      expect(onFinished).toHaveBeenCalledWith({
        kind: 'dictation',
        result: RESULT,
        wasMicLost: true
      })
    )
  })

  test('ends as "microphone lost" when it goes away while still being opened', async () => {
    const pending = holdStart()
    const onFinished = vi.fn()
    const recording = fakeRecording()
    const { result } = renderHook(() => useRecorder(onFinished))
    act(() => result.current.start('dictation'))

    act(() => pending.listeners().onSourceLost('mic'))
    await pending.open(recording)

    await waitFor(() =>
      expect(onFinished).toHaveBeenCalledWith({
        kind: 'dictation',
        result: RESULT,
        wasMicLost: true
      })
    )
    expect(recording.finish).toHaveBeenCalledOnce()
    expect(result.current.state.phase).toBe('idle')
  })

  test('keeps recording when only the computer audio is lost while opening', async () => {
    const pending = holdStart()
    const recording = fakeRecording()
    const { result } = renderHook(() => useRecorder(vi.fn()))
    act(() => result.current.start('meeting'))

    act(() => pending.listeners().onSourceLost('system'))
    await pending.open(recording)

    expect(result.current.state.phase).toBe('recording')
    expect(recording.finish).not.toHaveBeenCalled()
  })

  test('reads the running time from the recording itself, without keeping it in state', async () => {
    const pending = holdStart()
    const { result } = renderHook(() => useRecorder(vi.fn()))
    expect(result.current.readElapsedMs()).toBe(0)

    act(() => result.current.start('dictation'))
    await pending.open(fakeRecording())

    expect(result.current.readElapsedMs()).toBe(ELAPSED_MS)
  })

  test('cancels a recording that is under way when it is unmounted', async () => {
    const pending = holdStart()
    const recording = fakeRecording()
    const { result, unmount } = renderHook(() => useRecorder(vi.fn()))
    act(() => result.current.start('dictation'))
    await pending.open(recording)

    unmount()

    expect(recording.cancel).toHaveBeenCalledOnce()
    expect(recording.finish).not.toHaveBeenCalled()
  })

  test('cancels a recording whose microphone opens after it was unmounted', async () => {
    const pending = holdStart()
    const recording = fakeRecording()
    const { result, unmount } = renderHook(() => useRecorder(vi.fn()))
    act(() => result.current.start('dictation'))

    unmount()
    await pending.open(recording)

    expect(recording.cancel).toHaveBeenCalledOnce()
  })

  test('pauses and resumes the recording under way', async () => {
    const pending = holdStart()
    const recording = fakeRecording()
    const { result } = renderHook(() => useRecorder(() => undefined))
    act(() => result.current.start('dictation'))
    await pending.open(recording)

    act(() => result.current.togglePause())
    const phaseWhilePaused = result.current.state.phase
    act(() => result.current.togglePause())

    expect(phaseWhilePaused).toBe('paused')
    expect(recording.pause).toHaveBeenCalledOnce()
    expect(recording.resume).toHaveBeenCalledOnce()
    expect(result.current.state.phase).toBe('recording')
  })

  test('does nothing when asked to pause with no recording under way', () => {
    const { result } = renderHook(() => useRecorder(() => undefined))

    act(() => result.current.togglePause())

    expect(result.current.state.phase).toBe('idle')
  })

  test('saves a recording that is finished while paused', async () => {
    const pending = holdStart()
    const recording = fakeRecording()
    const onFinished = vi.fn()
    const { result } = renderHook(() => useRecorder(onFinished))
    act(() => result.current.start('dictation'))
    await pending.open(recording)

    act(() => result.current.togglePause())
    act(() => result.current.stop())

    await waitFor(() => expect(onFinished).toHaveBeenCalledOnce())
    expect(recording.finish).toHaveBeenCalledOnce()
  })
})
