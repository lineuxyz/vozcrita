import { pathToFileURL } from 'node:url'

export interface TrustOptions {
  /** Address of the Vite dev server while developing, otherwise null. */
  readonly devServerUrl: string | null
  /** Absolute path of the interface's index.html inside the built app. */
  readonly rendererFile: string
}

export type TrustCheck = (url: string) => boolean

function parse(url: string): URL | null {
  try {
    return new URL(url)
  } catch {
    // Not a URL at all, so certainly not our interface.
    return null
  }
}

/**
 * Only the app's own interface may call the core or use the microphone. This
 * decides whether a page is that interface, from its address.
 */
export function createTrustCheck(options: TrustOptions): TrustCheck {
  const devOrigin = options.devServerUrl ? (parse(options.devServerUrl)?.origin ?? null) : null
  const rendererPath = pathToFileURL(options.rendererFile).pathname

  return (url) => {
    const parsed = parse(url)
    if (!parsed) return false
    if (devOrigin) return parsed.origin === devOrigin
    return parsed.protocol === 'file:' && parsed.pathname === rendererPath
  }
}
