import { useCallback, useEffect, useState } from 'react'
import type { Transcript } from '@shared/types'
import { errorCode } from '../lib/errors'

export type TranscriptLoad =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly transcript: Transcript }
  | { readonly status: 'missing' }
  | { readonly status: 'failed' }

export interface TranscriptStore {
  readonly load: TranscriptLoad
  readonly isPolishing: boolean
  /** Code of the failure of the latest formatting attempt, if it failed. */
  readonly polishError: string | null
  /** Resolves to false when the new title was not saved; the saved one still stands. */
  rename(title: string): Promise<boolean>
  /** Runs the language model over the saved transcript again. */
  polish(): Promise<void>
  /** Resolves to true once the transcript is gone. */
  remove(): Promise<boolean>
}

/** One saved transcript and the things that can be done to it. */
export function useTranscript(id: string, onChanged: () => void): TranscriptStore {
  const [load, setLoad] = useState<TranscriptLoad>({ status: 'loading' })
  const [isPolishing, setIsPolishing] = useState(false)
  const [polishError, setPolishError] = useState<string | null>(null)
  const api = window.vozcrita.transcripts

  useEffect(() => {
    let isActive = true
    api.get(id).then(
      (transcript) => {
        if (isActive) setLoad(transcript ? { status: 'ready', transcript } : { status: 'missing' })
      },
      () => {
        if (isActive) setLoad({ status: 'failed' })
      }
    )
    return () => {
      isActive = false
    }
  }, [api, id])

  const rename = useCallback(
    async (title: string): Promise<boolean> => {
      try {
        const transcript = await api.update(id, { title })
        if (transcript) setLoad({ status: 'ready', transcript })
        onChanged()
        return transcript !== null
      } catch {
        // The caller puts the saved title back on screen, which is all there is to say.
        return false
      }
    },
    [api, id, onChanged]
  )

  const polish = useCallback(async (): Promise<void> => {
    setIsPolishing(true)
    setPolishError(null)
    try {
      const result = await api.polish(id)
      if (result.transcript) setLoad({ status: 'ready', transcript: result.transcript })
      setPolishError(result.polishError)
      onChanged()
    } catch (error: unknown) {
      setPolishError(errorCode(error))
    } finally {
      setIsPolishing(false)
    }
  }, [api, id, onChanged])

  const remove = useCallback(async (): Promise<boolean> => {
    try {
      await api.remove(id)
      onChanged()
      return true
    } catch {
      // Nothing was deleted; the transcript stays on screen.
      return false
    }
  }, [api, id, onChanged])

  return { load, isPolishing, polishError, rename, polish, remove }
}
