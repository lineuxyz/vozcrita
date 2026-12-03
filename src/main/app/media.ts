import { systemPreferences, type Session, type WebContents } from 'electron'
import type { TrustCheck } from '../ipc/trust'
import type { Logger } from './logger'

/** The only browser permissions the interface needs: the microphone and system audio. */
const ALLOWED_PERMISSIONS: ReadonlySet<string> = new Set(['media', 'display-capture'])

export interface MediaOptions {
  readonly isTrusted: TrustCheck
  readonly logger: Logger
}

interface RequestingFrame {
  readonly isMainFrame: boolean
}

/** The interface is a single page with no frames inside it, so only its top frame may ask. */
function isOurInterface(
  webContents: WebContents | null,
  frame: RequestingFrame,
  isTrusted: TrustCheck
): boolean {
  return webContents !== null && frame.isMainFrame && isTrusted(webContents.getURL())
}

/** The app listens; it never looks. A request that includes the camera is refused whole. */
function wantsCamera(details: object): boolean {
  if ('mediaType' in details && details.mediaType === 'video') return true
  return (
    'mediaTypes' in details &&
    Array.isArray(details.mediaTypes) &&
    details.mediaTypes.includes('video')
  )
}

/** On macOS the system asks the person once; elsewhere the browser permission is enough. */
async function requestMicrophone(): Promise<boolean> {
  if (process.platform !== 'darwin') return true
  return systemPreferences.askForMediaAccess('microphone')
}

/**
 * Grants the microphone and system audio to the app's own interface and to
 * nothing else, and answers its request for "screen sharing" with the sound
 * the computer is playing.
 */
export function configureMedia(session: Session, options: MediaOptions): void {
  const { isTrusted, logger } = options

  session.setPermissionCheckHandler(
    (webContents, permission, _requestingOrigin, details) =>
      ALLOWED_PERMISSIONS.has(permission) &&
      isOurInterface(webContents, details, isTrusted) &&
      !(permission === 'media' && wantsCamera(details))
  )

  session.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const isAllowed =
      ALLOWED_PERMISSIONS.has(permission) &&
      isOurInterface(webContents, details, isTrusted) &&
      !(permission === 'media' && wantsCamera(details))
    if (!isAllowed) {
      callback(false)
      return
    }
    if (permission !== 'media') {
      callback(true)
      return
    }
    requestMicrophone().then(callback, (error: unknown) => {
      logger.error('Could not ask for microphone access', error)
      callback(false)
    })
  })

  // Meetings need the other side of the call, which is whatever the computer is
  // playing. The interface asks for a "display" and drops the picture: handing
  // it its own frame as the video means no screen is ever captured.
  session.setDisplayMediaRequestHandler((request, callback) => {
    if (!request.frame || !isTrusted(request.frame.url)) {
      callback({})
      return
    }
    callback({ video: request.frame, audio: 'loopback' })
  })
}
