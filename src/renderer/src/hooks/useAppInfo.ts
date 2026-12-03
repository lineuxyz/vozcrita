import { useEffect } from 'react'
import type { AppInfo } from '@shared/api'
import { useLoad } from './useLoad'

export interface AppInfoStore {
  /** Null until the app core has answered. */
  readonly info: AppInfo | null
  readonly hasFailed: boolean
  retry(): void
}

const readInfo = (): Promise<AppInfo> => window.vozcrita.app.info()

/** What the interface needs to know about the app it runs in: the system and the version. */
export function useAppInfo(): AppInfoStore {
  const { load, retry } = useLoad(readInfo)
  const info = load.status === 'ready' ? load.value : null
  const platform = info?.platform

  // The stylesheet leaves room for the window controls according to the system.
  useEffect(() => {
    if (!platform) return
    const root = document.documentElement
    root.dataset.platform = platform
    return () => {
      delete root.dataset.platform
    }
  }, [platform])

  return { info, hasFailed: load.status === 'failed', retry }
}
