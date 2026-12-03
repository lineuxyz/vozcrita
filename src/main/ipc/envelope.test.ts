import { describe, expect, test } from 'vitest'
import { z } from 'zod'
import { ModelError } from '../polish/language-model'
import { SpeechError } from '../speech/whisper-engine'
import { describeError, toIpcResult } from './envelope'

describe('toIpcResult', () => {
  test('wraps the value a handler returns', async () => {
    expect(await toIpcResult(() => 42)).toEqual({ success: true, data: 42 })
  })

  test('waits for a handler that answers later', async () => {
    expect(await toIpcResult(async () => 'done')).toEqual({ success: true, data: 'done' })
  })

  test('turns a thrown error into a failure with a code', async () => {
    const result = await toIpcResult(() => {
      throw new SpeechError('model-missing', 'No model yet')
    })

    expect(result).toEqual({
      success: false,
      error: { code: 'model-missing', message: 'The request failed' }
    })
  })

  test('hands the original error to whoever wants to log it', async () => {
    const original = new Error('SQLITE_CANTOPEN: /Users/someone/Library/vozcrita.db')
    const seen: unknown[] = []

    const result = await toIpcResult(
      () => {
        throw original
      },
      (error) => seen.push(error)
    )

    expect(seen).toEqual([original])
    expect(JSON.stringify(result)).not.toContain('someone')
  })
})

describe('describeError', () => {
  test('names input that failed validation', () => {
    const invalid = z.string().safeParse(7)

    expect(describeError(invalid.error).code).toBe('invalid-input')
  })

  test('keeps the code of a language model failure', () => {
    expect(describeError(new ModelError('rate-limited', 'slow down'))).toEqual({
      code: 'rate-limited',
      message: 'The request failed'
    })
  })

  test('falls back to "unknown" for anything else', () => {
    expect(describeError(new Error('boom'))).toEqual({
      code: 'unknown',
      message: 'The request failed'
    })
    expect(describeError('boom')).toEqual({ code: 'unknown', message: 'The request failed' })
  })
})
