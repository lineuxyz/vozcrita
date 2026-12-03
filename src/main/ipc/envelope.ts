import { ZodError } from 'zod'
import type { IpcResult } from '@shared/api'
import { ModelError } from '../polish/language-model'
import { SpeechError } from '../speech/whisper-engine'

export interface ErrorDescription {
  readonly code: string
  readonly message: string
}

/**
 * What the interface is told when a request fails. It acts on the code alone;
 * the original message may name files, ids or text from a transcript, so it
 * stays in the main process and goes to the log instead.
 */
const SAFE_MESSAGE = 'The request failed'

/** Reduces any failure to a code the interface can act on. */
export function describeError(error: unknown): ErrorDescription {
  if (error instanceof ZodError) {
    return { code: 'invalid-input', message: 'The request did not have the expected shape' }
  }
  if (error instanceof SpeechError || error instanceof ModelError) {
    return { code: error.code, message: SAFE_MESSAGE }
  }
  return { code: 'unknown', message: SAFE_MESSAGE }
}

/**
 * Runs a handler and reports its outcome in the envelope every channel answers
 * with. `onFailure` receives the error as thrown, for logging.
 */
export async function toIpcResult<T>(
  work: () => T | Promise<T>,
  onFailure?: (error: unknown) => void
): Promise<IpcResult<T>> {
  try {
    return { success: true, data: await work() }
  } catch (error: unknown) {
    onFailure?.(error)
    return { success: false, error: describeError(error) }
  }
}
