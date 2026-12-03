import { z } from 'zod'
import { CHANNELS, RECORDER_PHASES, type AppInfo, type RecorderStatus } from '@shared/api'
import {
  audioSourceSchema,
  listOptionsSchema,
  transcriptKindSchema,
  transcriptPatchSchema
} from '@shared/schemas'
import { SAMPLE_RATE_HZ } from '@shared/session'
import { settingsPatchSchema, type Settings } from '@shared/settings'
import type { SessionManager } from '../session/session-manager'
import type { Repolish } from '../session/repolish'
import type { ModelStore } from '../speech/model-store'
import { SpeechError } from '../speech/whisper-engine'
import type { ApiKeyVault } from '../storage/api-key-vault'
import type { SettingsRepository } from '../storage/settings-repository'
import type { TranscriptRepository } from '../storage/transcript-repository'

export interface HandlerServices {
  readonly transcripts: TranscriptRepository
  readonly settings: SettingsRepository
  readonly vault: ApiKeyVault
  readonly models: ModelStore
  readonly sessions: SessionManager
  readonly repolish: Repolish
  readonly copyText: (text: string) => Promise<void>
  readonly appInfo: () => AppInfo
  /**
   * Called after every settings change, so the shortcut, theme and detection
   * follow. Answers false when the system refused the change (the shortcut is
   * taken by another app, for example).
   */
  readonly onSettingsChanged: (settings: Settings) => boolean
  /** Called whenever the interface says where its recording stands, for the tray. */
  readonly onRecorderStatus: (status: RecorderStatus) => void
}

export type ChannelName = (typeof CHANNELS)[keyof typeof CHANNELS]
export type Handler = (...args: unknown[]) => unknown
export type Handlers = Readonly<Record<ChannelName, Handler>>

/** The voice detector cuts speech at 25 s; anything far beyond that is not one of its chunks. */
const MAX_CHUNK_SECONDS = 40
const MAX_CHUNK_SAMPLES = SAMPLE_RATE_HZ * MAX_CHUNK_SECONDS
const MAX_ID_LENGTH = 100
const MAX_COPIED_CHARACTERS = 2_000_000
const MAX_KEY_LENGTH = 500

const idSchema = z.string().min(1).max(MAX_ID_LENGTH)
const copiedTextSchema = z.string().max(MAX_COPIED_CHARACTERS)
const apiKeySchema = z.string().max(MAX_KEY_LENGTH)
const durationSchema = z.number().int().nonnegative()
const recorderStatusSchema = z.object({
  phase: z.enum(RECORDER_PHASES),
  kind: transcriptKindSchema.nullable()
})

const audioChunkSchema = z.object({
  source: audioSourceSchema,
  startMs: z.number().nonnegative(),
  samples: z
    .instanceof(Float32Array)
    .refine((samples) => samples.length > 0 && samples.length <= MAX_CHUNK_SAMPLES)
    .refine((samples) => samples.every(Number.isFinite), 'Audio samples must be finite numbers')
})

/**
 * One function per channel. Everything the interface sends is validated here,
 * before it reaches the database, the speech engine or the clipboard.
 */
export function createHandlers(services: HandlerServices): Handlers {
  const { transcripts, settings, vault, models, sessions } = services
  const selectedModel = (): string => settings.get().speechModel

  return {
    [CHANNELS.transcriptsList]: (options) =>
      transcripts.list(listOptionsSchema.optional().parse(options)),
    [CHANNELS.transcriptsGet]: (id) => transcripts.findById(idSchema.parse(id)),
    [CHANNELS.transcriptsUpdate]: (id, patch) =>
      transcripts.update(idSchema.parse(id), transcriptPatchSchema.parse(patch)),
    [CHANNELS.transcriptsRemove]: (id) => transcripts.delete(idSchema.parse(id)),
    [CHANNELS.transcriptsPolish]: (id) => services.repolish(idSchema.parse(id)),

    [CHANNELS.settingsGet]: () => settings.get(),
    [CHANNELS.settingsUpdate]: (patch) => {
      const previous = settings.get()
      const updated = settings.update(settingsPatchSchema.parse(patch))
      if (services.onSettingsChanged(updated)) return updated

      // What is stored must be what is in effect: go back to the settings that worked.
      settings.update(previous)
      services.onSettingsChanged(previous)
      throw new Error('The system refused the new settings')
    },

    [CHANNELS.apiKeyStatus]: () => vault.status(),
    [CHANNELS.apiKeySave]: (key) => vault.save(apiKeySchema.parse(key)),
    [CHANNELS.apiKeyClear]: () => vault.clear(),

    [CHANNELS.speechStatus]: () => models.status(selectedModel()),
    [CHANNELS.speechDownload]: () => models.download(selectedModel()),

    [CHANNELS.sessionStart]: (kind) => {
      const validKind = transcriptKindSchema.parse(kind)
      if (models.pathFor(selectedModel()) === null) {
        throw new SpeechError('model-missing', 'The speech model has not been downloaded')
      }
      return sessions.start(validKind)
    },
    [CHANNELS.sessionPushAudio]: (sessionId, chunk) =>
      sessions.pushAudio(idSchema.parse(sessionId), audioChunkSchema.parse(chunk)),
    [CHANNELS.sessionFinish]: (sessionId, durationMs) =>
      sessions.finish(idSchema.parse(sessionId), { durationMs: durationSchema.parse(durationMs) }),
    [CHANNELS.sessionCancel]: (sessionId) => sessions.cancel(idSchema.parse(sessionId)),

    [CHANNELS.appInfo]: () => services.appInfo(),
    [CHANNELS.appCopyText]: (text) => services.copyText(copiedTextSchema.parse(text)),
    [CHANNELS.appReportRecorder]: (status) =>
      services.onRecorderStatus(recorderStatusSchema.parse(status))
  }
}
