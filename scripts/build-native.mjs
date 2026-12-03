// Compiles the small native helpers the app needs on the current platform.
// Today that is one Swift program on macOS; other platforms use tools that
// already ship with the operating system and need nothing built.

import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const source = join(root, 'native', 'macos', 'mic-users.swift')
const output = join(root, 'resources', 'bin', 'mic-users')

if (process.platform !== 'darwin') {
  process.exit(0)
}

try {
  mkdirSync(dirname(output), { recursive: true })
  execFileSync('swiftc', ['-O', '-o', output, source], { stdio: 'inherit' })
  process.stdout.write(`Built ${output}\n`)
} catch (error) {
  // Meeting detection is optional; the app works without it, so a missing
  // Swift toolchain must not break `npm install`.
  const reason = error instanceof Error ? error.message : String(error)
  process.stderr.write(
    `Could not build the macOS microphone probe (${reason}).\n` +
      'Meeting detection will be unavailable until Xcode command line tools are installed ' +
      'and `npm run build:native` succeeds.\n'
  )
}
