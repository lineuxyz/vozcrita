import { afterEach, describe, expect, test, vi } from 'vitest'
import { createMeetingDetector, type MeetingDetector } from './meeting-detector'
import { MEETING_TIMING, type MicUser, type TrackerEvent } from './meeting-rules'

const ZOOM: MicUser[] = [{ pid: 500, identifier: 'us.zoom.xos' }]
const NOBODY: MicUser[] = []

interface Harness {
  events: TrackerEvent[]
  errors: string[]
  detector: MeetingDetector
  setClock(ms: number): void
  tick(advanceMs: number): Promise<void>
}

function harness(script: (MicUser[] | Error)[]): Harness {
  const events: TrackerEvent[] = []
  const errors: string[] = []
  let clock = 0
  let step = 0

  const detector = createMeetingDetector({
    probe: async () => {
      const next = script[Math.min(step++, script.length - 1)]
      if (next instanceof Error) throw next
      return next
    },
    getOwn: () => ({ pids: new Set(), identifiers: [] }),
    now: () => clock,
    onEvent: (event) => events.push(event),
    logError: (message) => errors.push(message)
  })

  return {
    events,
    errors,
    detector,
    setClock(ms: number) {
      clock = ms
    },
    async tick(advanceMs: number) {
      clock += advanceMs
      await detector.poll()
    }
  }
}

describe('meeting detector', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  test('checks on its own once started and stops checking when told to', async () => {
    vi.useFakeTimers()
    const { events, detector, setClock } = harness([ZOOM])

    detector.start()
    detector.start()
    await vi.advanceTimersByTimeAsync(2000)
    setClock(MEETING_TIMING.sustainMs)
    await vi.advanceTimersByTimeAsync(2000)
    detector.stop()
    await vi.advanceTimersByTimeAsync(60_000)

    expect(events).toEqual([{ type: 'detected', signal: { appName: 'Zoom' } }])
  })

  test('announces a call that keeps the microphone busy', async () => {
    const { events, tick } = harness([ZOOM])

    await tick(0)
    await tick(MEETING_TIMING.sustainMs)

    expect(events).toEqual([{ type: 'detected', signal: { appName: 'Zoom' } }])
  })

  test('announces the end after the microphone stays free', async () => {
    const { events, tick } = harness([ZOOM, ZOOM, NOBODY])

    await tick(0)
    await tick(MEETING_TIMING.sustainMs)
    await tick(1000)
    await tick(MEETING_TIMING.releaseMs)

    expect(events.map((event) => event.type)).toEqual(['detected', 'ended'])
  })

  test('treats a failing probe as "nothing detected" and logs it once', async () => {
    const { events, errors, tick } = harness([new Error('helper missing')])

    await tick(0)
    await tick(MEETING_TIMING.sustainMs)
    await tick(MEETING_TIMING.sustainMs)

    expect(events).toEqual([])
    expect(errors).toHaveLength(1)
  })

  test('does not start a second check while one is still running', async () => {
    let probes = 0
    let answer: (users: MicUser[]) => void = () => undefined
    const detector = createMeetingDetector({
      probe: () => {
        probes += 1
        return new Promise<MicUser[]>((resolve) => (answer = resolve))
      },
      getOwn: () => ({ pids: new Set(), identifiers: [] }),
      now: () => 0,
      onEvent: () => undefined,
      logError: () => undefined
    })

    const first = detector.poll()
    const second = detector.poll()
    answer(NOBODY)
    await Promise.all([first, second])

    expect(probes).toBe(1)
  })

  test('ignores a check that comes back after detection was turned off', async () => {
    const events: TrackerEvent[] = []
    let clock = 0
    let answer: (users: MicUser[]) => void = () => undefined
    const detector = createMeetingDetector({
      probe: () => new Promise<MicUser[]>((resolve) => (answer = resolve)),
      getOwn: () => ({ pids: new Set(), identifiers: [] }),
      now: () => clock,
      onEvent: (event) => events.push(event),
      logError: () => undefined
    })
    const seen = detector.poll()
    answer(ZOOM)
    await seen

    clock = MEETING_TIMING.sustainMs
    const late = detector.poll()
    detector.stop()
    answer(ZOOM)
    await late

    expect(events).toEqual([])
  })

  test('logs a failing listener instead of leaving the error unhandled', async () => {
    vi.useFakeTimers()
    const errors: string[] = []
    let clock = 0
    const detector = createMeetingDetector({
      probe: async () => ZOOM,
      getOwn: () => ({ pids: new Set(), identifiers: [] }),
      now: () => clock,
      onEvent: () => {
        throw new Error('window is gone')
      },
      logError: (message) => errors.push(message)
    })

    detector.start()
    await vi.advanceTimersByTimeAsync(2000)
    clock = MEETING_TIMING.sustainMs
    await vi.advanceTimersByTimeAsync(2000)
    detector.stop()

    expect(errors).toHaveLength(1)
  })
})
