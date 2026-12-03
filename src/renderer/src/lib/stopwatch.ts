export interface Stopwatch {
  /** Time counted so far, leaving out every stretch spent paused. */
  elapsedMs(): number
  pause(): void
  resume(): void
}

/** The running time of a recording: a clock that can be stopped and set going again. */
export function createStopwatch(now: () => number = () => performance.now()): Stopwatch {
  /** Time counted in the stretches that have already ended. */
  let countedMs = 0
  /** When the stretch under way began; null while paused. */
  let runningSince: number | null = now()

  return {
    elapsedMs: () => Math.round(countedMs + (runningSince === null ? 0 : now() - runningSince)),
    pause() {
      if (runningSince === null) return
      countedMs += now() - runningSince
      runningSince = null
    },
    resume() {
      if (runningSince === null) runningSince = now()
    }
  }
}
