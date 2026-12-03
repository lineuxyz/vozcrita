import { describe, expect, test } from 'vitest'
import { errorCode } from './errors'

describe('errorCode', () => {
  test('reads the code the app core puts at the front of the message', () => {
    expect(errorCode(new Error('model-missing: No model yet'))).toBe('model-missing')
    expect(errorCode(new Error('invalid-input: The request did not have the expected shape'))).toBe(
      'invalid-input'
    )
  })

  test('reads the code even when the bridge adds its own preamble', () => {
    const wrapped = new Error("Error invoking remote method 'x': Error: rate-limited: slow down")

    expect(errorCode(wrapped)).toBe('rate-limited')
  })

  test('keeps the code of an error that already carries one', () => {
    const error = Object.assign(new Error('The microphone is blocked'), { code: 'mic-denied' })

    expect(errorCode(error)).toBe('mic-denied')
  })

  test('answers "unknown" for anything it cannot read', () => {
    expect(errorCode(new Error('Something broke'))).toBe('unknown')
    expect(errorCode('boom')).toBe('unknown')
    expect(errorCode(null)).toBe('unknown')
  })
})
