// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import type { AppCommand, SpeechModelStatus, VozcritaApi } from '@shared/api'
import { DEFAULT_SETTINGS, type Settings } from '@shared/settings'
import App from './App'
import { strings } from './strings'

// The voice line draws on a canvas, which jsdom does not have.
vi.mock('./components/VoiceLine', () => ({ VoiceLine: () => null }))

const MISSING_MODEL: SpeechModelStatus = {
  id: DEFAULT_SETTINGS.speechModel,
  label: 'Modelo',
  sizeBytes: 574_000_000,
  state: 'missing',
  progress: 0
}

const unsubscribe = (): void => undefined

type StubbedCore = {
  /** Stands in for the tray, the menu and the global shortcut. */
  sendCommand: (command: AppCommand) => void
  reportRecorder: ReturnType<typeof vi.fn<VozcritaApi['app']['reportRecorder']>>
}

/** An app core with nothing saved yet. `getSettings` is the read each test decides. */
function stubCore(
  getSettings: () => Promise<Settings>,
  model: SpeechModelStatus = MISSING_MODEL
): StubbedCore {
  const listeners = new Set<(command: AppCommand) => void>()
  const reportRecorder = vi.fn<VozcritaApi['app']['reportRecorder']>(() => Promise.resolve())
  const core: VozcritaApi = {
    transcripts: {
      list: () => Promise.resolve([]),
      get: () => Promise.resolve(null),
      update: () => Promise.resolve(null),
      remove: () => Promise.resolve(true),
      polish: () => Promise.resolve({ transcript: null, polishError: null, failedChunks: 0 })
    },
    settings: { get: getSettings, update: () => Promise.resolve(DEFAULT_SETTINGS) },
    apiKey: {
      status: () => Promise.resolve({ present: false, hint: null }),
      save: () => Promise.resolve({ present: true, hint: '…abcd' }),
      clear: () => Promise.resolve({ present: false, hint: null })
    },
    speech: {
      status: () => Promise.resolve(model),
      download: () => Promise.resolve(),
      onStatus: () => unsubscribe
    },
    session: {
      start: () => Promise.reject(new Error('not under test')),
      pushAudio: () => Promise.resolve(),
      finish: () => Promise.reject(new Error('not under test')),
      cancel: () => Promise.resolve(),
      onEvent: () => unsubscribe
    },
    meeting: { onDetected: () => unsubscribe, onEnded: () => unsubscribe },
    app: {
      info: () => Promise.resolve({ platform: 'linux', version: '0.1.0' }),
      copyText: () => Promise.resolve(),
      onCommand: (listener) => {
        listeners.add(listener)
        return () => void listeners.delete(listener)
      },
      reportRecorder
    }
  }
  vi.stubGlobal('vozcrita', core)
  return {
    sendCommand: (command) => listeners.forEach((listener) => listener(command)),
    reportRecorder
  }
}

