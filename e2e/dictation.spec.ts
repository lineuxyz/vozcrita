import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type ElectronApplication } from '@playwright/test'
import { launchApp, playAsMicrophone, type LaunchedApp } from './launch'

/**
 * Dictation from end to end, with no human involved: macOS reads a sentence
 * aloud into a WAV file, the page plays that file in place of the microphone,
 * and the real speech model transcribes it.
 *
 * The first run downloads the smallest model (82 MB) through the app's own
 * download button and keeps a copy in e2e/.cache, so later runs are offline.
 */

const CACHE_DIR = join(__dirname, '.cache')
const MODEL_FILE = 'ggml-base-q8_0.bin'
const CACHED_MODEL = join(CACHE_DIR, MODEL_FILE)
const SPEECH_FILE = join(CACHE_DIR, 'dictation.wav')

const SPOKEN_TEXT =
  'Hoje eu quero testar o ditado. Ele precisa entender quando eu faço uma pausa, e quando a frase termina.'
const VOICE = 'Luciana'
const WAV_FORMAT = 'LEI16@48000'
const WAV_BYTES_PER_SECOND = 48_000 * 2
/** Silence left after the sentence, so the last words are not cut off. */
const TRAILING_SILENCE_MS = 1500
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000
const TRANSCRIPTION_TIMEOUT_MS = 90_000

function speechDurationMs(): number {
  return (statSync(SPEECH_FILE).size / WAV_BYTES_PER_SECOND) * 1000
}

interface ClipboardSnapshot {
  readonly isPlainText: boolean
  readonly text: string
}

/** The test writes to the real clipboard, so it only does that when it can put the old text back. */
function readClipboard(app: ElectronApplication): Promise<ClipboardSnapshot> {
  return app.evaluate(async ({ clipboard }) => {
    const items = await clipboard.read()
    const types = items.flatMap((item) => item.types)
    return {
      isPlainText: types.every((type) => type.startsWith('text/plain')),
      text: await clipboard.readText()
    }
  })
}

/** The channel on which the tray and the global shortcut reach the window (EVENTS.command). */
const COMMAND_CHANNEL = 'event:command'

/** Stands in for a click on the tray menu, which no test can reach. */
function sendCommand(app: ElectronApplication, command: string): Promise<void> {
  return app.evaluate(
    ({ BrowserWindow }, [channel, name]) => {
      BrowserWindow.getAllWindows()[0]?.webContents.send(channel, name)
    },
    [COMMAND_CHANNEL, command] as const
  )
}

test.skip(process.platform !== 'darwin', 'Needs the macOS `say` command to produce speech.')

let launched: LaunchedApp

test.beforeAll(() => {
  mkdirSync(CACHE_DIR, { recursive: true })
  execFileSync('say', ['-v', VOICE, '-o', SPEECH_FILE, `--data-format=${WAV_FORMAT}`, SPOKEN_TEXT])
})

test.afterEach(async () => {
  await launched.app.close()
})

test('a spoken sentence becomes a saved, copied transcript', async () => {
  test.setTimeout(DOWNLOAD_TIMEOUT_MS + TRANSCRIPTION_TIMEOUT_MS)
  launched = await launchApp({ useFakeMicrophone: true })
  const { app, window, userDataDir } = launched
  const modelPath = join(userDataDir, 'models', MODEL_FILE)
  if (existsSync(CACHED_MODEL)) {
    mkdirSync(join(userDataDir, 'models'), { recursive: true })
    copyFileSync(CACHED_MODEL, modelPath)
  }
  const clipboardBefore = await readClipboard(app)

  // Choose the small model and, the first time, download it.
  await window.getByRole('button', { name: 'Ajustes' }).click()
  await window.getByRole('radio', { name: 'Base' }).check()
  if (!clipboardBefore.isPlainText) {
    await window.getByRole('switch', { name: /Copiar o texto ao terminar/ }).click()
  }
  const startDictation = window.getByRole('button', { name: /Novo ditado/ })
  if (!existsSync(modelPath)) {
    await window.getByRole('button', { name: /Baixar modelo \(82 MB\)/ }).click()
    // Recording a meeting is only offered once the model is on disk.
    await expect(window.getByRole('button', { name: 'Gravar reunião' })).toBeEnabled({
      timeout: DOWNLOAD_TIMEOUT_MS
    })
    copyFileSync(modelPath, CACHED_MODEL)
  }

  // Dictate: the sentence starts playing as soon as the recording opens the microphone.
  await playAsMicrophone(window, SPEECH_FILE)
  await startDictation.click()
  const stop = window.getByRole('button', { name: 'Terminar ditado' })
  await expect(stop).toBeVisible()
  await window.waitForTimeout(speechDurationMs() + TRAILING_SILENCE_MS)
  await stop.click()

  const transcript = window.locator('.spoken')
  await expect(transcript).toContainText(/ditado/i, { timeout: TRANSCRIPTION_TIMEOUT_MS })
  await expect(transcript).toContainText(/pausa/i)
  await expect(transcript).toContainText(/frase termina/i)
  await expect(
    window.getByRole('navigation').getByRole('button', { name: /Ditado,/ })
  ).toBeVisible()

  if (clipboardBefore.isPlainText) {
    const copied = await app.evaluate(({ clipboard }) => clipboard.readText())
    await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), clipboardBefore.text)
    expect(copied).toMatch(/ditado/i)
  }
})

test('a dictation can be paused and resumed, in the window and from the tray', async () => {
  test.skip(!existsSync(CACHED_MODEL), 'Runs once the test above has cached the speech model.')
  test.setTimeout(TRANSCRIPTION_TIMEOUT_MS * 2)
  launched = await launchApp({ useFakeMicrophone: true })
  const { app, window, userDataDir } = launched
  mkdirSync(join(userDataDir, 'models'), { recursive: true })
  copyFileSync(CACHED_MODEL, join(userDataDir, 'models', MODEL_FILE))
  await window.getByRole('button', { name: 'Ajustes' }).click()
  await window.getByRole('radio', { name: 'Base' }).check()
  // Nothing is copied in this test, so the clipboard is left alone.
  await window.getByRole('switch', { name: /Copiar o texto ao terminar/ }).click()

  await playAsMicrophone(window, SPEECH_FILE)
  await window.getByRole('button', { name: /Novo ditado/ }).click()
  const clock = window.locator('footer time')
  await expect(clock).not.toHaveText('00:00', { timeout: 10_000 })

  await window.getByRole('button', { name: 'Pausar' }).click()
  await expect(window.getByText('Ditado em pausa')).toBeVisible()
  const pausedAt = await clock.innerText()
  await window.waitForTimeout(1500)
  expect(await clock.innerText()).toBe(pausedAt)

  await sendCommand(app, 'toggle-pause')
  await expect(window.getByRole('button', { name: 'Pausar' })).toBeVisible()
  await expect(clock).not.toHaveText(pausedAt, { timeout: 10_000 })
  await window.waitForTimeout(speechDurationMs())
  await sendCommand(app, 'stop-recording')

  await expect(window.getByRole('navigation').getByRole('button', { name: /Ditado,/ })).toBeVisible(
    { timeout: TRANSCRIPTION_TIMEOUT_MS }
  )
})
