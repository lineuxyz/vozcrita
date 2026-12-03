import Anthropic from '@anthropic-ai/sdk'
import { describe, expect, test } from 'vitest'
import { assertCompleted, toModelError } from './anthropic-language-model'
import { ModelError } from './language-model'

const NO_HEADERS = new Headers()

describe('toModelError', () => {
  test('maps an authentication failure to invalid-key', () => {
    const error = new Anthropic.AuthenticationError(401, undefined, 'bad key', NO_HEADERS)

    expect(toModelError(error).code).toBe('invalid-key')
  })

  test('maps a rate limit to rate-limited', () => {
    const error = new Anthropic.RateLimitError(429, undefined, 'slow down', NO_HEADERS)

    expect(toModelError(error).code).toBe('rate-limited')
  })

  test('maps a connection failure to network', () => {
    const error = new Anthropic.APIConnectionError({ message: 'offline' })

    expect(toModelError(error).code).toBe('network')
  })

  test.each([500, 503, 529])(
    'maps a failing or overloaded service (%i) to unavailable',
    (status) => {
      const error = new Anthropic.InternalServerError(status, undefined, 'boom', NO_HEADERS)

      expect(toModelError(error).code).toBe('unavailable')
    }
  )

  test('maps a key without access to the model to invalid-key', () => {
    const error = new Anthropic.PermissionDeniedError(403, undefined, 'no access', NO_HEADERS)

    expect(toModelError(error).code).toBe('invalid-key')
  })

  test('maps any other API failure to unknown and keeps the cause', () => {
    const error = new Anthropic.BadRequestError(400, undefined, 'bad request', NO_HEADERS)

    const mapped = toModelError(error)

    expect(mapped.code).toBe('unknown')
    expect(mapped.cause).toBe(error)
  })

  test('returns an existing ModelError untouched', () => {
    const error = new ModelError('refused', 'declined')

    expect(toModelError(error)).toBe(error)
  })

  test('wraps values that are not errors', () => {
    expect(toModelError('weird').code).toBe('unknown')
  })
})

describe('assertCompleted', () => {
  test.each(['end_turn', 'stop_sequence'])(
    'accepts a response that ended normally (%s)',
    (reason) => {
      expect(() => assertCompleted(reason)).not.toThrow()
    }
  )

  test('treats an input too long for the model as text too long to format', () => {
    expect(() => assertCompleted('model_context_window_exceeded')).toThrow(
      expect.objectContaining({ code: 'truncated' })
    )
  })

  test.each(['pause_turn', 'tool_use', 'something_new', null])(
    'rejects a response that did not finish (%s)',
    (reason) => {
      expect(() => assertCompleted(reason)).toThrow(expect.objectContaining({ code: 'unknown' }))
    }
  )

  test('rejects a refusal', () => {
    expect(() => assertCompleted('refusal')).toThrow(expect.objectContaining({ code: 'refused' }))
  })

  test('rejects output cut off by the token limit', () => {
    expect(() => assertCompleted('max_tokens')).toThrow(
      expect.objectContaining({ code: 'truncated' })
    )
  })
})
