import { useCallback, useEffect, useState } from 'react'
import type { TranscriptSummary } from '@shared/types'

const SEARCH_DELAY_MS = 180

export interface HistoryState {
  readonly status: 'loading' | 'ready' | 'failed'
  readonly items: readonly TranscriptSummary[]
  /** When the list was last read; "today" and "yesterday" are counted from it. */
  readonly loadedAt: number
}

export interface HistoryStore {
  readonly state: HistoryState
  readonly query: string
  setQuery(query: string): void
  /** Reads the list again, after something was saved, renamed or deleted. */
  refresh(): void
}

/** The saved transcripts, newest first, filtered by the search box. */
export function useHistory(): HistoryStore {
  const [query, setQuery] = useState('')
  const [revision, setRevision] = useState(0)
  const [state, setState] = useState<HistoryState>({ status: 'loading', items: [], loadedAt: 0 })

  useEffect(() => {
    let isActive = true
    const trimmed = query.trim()
    // Typing waits a moment before searching; everything else reads at once.
    const timer = setTimeout(
      () => {
        window.vozcrita.transcripts.list(trimmed ? { query: trimmed } : undefined).then(
          (items) => {
            if (isActive) setState({ status: 'ready', items, loadedAt: Date.now() })
          },
          () => {
            if (isActive) setState((previous) => ({ ...previous, status: 'failed' }))
          }
        )
      },
      trimmed ? SEARCH_DELAY_MS : 0
    )
    return () => {
      isActive = false
      clearTimeout(timer)
    }
  }, [query, revision])

  const refresh = useCallback(() => setRevision((current) => current + 1), [])

  return { state, query, setQuery, refresh }
}
