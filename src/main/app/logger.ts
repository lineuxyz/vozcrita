import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

export interface Logger {
  info(message: string): void
  error(message: string, error: unknown): void
}

export interface LoggerOptions {
  readonly filePath: string
  readonly now?: () => Date
  /** Also shows each line to whoever is watching the process (the terminal, in development). */
  readonly echo?: (line: string) => void
}

/** The log names files and failures on this computer; other accounts have no business reading it. */
const OWNER_ONLY = 0o600

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * A small file logger. Messages describe what the app was doing; they never
 * include what was said in a recording or the API key.
 */
export function createLogger(options: LoggerOptions): Logger {
  const now = options.now ?? (() => new Date())
  const echo = options.echo ?? ((line: string) => void process.stderr.write(line))
  let fileIsWritable = true

  function write(level: 'INFO' | 'ERROR', text: string): void {
    const line = `${now().toISOString()} ${level} ${text}\n`
    echo(line)
    if (!fileIsWritable) return
    try {
      mkdirSync(dirname(options.filePath), { recursive: true })
      appendFileSync(options.filePath, line, { mode: OWNER_ONLY })
    } catch (error: unknown) {
      // A log that cannot be written must not take the app down; say so once and carry on.
      fileIsWritable = false
      echo(`${now().toISOString()} ERROR Log file unavailable: ${reason(error)}\n`)
    }
  }

  return {
    info: (message) => write('INFO', message),
    error: (message, error) => write('ERROR', `${message}: ${reason(error)}`)
  }
}
