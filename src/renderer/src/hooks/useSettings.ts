import { useCallback } from 'react'
import type { Settings, SettingsPatch } from '@shared/settings'
import { useLoad } from './useLoad'

export interface SettingsStore {
  /** Null until the first read from disk finishes. */
  readonly settings: Settings | null
  /** True when the settings could not be read; `retry` reads them again. */
  readonly hasFailed: boolean
  retry(): void
  /** Saves a change; resolves to false when it could not be saved. */
  update(patch: SettingsPatch): Promise<boolean>
}

const readSettings = (): Promise<Settings> => window.vozcrita.settings.get()

export function useSettings(): SettingsStore {
  const { load, retry, set } = useLoad(readSettings)

  const update = useCallback(
    async (patch: SettingsPatch): Promise<boolean> => {
      try {
        set(await window.vozcrita.settings.update(patch))
        return true
      } catch {
        // The caller shows the failure next to the control that was changed.
        return false
      }
    },
    [set]
  )

  return {
    settings: load.status === 'ready' ? load.value : null,
    hasFailed: load.status === 'failed',
    retry,
    update
  }
}
