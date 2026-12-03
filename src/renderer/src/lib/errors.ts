const UNKNOWN = 'unknown'

/** Matches "some-code: message", optionally after a preamble that ends in "Error: ". */
const CODE_AT_FRONT = /(?:^|Error: )([a-z]+(?:-[a-z]+)*): /

function ownCode(error: object): string | null {
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' && code.length > 0 ? code : null
}

/**
 * The machine-readable reason behind a failure, used to choose what to tell
 * the person. Failures from the app core arrive as "code: message".
 */
export function errorCode(error: unknown): string {
  if (typeof error !== 'object' || error === null) return UNKNOWN

  const carried = ownCode(error)
  if (carried) return carried

  const message = error instanceof Error ? error.message : ''
  return CODE_AT_FRONT.exec(message)?.[1] ?? UNKNOWN
}
