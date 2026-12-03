import { useCallback, useEffect, useState } from 'react'
import type { SpeechModelStatus } from '@shared/api'

export interface SpeechModelStore {
  /** Null until the first status arrives. */
  readonly status: SpeechModelStatus | null
  download(): void
}

/** Follows the speech model chosen in the settings: whether it is on disk, and its download. */
export function useSpeechModel(modelId: string | null): SpeechModelStore {
  const [status, setStatus] = useState<SpeechModelStatus | null>(null)

  useEffect(() => {
    if (!modelId) return
    let isActive = true
    const keep = (next: SpeechModelStatus): void => {
      if (isActive && next.id === modelId) setStatus(next)
    }
    const unsubscribe = window.vozcrita.speech.onStatus(keep)
    window.vozcrita.speech.status().then(keep, () => {
      // The app core has logged why. The status stays unknown, which the screens
      // show as "not ready", until the next status event corrects it.
    })
    return () => {
      isActive = false
      unsubscribe()
    }
  }, [modelId])

  const download = useCallback(() => {
    // Progress and failure both arrive through `onStatus`, so the promise adds nothing.
    window.vozcrita.speech.download().catch(() => undefined)
  }, [])

  return { status: status?.id === modelId ? status : null, download }
}
