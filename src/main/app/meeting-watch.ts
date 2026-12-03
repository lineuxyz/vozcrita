import { app } from 'electron'
import { EVENTS } from '@shared/api'
import { createMeetingDetector } from '../meeting/meeting-detector'
import type { OwnProcesses, TrackerEvent } from '../meeting/meeting-rules'
import { createMicProbe } from '../meeting/mic-probes'
import type { Logger } from './logger'

export interface MeetingWatchOptions {
  readonly macHelperPath: string
  readonly logger: Logger
  readonly broadcast: (channel: string, payload: unknown) => void
  /** Called when a call starts while the window is not in front. */
  readonly onDetectedInBackground: (appName: string) => void
}

export interface MeetingWatch {
  /** Turns the watch on or off, following the setting. */
  setEnabled(enabled: boolean): void
}

/** This app also uses the microphone; its own processes must not count as a call. */
function ownProcesses(): OwnProcesses {
  const pids = new Set([process.pid, ...app.getAppMetrics().map((metric) => metric.pid)])
  return { pids, identifiers: ['vozcrita'] }
}

/** Watches for calls on this computer and tells the interface about them. */
export function createMeetingWatch(options: MeetingWatchOptions): MeetingWatch {
  const { logger, broadcast } = options
  const probe = createMicProbe({ platform: process.platform, macHelperPath: options.macHelperPath })
  if (!probe) {
    logger.info(`Meeting detection is not available on ${process.platform}`)
    return { setEnabled: () => undefined }
  }

  function onEvent(event: TrackerEvent): void {
    if (event.type === 'ended') {
      broadcast(EVENTS.meetingEnded, null)
      return
    }
    broadcast(EVENTS.meetingDetected, event.signal)
    options.onDetectedInBackground(event.signal.appName)
  }

  const detector = createMeetingDetector({
    probe,
    getOwn: ownProcesses,
    now: Date.now,
    onEvent,
    logError: logger.error
  })

  return {
    setEnabled(enabled) {
      if (enabled) detector.start()
      else detector.stop()
    }
  }
}
