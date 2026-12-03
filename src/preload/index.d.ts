import type { VozcritaApi } from '@shared/api'

declare global {
  interface Window {
    /** The app core, as exposed to the interface by the preload script. */
    readonly vozcrita: VozcritaApi
  }
}
