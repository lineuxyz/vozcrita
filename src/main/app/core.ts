import { randomUUID } from 'node:crypto'
import { EVENTS, type AppInfo, type RecorderStatus, type SpeechModelStatus } from '@shared/api'
import type { Settings } from '@shared/settings'
import { createHandlers, type Handlers } from '../ipc/handlers'
import { createAnthropicModel } from '../polish/anthropic-language-model'
import { createPolisher, type Polisher } from '../polish/polisher'
import { createRepolisher } from '../session/repolish'
import { createSessionManager } from '../session/session-manager'
import { createModelStore } from '../speech/model-store'
import { createWhisperEngine } from '../speech/whisper-engine'
import { createApiKeyVault, type SecretBox } from '../storage/api-key-vault'
import { openDatabase } from '../storage/database'
import { createSettingsRepository } from '../storage/settings-repository'
import { createTranscriptRepository } from '../storage/transcript-repository'
import type { Logger } from './logger'

export interface CoreOptions {
  readonly databasePath: string
  readonly modelsDirectory: string
  readonly secretBox: SecretBox
  readonly logger: Logger
  /** Sends an event to every open window. */
  readonly broadcast: (channel: string, payload: unknown) => void
  readonly copyText: (text: string) => Promise<void>
  readonly appInfo: () => AppInfo
  /** Answers false when the system refused the change; see HandlerServices. */
  readonly onSettingsChanged: (settings: Settings) => boolean
  /** Called whenever the interface says where its recording stands. */
  readonly onRecorderStatus: (status: RecorderStatus) => void
  /** Called when the speech model chosen in the settings is downloaded, fails or goes missing. */
  readonly onSpeechStatus: (status: SpeechModelStatus) => void
}

export interface Core {
  readonly handlers: Handlers
  readonly getSettings: () => Settings
  /** False until the speech model chosen in the settings has been downloaded. */
  canRecord(): boolean
  /** Drops recordings left open by a window that crashed, reloaded or closed. */
  cancelSessions(): void
  /** Frees the speech model and closes the database. */
  dispose(): Promise<void>
}

/**
 * Builds everything behind the interface (storage, speech recognition, the
 * language model, recording sessions) and returns the handlers that expose it.
 */
export function createCore(options: CoreOptions): Core {
  const { logger, broadcast } = options
  const database = openDatabase(options.databasePath)
  const transcripts = createTranscriptRepository(database)
  const settings = createSettingsRepository(database)
  const vault = createApiKeyVault(database, options.secretBox)

  const models = createModelStore({
    directory: options.modelsDirectory,
    onStatus: (status) => {
      if (status.id !== settings.get().speechModel) return
      broadcast(EVENTS.speechStatus, status)
      options.onSpeechStatus(status)
    }
  })
  const speech = createWhisperEngine({
    resolveModelPath: () => models.pathFor(settings.get().speechModel)
  })

  function getPolisher(): Polisher | null {
    const apiKey = vault.read()
    if (!apiKey) return null
    return createPolisher(createAnthropicModel({ apiKey, model: settings.get().polishModel }))
  }

  const sessions = createSessionManager({
    speech,
    transcripts,
    getSettings: settings.get,
    getPolisher,
    emit: (event) => broadcast(EVENTS.session, event),
    newId: randomUUID,
    now: Date.now,
    logError: logger.error
  })
  const repolish = createRepolisher({
    transcripts,
    getSettings: settings.get,
    getPolisher,
    logError: logger.error
  })

  const handlers = createHandlers({
    transcripts,
    settings,
    vault,
    models,
    sessions,
    repolish,
    copyText: options.copyText,
    appInfo: options.appInfo,
    onSettingsChanged: options.onSettingsChanged,
    onRecorderStatus: options.onRecorderStatus
  })

  async function dispose(): Promise<void> {
    await speech.dispose()
    database.close()
  }

  return {
    handlers,
    getSettings: settings.get,
    canRecord: () => models.pathFor(settings.get().speechModel) !== null,
    cancelSessions: sessions.cancelAll,
    dispose
  }
}
