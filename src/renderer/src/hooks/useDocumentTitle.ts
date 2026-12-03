import { useEffect } from 'react'
import { strings } from '../strings'

/**
 * Names the window after the page on show, which is what a screen reader and
 * the system's window list read out. Null is the home screen: the app's name alone.
 */
export function useDocumentTitle(page: string | null): void {
  useEffect(() => {
    document.title = strings.windowTitle(page)
    return () => {
      document.title = strings.windowTitle(null)
    }
  }, [page])
}