describe('App', () => {
  beforeAll(() => {
    // jsdom does no layout, so it has no scrolling for the views to ask for.
    Element.prototype.scrollIntoView = () => undefined
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    document.title = ''
  })

  test('says so and offers to retry when the settings cannot be read, then opens', async () => {
    const getSettings = vi
      .fn<() => Promise<Settings>>()
      .mockRejectedValueOnce(new Error('settings file unreadable'))
      .mockResolvedValueOnce(DEFAULT_SETTINGS)
    stubCore(getSettings)
    render(<App />)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(strings.startup.failedTitle)
    await userEvent.click(screen.getByRole('button', { name: strings.startup.retry }))

    expect(await screen.findByRole('button', { name: /Novo ditado/ })).toBeDefined()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(getSettings).toHaveBeenCalledTimes(2)
  })

  test('opens on the home screen with everything the first-run flow looks for', async () => {
    stubCore(() => Promise.resolve(DEFAULT_SETTINGS))
    render(<App />)

    expect(await screen.findByRole('heading', { name: strings.model.title })).toBeDefined()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('button', { name: /Baixar modelo \(574 MB\)/ })).toBeDefined()
    expect(screen.getByRole('button', { name: 'Começar ditado' })).toHaveProperty('disabled', true)
    // The sidebar's main button stays usable: it is the way back to this screen.
    expect(screen.getByRole('button', { name: /Novo ditado/ })).toHaveProperty('disabled', false)
    expect(screen.getByRole('button', { name: 'Gravar reunião' })).toHaveProperty('disabled', true)
    const history = screen.getByRole('navigation')
    expect(await within(history).findByText(strings.sidebar.historyEmpty)).toBeDefined()
    expect(document.title).toBe('Vozcrita')
    expect(document.activeElement).toBe(document.body)
  })

  test('moves the focus and the window title to the settings when they are opened', async () => {
    stubCore(() => Promise.resolve(DEFAULT_SETTINGS))
    render(<App />)

    await userEvent.click(await screen.findByRole('button', { name: 'Ajustes' }))

    const settingsHeading = screen.getByRole('heading', { level: 1, name: 'Ajustes' })
    expect(document.activeElement).toBe(settingsHeading)
    expect(document.title).toBe('Ajustes — Vozcrita')
    // The model's radio is named by its whole label: name, size and description.
    expect(screen.getByRole('radio', { name: /^Base/ })).toBeDefined()
    expect(screen.getByRole('radio', { name: 'Escuro' })).toBeDefined()
    expect(screen.getByRole('switch', { name: /Copiar o texto ao terminar/ })).toBeDefined()
    // Each field is named by the label of its row, which sits in another column.
    expect(screen.getByLabelText(strings.settings.language).tagName).toBe('SELECT')
    expect(screen.getByLabelText(strings.settings.apiKey).tagName).toBe('INPUT')
    expect(screen.getByRole('radiogroup', { name: strings.settings.speechModel })).toBeDefined()
  })

  test('takes the focus to the home heading when a dictation is started from elsewhere', async () => {
    stubCore(() => Promise.resolve(DEFAULT_SETTINGS), { ...MISSING_MODEL, state: 'ready' })
    render(<App />)
    await userEvent.click(await screen.findByRole('button', { name: 'Ajustes' }))

    await userEvent.click(await screen.findByRole('button', { name: /Novo ditado/ }))

    // jsdom has no microphone, so the dictation fails to start and says why.
    expect((await screen.findByRole('alert')).textContent).toContain(strings.failure('mic-failed'))
    const homeHeading = screen.getByRole('heading', { level: 1, name: 'Novo ditado' })
    expect(document.activeElement).toBe(homeHeading)
    expect(document.title).toBe('Vozcrita')
  })

  test('tells the app core what the recorder is doing, for the tray to show', async () => {
    const { reportRecorder } = stubCore(() => Promise.resolve(DEFAULT_SETTINGS))
    render(<App />)

    await screen.findByRole('button', { name: /Novo ditado/ })

    expect(reportRecorder).toHaveBeenLastCalledWith({ phase: 'idle', kind: null })
  })

  test('opens the settings when the tray asks for them', async () => {
    const { sendCommand } = stubCore(() => Promise.resolve(DEFAULT_SETTINGS))
    render(<App />)
    await screen.findByRole('button', { name: /Novo ditado/ })

    act(() => sendCommand('open-settings'))

    expect(screen.getByRole('heading', { level: 1, name: 'Ajustes' })).toBeDefined()
  })

  test('starts a dictation when the shortcut or the tray asks for one', async () => {
    const { sendCommand } = stubCore(() => Promise.resolve(DEFAULT_SETTINGS), {
      ...MISSING_MODEL,
      state: 'ready'
    })
    render(<App />)
    await userEvent.click(await screen.findByRole('button', { name: 'Ajustes' }))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Gravar reunião' })).toHaveProperty(
        'disabled',
        false
      )
    )

    act(() => sendCommand('toggle-dictation'))

    // jsdom has no microphone: the failure shows that the dictation was asked to start.
    expect((await screen.findByRole('alert')).textContent).toContain(strings.failure('mic-failed'))
    expect(screen.getByRole('heading', { level: 1, name: 'Novo ditado' })).toBeDefined()
  })

  test('ignores a command to pause or stop when nothing is being recorded', async () => {
    const { sendCommand } = stubCore(() => Promise.resolve(DEFAULT_SETTINGS))
    render(<App />)
    await screen.findByRole('button', { name: /Novo ditado/ })

    act(() => {
      sendCommand('toggle-pause')
      sendCommand('stop-recording')
    })

    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('button', { name: 'Começar ditado' })).toBeDefined()
  })
})
