import { useCallback, useEffect, useState } from 'react'

export type Load<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly value: T }
  | { readonly status: 'failed' }

export interface LoadStore<T> {
  readonly load: Load<T>
  /** Reads again. A failure stays on screen until the new read answers. */
  retry(): void
  /** Replaces the value in hand, after a change to it was saved. */
  set(value: T): void
}

/**
 * Reads something the app cannot start without from the app core, and says so
 * when the read fails instead of waiting forever. `read` must be the same
 * function on every render.
 */
export function useLoad<T>(read: () => Promise<T>): LoadStore<T> {
  const [load, setLoad] = useState<Load<T>>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let isActive = true
    read().then(
      (value) => {
        if (isActive) setLoad({ status: 'ready', value })
      },
      () => {
        if (isActive) setLoad({ status: 'failed' })
      }
    )
    return () => {
      isActive = false
    }
  }, [read, attempt])

  const retry = useCallback((): void => setAttempt((current) => current + 1), [])
  const set = useCallback((value: T): void => setLoad({ status: 'ready', value }), [])

  return { load, retry, set }
}
