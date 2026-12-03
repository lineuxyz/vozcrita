import { describe, expect, test } from 'vitest'
import { createStopwatch } from './stopwatch'

/** A clock the test moves by hand. */
function handClock(): { now: () => number; advance: (ms: number) => void } {
  let time = 1000
  return {
    now: () => time,
    advance: (ms) => {
      time += ms
    }
  }
}

describe('stopwatch', () => {
  test('counts the time since it was created', () => {
    const clock = handClock()
    const stopwatch = createStopwatch(clock.now)

    clock.advance(2500)

    expect(stopwatch.elapsedMs()).toBe(2500)
  })

  test('stands still while paused and carries on from where it stopped', () => {
    const clock = handClock()
    const stopwatch = createStopwatch(clock.now)

    clock.advance(2000)
    stopwatch.pause()
    clock.advance(60_000)
    const whilePaused = stopwatch.elapsedMs()
    stopwatch.resume()
    clock.advance(500)

    expect(whilePaused).toBe(2000)
    expect(stopwatch.elapsedMs()).toBe(2500)
  })

  test('ignores a second pause and a resume that has nothing to resume', () => {
    const clock = handClock()
    const stopwatch = createStopwatch(clock.now)

    stopwatch.resume()
    clock.advance(1000)
    stopwatch.pause()
    clock.advance(1000)
    stopwatch.pause()
    clock.advance(1000)
    stopwatch.resume()
    clock.advance(250)

    expect(stopwatch.elapsedMs()).toBe(1250)
  })
})
