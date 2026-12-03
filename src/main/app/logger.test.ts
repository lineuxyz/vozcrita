import { mkdtempSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { createLogger } from './logger'

const NOON = new Date('2026-12-03T12:00:00.000Z')

function temporaryFile(): string {
  return join(mkdtempSync(join(tmpdir(), 'vozcrita-log-')), 'logs', 'app.log')
}

describe('logger', () => {
  test('appends dated lines to the log file, creating its folder', () => {
    const filePath = temporaryFile()
    const logger = createLogger({ filePath, now: () => NOON, echo: () => undefined })

    logger.info('Started')
    logger.error('Probe failed', new Error('helper missing'))

    expect(readFileSync(filePath, 'utf8')).toBe(
      '2026-12-03T12:00:00.000Z INFO Started\n' +
        '2026-12-03T12:00:00.000Z ERROR Probe failed: helper missing\n'
    )
  })

  test.skipIf(process.platform === 'win32')(
    'creates the log file readable only by its owner',
    () => {
      const filePath = temporaryFile()

      createLogger({ filePath, now: () => NOON, echo: () => undefined }).info('Started')

      expect(statSync(filePath).mode & 0o777).toBe(0o600)
    }
  )

  test('keeps working when the file cannot be written', () => {
    const echoed: string[] = []
    const logger = createLogger({
      filePath: '/dev/null/not-a-folder/app.log',
      now: () => NOON,
      echo: (line) => echoed.push(line)
    })

    expect(() => logger.info('Started')).not.toThrow()
    expect(echoed[0]).toContain('INFO Started')
  })
})
