import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test'

export interface LaunchOptions {
  /** Folder for the app's data; a fresh temporary one by default, so tests never touch real data. */
  readonly userDataDir?: string
  /** Use Chromium's stand-in microphone, so no permission prompt appears and the real one stays off. */
  readonly useFakeMicrophone?: boolean
  readonly colorScheme?: 'light' | 'dark'
}

export interface LaunchedApp {
  readonly app: ElectronApplication
  readonly window: Page
  readonly userDataDir: string
}

const PROJECT_ROOT = join(__dirname, '..')

/** Chromium switches that replace the real microphone with a stand-in and skip its permission prompt. */
const FAKE_MICROPHONE_SWITCHES = [
  '--use-fake-device-for-media-stream',
  '--use-fake-ui-for-media-stream'
]

/** Starts the built app (run `npm run build` first) and waits for its window. */
export async function launchApp(options: LaunchOptions = {}): Promise<LaunchedApp> {
  const userDataDir = options.userDataDir ?? mkdtempSync(join(tmpdir(), 'vozcrita-e2e-'))
  const app = await electron.launch({
    cwd: PROJECT_ROOT,
    args: [
      '.',
      `--user-data-dir=${userDataDir}`,
      ...(options.useFakeMicrophone ? FAKE_MICROPHONE_SWITCHES : [])
    ],
    colorScheme: options.colorScheme ?? 'light'
  })
  const window = await app.firstWindow()
  await window.waitForLoadState('domcontentloaded')
  return { app, window, userDataDir }
}

interface PcmAudio {
  readonly sampleRate: number
  /** 16-bit mono samples, base64-encoded so they can be handed to the page. */
  readonly base64: string
}

const WAV_FIRST_CHUNK = 12
const CHUNK_HEADER_BYTES = 8
const FORMAT_SAMPLE_RATE_OFFSET = 4

/** Reads a 16-bit mono WAV file, skipping the padding chunks macOS writes around the audio. */
function readWav(file: string): PcmAudio {
  const bytes = readFileSync(file)
  let sampleRate = 0
  for (let offset = WAV_FIRST_CHUNK; offset + CHUNK_HEADER_BYTES <= bytes.length;) {
    const id = bytes.toString('ascii', offset, offset + 4)
    const size = bytes.readUInt32LE(offset + 4)
    const body = offset + CHUNK_HEADER_BYTES
    if (id === 'fmt ') sampleRate = bytes.readUInt32LE(body + FORMAT_SAMPLE_RATE_OFFSET)
    if (id === 'data') {
      return { sampleRate, base64: bytes.subarray(body, body + size).toString('base64') }
    }
    offset = body + size + (size % 2)
  }
  throw new Error(`No audio data found in ${file}`)
}

/**
 * Makes the next recording hear `wavFile` instead of a microphone: the page's
 * `getUserMedia` is replaced by one that plays the file into a stream. Playback
 * starts when the app asks for the microphone, so the audio lines up with the
 * recording. Everything after that call (capture, cutting, transcription) is real.
 *
 * Chromium's own `--use-file-for-fake-audio-capture` switch would be simpler,
 * but under Electron on macOS it delivers silence.
 */
export async function playAsMicrophone(window: Page, wavFile: string): Promise<void> {
  await window.evaluate(({ sampleRate, base64 }) => {
    const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))
    const pcm = new Int16Array(bytes.buffer)
    const context = new AudioContext({ sampleRate })
    const buffer = context.createBuffer(1, pcm.length, sampleRate)
    buffer.getChannelData(0).set(Float32Array.from(pcm, (sample) => sample / 32768))

    navigator.mediaDevices.getUserMedia = async () => {
      const destination = context.createMediaStreamDestination()
      const source = context.createBufferSource()
      source.buffer = buffer
      source.connect(destination)
      await context.resume()
      source.start()
      return destination.stream
    }
  }, readWav(wavFile))
}
