import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { z } from 'zod'
import type { MicUser } from './meeting-rules'

/**
 * "Which programs are using the microphone right now?", answered per platform.
 * There is no portable API for this, so each system has its own source:
 *   macOS    a small Swift helper reading Core Audio's client list (14.2+)
 *   Windows  the privacy registry, where an open session has no stop time
 *   Linux    PulseAudio / PipeWire recording streams, via `pactl`
 * The parsers are pure and tested; the Windows and Linux commands themselves
 * have not been exercised on real machines yet.
 */

export type MicProbe = () => Promise<MicUser[]>

const PROBE_TIMEOUT_MS = 4000

const WINDOWS_MIC_KEY =
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone'

const run = promisify(execFile)

const macUsersSchema = z.array(z.object({ pid: z.number().int(), identifier: z.string() }))

const pactlSchema = z.array(
  z.object({ properties: z.record(z.string(), z.unknown()).optional() }).loose()
)

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    // Probe output that is not JSON means "nothing detected", never a crash.
    return null
  }
}

export function parseMacProbe(output: string): MicUser[] {
  const parsed = macUsersSchema.safeParse(parseJson(output))
  return parsed.success ? parsed.data : []
}

function textProperty(properties: Record<string, unknown>, key: string): string {
  const value = properties[key]
  return typeof value === 'string' ? value : ''
}

export function parsePactl(output: string): MicUser[] {
  const parsed = pactlSchema.safeParse(parseJson(output))
  if (!parsed.success) return []

  return parsed.data.flatMap((stream) => {
    const properties = stream.properties ?? {}
    const identifier = [
      textProperty(properties, 'application.process.binary'),
      textProperty(properties, 'application.name')
    ]
      .filter((part) => part.length > 0)
      .join(' ')
    if (identifier.length === 0) return []

    const pid = Number.parseInt(textProperty(properties, 'application.process.id'), 10)
    return [{ pid: Number.isNaN(pid) ? null : pid, identifier }]
  })
}

/**
 * Reads `reg query <microphone key> /s`. Each program has a key holding
 * LastUsedTimeStart and LastUsedTimeStop; a stop time of zero means the
 * session is still open. Desktop programs appear with their path, using `#`
 * in place of `\`.
 */
export function parseWindowsRegistry(output: string): MicUser[] {
  return output.split(/\r?\n\r?\n/).flatMap((block) => {
    const lines = block.split(/\r?\n/).filter((line) => line.trim().length > 0)
    const keyLine = lines.find((line) => line.startsWith('HKEY_'))
    const stillOpen = lines.some((line) => /LastUsedTimeStop\s+REG_QWORD\s+0x0\s*$/.test(line))
    if (!keyLine || !stillOpen) return []

    const program = keyLine.trim().split('\\').at(-1) ?? ''
    return [{ pid: null, identifier: program.replaceAll('#', '\\') }]
  })
}

async function capture(command: string, args: readonly string[]): Promise<string> {
  const { stdout } = await run(command, [...args], { timeout: PROBE_TIMEOUT_MS, windowsHide: true })
  return stdout
}

export interface MicProbeOptions {
  readonly platform: NodeJS.Platform
  /** Path of the compiled macOS helper. */
  readonly macHelperPath: string
}

/** Returns the probe for this platform, or null where detection is not supported. */
export function createMicProbe(options: MicProbeOptions): MicProbe | null {
  switch (options.platform) {
    case 'darwin':
      return async () => parseMacProbe(await capture(options.macHelperPath, []))
    case 'win32':
      return async () =>
        parseWindowsRegistry(await capture('reg', ['query', WINDOWS_MIC_KEY, '/s']))
    case 'linux':
      return async () =>
        parsePactl(await capture('pactl', ['-f', 'json', 'list', 'source-outputs']))
    default:
      return null
  }
}
