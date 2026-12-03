import { describe, expect, test } from 'vitest'
import type { TranscriptSegment } from '@shared/types'
import {
  IDLE_RECORDER,
  recorderReducer,
  type RecorderAction,
  type RecorderState
} from './recorder-state'

const SEGMENT: TranscriptSegment = { startMs: 0, endMs: 900, text: 'oi', source: 'mic' }

function after(...actions: RecorderAction[]): RecorderState {
  return actions.reduce(recorderReducer, IDLE_RECORDER)
}

describe('recorder state', () => {
  test('goes from idle to recording, keeping track of system audio', () => {
    const state = after(
      { type: 'starting', kind: 'meeting' },
      { type: 'started', hasSystemAudio: false }
    )

    expect(state).toMatchObject({ phase: 'recording', kind: 'meeting', systemAudio: 'unavailable' })
  })

  test('a dictation never expects system audio', () => {
    const state = after(
      { type: 'starting', kind: 'dictation' },
      { type: 'started', hasSystemAudio: false }
    )

    expect(state.systemAudio).toBe('off')
  })

  test('collects what was recognized and counts what could not be', () => {
    const state = after(
      { type: 'starting', kind: 'dictation' },
      { type: 'started', hasSystemAudio: false },
      { type: 'segment', segment: SEGMENT },
      { type: 'chunk-failed' }
    )

    expect(state.segments).toEqual([SEGMENT])
    expect(state.failedChunks).toBe(1)
  })

  test('follows the stages of a recording that is being finished', () => {
    const state = after(
      { type: 'starting', kind: 'dictation' },
      { type: 'started', hasSystemAudio: false },
      { type: 'finishing' },
      { type: 'stage', stage: 'polishing' }
    )

    expect(state).toMatchObject({ phase: 'finishing', stage: 'polishing' })
  })

  test('does not carry the running clock, which the clock on screen reads by itself', () => {
    const state = after(
      { type: 'starting', kind: 'dictation' },
      { type: 'started', hasSystemAudio: false }
    )

    expect(state).not.toHaveProperty('elapsedMs')
  })

  test('notes when the computer audio drops out mid-meeting', () => {
    const state = after(
      { type: 'starting', kind: 'meeting' },
      { type: 'started', hasSystemAudio: true },
      { type: 'source-lost', source: 'system' }
    )

    expect(state.systemAudio).toBe('unavailable')
  })

  test('returns to idle when done, and to idle with a reason when it fails', () => {
    const recording = after(
      { type: 'starting', kind: 'dictation' },
      { type: 'started', hasSystemAudio: false }
    )

    expect(recorderReducer(recording, { type: 'done' })).toEqual(IDLE_RECORDER)
    expect(recorderReducer(recording, { type: 'failed', code: 'mic-denied' })).toEqual({
      ...IDLE_RECORDER,
      failure: 'mic-denied'
    })
  })

  test('forgets a failure once the person has seen it', () => {
    const failed = after({ type: 'failed', code: 'mic-denied' })

    expect(recorderReducer(failed, { type: 'dismiss-failure' }).failure).toBeNull()
  })

  test('pauses and resumes a recording, and nothing else', () => {
    const recording = after(
      { type: 'starting', kind: 'dictation' },
      { type: 'started', hasSystemAudio: false }
    )

    const paused = recorderReducer(recording, { type: 'paused' })

    expect(paused.phase).toBe('paused')
    expect(recorderReducer(paused, { type: 'resumed' }).phase).toBe('recording')
    expect(recorderReducer(IDLE_RECORDER, { type: 'paused' })).toBe(IDLE_RECORDER)
    expect(recorderReducer(recording, { type: 'resumed' })).toBe(recording)
  })

  test('keeps what was recognized when a paused recording is finished', () => {
    const state = after(
      { type: 'starting', kind: 'dictation' },
      { type: 'started', hasSystemAudio: false },
      { type: 'segment', segment: SEGMENT },
      { type: 'paused' },
      { type: 'finishing' }
    )

    expect(state).toMatchObject({ phase: 'finishing', segments: [SEGMENT] })
  })
})
