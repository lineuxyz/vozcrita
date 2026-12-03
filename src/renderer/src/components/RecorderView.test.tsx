// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import type { SpeechModelStatus } from '@shared/api'
import type { Recorder } from '../hooks/useRecorder'
import { IDLE_RECORDER, type RecorderPhase } from '../lib/recorder-state'
import { strings } from '../strings'
import { RecorderView } from './RecorderView'

// The voice line draws on a canvas, which jsdom does not have.
vi.mock('./VoiceLine', () => ({ VoiceLine: () => null }))

const READY_MODEL: SpeechModelStatus = {
  id: 'base',
  label: 'Base',
  sizeBytes: 82_000_000,
  state: 'ready',
  progress: 1
}

const togglePause = vi.fn()

function recorderIn(phase: RecorderPhase, failure: string | null): Recorder {
  return {
    state: { ...IDLE_RECORDER, phase, failure, kind: phase === 'idle' ? null : 'dictation' },
    start: () => undefined,
    togglePause,
    stop: () => undefined,
    discard: () => undefined,
    dismissFailure: () => undefined,
    readLevel: () => 0,
    readElapsedMs: () => 0
  }
}

type ViewOptions = {
  phase: RecorderPhase
  model?: SpeechModelStatus
  isFocusedOnArrival?: boolean
  failure?: string | null
}

function view({
  phase,
  model = READY_MODEL,
  isFocusedOnArrival = false,
  failure = null
}: ViewOptions) {
  return (
    <>
      <button type="button">Fora da gravação</button>
      <RecorderView
        recorder={recorderIn(phase, failure)}
        model={model}
        shortcutKeys={['Ctrl', 'Alt', 'D']}
        hasKeyHint={false}
        notice={null}
        isFocusedOnArrival={isFocusedOnArrival}
        onDownloadModel={() => undefined}
        onStartDictation={() => undefined}
        onOpenSettings={() => undefined}
      />
    </>
  )
}

const heading = (): HTMLElement => screen.getByRole('heading', { level: 1 })
const button = (name: string): HTMLElement => screen.getByRole('button', { name })

describe('RecorderView', () => {
  beforeAll(() => {
    // jsdom does no layout, so it has no scrolling for the view to ask for.
    Element.prototype.scrollIntoView = () => undefined
  })

  afterEach(() => {
    cleanup()
    togglePause.mockClear()
    document.title = ''
  })

  test('has one first-level heading and names the window after the app alone', () => {
    render(view({ phase: 'idle' }))

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(heading().textContent).toBe(strings.sidebar.newDictation)
    expect(document.title).toBe('Vozcrita')
  })

  test('puts the model setup under the page heading, one level down', () => {
    render(view({ phase: 'idle', model: { ...READY_MODEL, state: 'missing', progress: 0 } }))

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('heading', { level: 2, name: strings.model.title })).toBeDefined()
    expect(button(strings.recorder.start)).toHaveProperty('disabled', true)
  })

  test('leaves the focus alone when the app opens on it', () => {
    render(view({ phase: 'idle' }))

    expect(document.activeElement).toBe(document.body)
  })

  test('takes the focus to its heading when the person navigates to it', () => {
    render(view({ phase: 'idle', isFocusedOnArrival: true }))

    expect(document.activeElement).toBe(heading())
  })

  test('moves the focus to "stop" when the recording starts', async () => {
    const { rerender } = render(view({ phase: 'idle' }))
    await userEvent.click(button(strings.recorder.start))

    rerender(view({ phase: 'starting' }))
    rerender(view({ phase: 'recording' }))

    expect(document.activeElement).toBe(button(strings.recorder.stop))
  })

  test('moves the focus to the heading while the recording is saved, as "stop" is gone', async () => {
    const { rerender } = render(view({ phase: 'recording' }))
    await userEvent.click(button(strings.recorder.stop))

    rerender(view({ phase: 'finishing' }))

    expect(document.activeElement).toBe(heading())
  })

  test('moves the focus back to "start" when the recording is discarded', async () => {
    const { rerender } = render(view({ phase: 'recording' }))
    await userEvent.click(button(strings.recorder.discard))

    rerender(view({ phase: 'idle' }))

    expect(document.activeElement).toBe(button(strings.recorder.start))
  })

  test('moves the focus to "start" when a failure notice is dismissed', async () => {
    const { rerender } = render(view({ phase: 'idle', failure: 'mic-failed' }))
    await userEvent.click(button(strings.recorder.dismiss))

    rerender(view({ phase: 'idle' }))

    expect(screen.queryByRole('alert')).toBeNull()
    expect(document.activeElement).toBe(button(strings.recorder.start))
  })

  test('offers to pause while it records', async () => {
    render(view({ phase: 'recording' }))

    await userEvent.click(button(strings.recorder.pause))

    expect(togglePause).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: strings.recorder.resume })).toBeNull()
  })

  test('says it is paused and offers to resume, with "stop" still at hand', () => {
    render(view({ phase: 'paused' }))

    expect(screen.getByRole('status').textContent).toBe(strings.recorder.pausedDictation)
    expect(button(strings.recorder.resume)).toBeDefined()
    expect(button(strings.recorder.stop)).toBeDefined()
    expect(screen.queryByRole('button', { name: strings.recorder.pause })).toBeNull()
  })

  test('keeps the focus on the pause control through a pause and a resume', async () => {
    const { rerender } = render(view({ phase: 'recording' }))
    await userEvent.click(button(strings.recorder.pause))

    rerender(view({ phase: 'paused' }))
    const isOnResume = document.activeElement === button(strings.recorder.resume)
    rerender(view({ phase: 'recording' }))

    expect(isOnResume).toBe(true)
    expect(document.activeElement).toBe(button(strings.recorder.pause))
  })

  test('leaves the focus where the person put it when a recording ends by itself', async () => {
    const { rerender } = render(view({ phase: 'recording' }))
    await userEvent.click(button('Fora da gravação'))

    rerender(view({ phase: 'finishing' }))
    rerender(view({ phase: 'idle' }))

    expect(document.activeElement).toBe(button('Fora da gravação'))
  })
})
