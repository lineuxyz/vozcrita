import {
  createTrackerState,
  identifyMeeting,
  trackMeeting,
  type OwnProcesses,
  type TrackerEvent
} from './meeting-rules'
import type { MicProbe } from './mic-probes'

const POLL_INTERVAL_MS = 2000

export interface MeetingDetectorOptions {
  readonly probe: MicProbe
  /** Asked on every poll, because this app's helper processes come and go. */
  readonly getOwn: () => OwnProcesses
  readonly now: () => number
  readonly onEvent: (event: TrackerEvent) => void
  readonly logError: (message: string, error: unknown) => void
}

export interface MeetingDetector {
  /** Checks the microphone once. Exposed so tests can drive time themselves. */
  poll(): Promise<void>
  start(): void
  stop(): void
}

/** Watches who is using the microphone and reports when a call starts and ends. */
export function createMeetingDetector(options: MeetingDetectorOptions): MeetingDetector {
  let tracker = createTrackerState()
  let timer: ReturnType<typeof setInterval> | null = null
  let probeFailureLogged = false
  let isPolling = false
  /** Changes on every stop, so a check still in flight knows its answer is out of date. */
  let generation = 0

  async function observe(): Promise<ReturnType<typeof identifyMeeting>> {
    try {
      return identifyMeeting(await options.probe(), options.getOwn())
    } catch (error: unknown) {
      // The probe is a system command that may be missing; say so once, not every two seconds.
      if (!probeFailureLogged) {
        probeFailureLogged = true
        options.logError('Could not check which programs are using the microphone', error)
      }
      return null
    }
  }

  async function poll(): Promise<void> {
    // The probe can take longer than the interval between checks; never run two at once.
    if (isPolling) return
    isPolling = true
    const startedIn = generation
    try {
      const signal = await observe()
      if (startedIn !== generation) return
      const step = trackMeeting(tracker, signal, options.now())
      tracker = step.state
      if (step.event) options.onEvent(step.event)
    } finally {
      isPolling = false
    }
  }

  function start(): void {
    if (timer) return
    timer = setInterval(() => {
      poll().catch((error: unknown) => options.logError('Meeting check failed', error))
    }, POLL_INTERVAL_MS)
  }

  function stop(): void {
    if (timer) clearInterval(timer)
    timer = null
    generation += 1
    tracker = createTrackerState()
  }

  return { poll, start, stop }
}
