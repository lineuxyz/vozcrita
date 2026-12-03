import {
  DEFAULT_SETTINGS,
  settingsPatchSchema,
  settingsSchema,
  storedSettingsSchema,
  type Settings,
  type SettingsPatch
} from '@shared/settings'
import type { AppDatabase } from './database'

const SETTINGS_KEY = 'settings'

export interface SettingsRepository {
  get(): Settings
  update(patch: SettingsPatch): Settings
}

function parseStored(valueJson: string | undefined): Settings {
  if (valueJson === undefined) return DEFAULT_SETTINGS
  try {
    const parsed = storedSettingsSchema.safeParse(JSON.parse(valueJson))
    return parsed.success ? parsed.data : DEFAULT_SETTINGS
  } catch {
    // The stored JSON is unreadable; defaults keep the app usable and the next save repairs it.
    return DEFAULT_SETTINGS
  }
}

export function createSettingsRepository(database: AppDatabase): SettingsRepository {
  const select = database.prepare('SELECT value_json FROM settings WHERE key = ?')
  const upsert = database.prepare(`
    INSERT INTO settings (key, value_json) VALUES (?, ?)
    ON CONFLICT (key) DO UPDATE SET value_json = excluded.value_json
  `)

  function get(): Settings {
    const row = select.get(SETTINGS_KEY) as { value_json: string } | undefined
    return parseStored(row?.value_json)
  }

  function update(patch: SettingsPatch): Settings {
    // A setting named without a value is not a change to it.
    const changes = Object.fromEntries(
      Object.entries(settingsPatchSchema.parse(patch)).filter(([, value]) => value !== undefined)
    )
    const next = settingsSchema.parse({ ...get(), ...changes })
    upsert.run(SETTINGS_KEY, JSON.stringify(next))
    return next
  }

  return { get, update }
}
