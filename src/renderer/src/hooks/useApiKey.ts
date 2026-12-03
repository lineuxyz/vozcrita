import { useCallback, useEffect, useState } from 'react'
import type { ApiKeyStatus } from '@shared/api'

export interface ApiKeyStore {
  /** Null until the first read finishes. */
  readonly status: ApiKeyStatus | null
  /** Resolves to false when the key was refused (wrong format, or no way to encrypt it). */
  save(key: string): Promise<boolean>
  clear(): Promise<void>
}

export function useApiKey(): ApiKeyStore {
  const [status, setStatus] = useState<ApiKeyStatus | null>(null)

  useEffect(() => {
    let isActive = true
    window.vozcrita.apiKey.status().then(
      (loaded) => {
        if (isActive) setStatus(loaded)
      },
      () => {
        if (isActive) setStatus({ present: false, hint: null })
      }
    )
    return () => {
      isActive = false
    }
  }, [])

  const save = useCallback(async (key: string): Promise<boolean> => {
    try {
      setStatus(await window.vozcrita.apiKey.save(key.trim()))
      return true
    } catch {
      // The settings screen explains what a valid key looks like.
      return false
    }
  }, [])

  const clear = useCallback(async (): Promise<void> => {
    try {
      setStatus(await window.vozcrita.apiKey.clear())
    } catch {
      // Nothing was removed; the screen keeps showing the key as saved.
    }
  }, [])

  return { status, save, clear }
}
