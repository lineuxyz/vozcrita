import { z } from 'zod'

/** User preferences, validated on every read from disk and every write from the UI. */

export const POLISH_MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', hint: 'Melhor qualidade de texto' },
  {
    id: 'claude-sonnet-5-5',
    label: 'Claude Sonnet 5.5',
    hint: 'Equilíbrio entre qualidade e velocidade'
  },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', hint: 'Mais rápido e mais barato' }
] as const

export const SPEECH_LANGUAGES = [
  { code: 'auto', label: 'Detectar automaticamente' },
  { code: 'pt', label: 'Português' },
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' }
] as const

/** Local speech models the person can choose from; the files are fetched on first use. */
export const SPEECH_MODEL_CATALOG = [
  {
    id: 'large-v3-turbo-q5',
    label: 'Large v3 Turbo',
    hint: 'Melhor qualidade. Recomendado em Macs com Apple Silicon.',
    sizeBytes: 574_041_195
  },
  {
    id: 'small-q8',
    label: 'Small',
    hint: 'Equilíbrio para computadores sem placa de vídeo dedicada.',
    sizeBytes: 264_464_607
  },
  {
    id: 'base-q8',
    label: 'Base',
    hint: 'O mais rápido e o menos preciso.',
    sizeBytes: 81_768_585
  }
] as const

export type SpeechModelId = (typeof SPEECH_MODEL_CATALOG)[number]['id']

export const polishStyleSchema = z.enum(['clean', 'faithful'])
export const themeSchema = z.enum(['system', 'light', 'dark'])

const polishModelIds = POLISH_MODELS.map((model) => model.id)
const languageCodes = SPEECH_LANGUAGES.map((language) => language.code)
const speechModelIds = SPEECH_MODEL_CATALOG.map((model) => model.id)

/**
 * A system-wide shortcut: one key (a letter, a digit, space or a function key)
 * held with Command, Control, Alt or the Windows key, optionally with Shift.
 * A bare key would be taken away from every other program.
 */
const SHORTCUT_PATTERN =
  /^(?=.*(?:CommandOrControl|Command|Control|Super|Alt)\+)(?:(?:CommandOrControl|Command|Control|Super|Alt|Shift)\+)+(?:[A-Z0-9]|Space|F(?:[1-9]|1[0-9]|2[0-4]))$/

/** The shape of each setting, without defaults. */
const settingFields = {
  /** Language spoken; `auto` lets the speech model detect it. */
  language: z.enum(languageCodes),
  /** Identifier of the local speech model, from the model catalog. */
  speechModel: z.enum(speechModelIds),
  /** Rewrite the raw transcript with Claude when an API key is available. */
  polishEnabled: z.boolean(),
  polishStyle: polishStyleSchema,
  polishModel: z.enum(polishModelIds),
  /** Global shortcut that starts and stops dictation, in Electron accelerator syntax. */
  dictationShortcut: z.string().max(60).regex(SHORTCUT_PATTERN),
  /** Put the finished text on the clipboard as soon as it is ready. */
  copyWhenDone: z.boolean(),
  /** Offer to record when a call is detected on this computer. */
  meetingDetection: z.boolean(),
  theme: themeSchema
}

const DEFAULTS = {
  language: 'auto',
  speechModel: 'large-v3-turbo-q5',
  polishEnabled: true,
  polishStyle: 'clean',
  polishModel: 'claude-opus-5-5',
  dictationShortcut: 'CommandOrControl+Shift+Space',
  copyWhenDone: true,
  meetingDetection: true,
  theme: 'system'
} as const

export const settingsSchema = z.object({
  language: settingFields.language.default(DEFAULTS.language),
  speechModel: settingFields.speechModel.default(DEFAULTS.speechModel),
  polishEnabled: settingFields.polishEnabled.default(DEFAULTS.polishEnabled),
  polishStyle: settingFields.polishStyle.default(DEFAULTS.polishStyle),
  polishModel: settingFields.polishModel.default(DEFAULTS.polishModel),
  dictationShortcut: settingFields.dictationShortcut.default(DEFAULTS.dictationShortcut),
  copyWhenDone: settingFields.copyWhenDone.default(DEFAULTS.copyWhenDone),
  meetingDetection: settingFields.meetingDetection.default(DEFAULTS.meetingDetection),
  theme: settingFields.theme.default(DEFAULTS.theme)
})

/**
 * For reading what was saved by this or another version of the app: a value
 * that is missing or no longer valid becomes its default, instead of throwing
 * away every other setting with it.
 */
export const storedSettingsSchema = z.object({
  language: settingFields.language.catch(DEFAULTS.language),
  speechModel: settingFields.speechModel.catch(DEFAULTS.speechModel),
  polishEnabled: settingFields.polishEnabled.catch(DEFAULTS.polishEnabled),
  polishStyle: settingFields.polishStyle.catch(DEFAULTS.polishStyle),
  polishModel: settingFields.polishModel.catch(DEFAULTS.polishModel),
  dictationShortcut: settingFields.dictationShortcut.catch(DEFAULTS.dictationShortcut),
  copyWhenDone: settingFields.copyWhenDone.catch(DEFAULTS.copyWhenDone),
  meetingDetection: settingFields.meetingDetection.catch(DEFAULTS.meetingDetection),
  theme: settingFields.theme.catch(DEFAULTS.theme)
})

/**
 * A change to some settings. Built from the fields without defaults: a patch
 * that filled in defaults would reset every setting it does not mention.
 */
export const settingsPatchSchema = z.object(settingFields).partial()

export type Settings = z.infer<typeof settingsSchema>
export type SettingsPatch = z.infer<typeof settingsPatchSchema>
export type PolishStyle = z.infer<typeof polishStyleSchema>
export type PolishModelId = Settings['polishModel']
export type Theme = z.infer<typeof themeSchema>

export const DEFAULT_SETTINGS: Settings = settingsSchema.parse({})
