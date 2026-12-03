import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { CHANNELS, EVENTS, type IpcResult, type Unsubscribe, type VozcritaApi } from '@shared/api'

/**
 * The only bridge between the interface and the app core. The interface gets
 * the functions below and nothing else: no Node, no Electron, no raw IPC.
 */

async function request<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>
  if (result.success) return result.data
  // Only an error's message survives the hop from this isolated script into the
  // page, so the code travels at the front of it (see `errorCode` in the interface).
  throw new Error(`${result.error.code}: ${result.error.message}`)
}

function subscribe<T>(channel: string, listener: (payload: T) => void): Unsubscribe {
  const handler = (_event: IpcRendererEvent, payload: T): void => listener(payload)
  ipcRenderer.on(channel, handler)
  return () => {
    ipcRenderer.removeListener(channel, handler)
  }
}

const api: VozcritaApi = {
  transcripts: {
    list: (options) => request(CHANNELS.transcriptsList, options),
    get: (id) => request(CHANNELS.transcriptsGet, id),
    update: (id, patch) => request(CHANNELS.transcriptsUpdate, id, patch),
    remove: (id) => request(CHANNELS.transcriptsRemove, id),
    polish: (id) => request(CHANNELS.transcriptsPolish, id)
  },
  settings: {
    get: () => request(CHANNELS.settingsGet),
    update: (patch) => request(CHANNELS.settingsUpdate, patch)
  },
  apiKey: {
    status: () => request(CHANNELS.apiKeyStatus),
    save: (key) => request(CHANNELS.apiKeySave, key),
    clear: () => request(CHANNELS.apiKeyClear)
  },
  speech: {
    status: () => request(CHANNELS.speechStatus),
    download: () => request(CHANNELS.speechDownload),
    onStatus: (listener) => subscribe(EVENTS.speechStatus, listener)
  },
  session: {
    start: (kind) => request(CHANNELS.sessionStart, kind),
    pushAudio: (sessionId, chunk) => request(CHANNELS.sessionPushAudio, sessionId, chunk),
    finish: (sessionId, durationMs) => request(CHANNELS.sessionFinish, sessionId, durationMs),
    cancel: (sessionId) => request(CHANNELS.sessionCancel, sessionId),
    onEvent: (listener) => subscribe(EVENTS.session, listener)
  },
  meeting: {
    onDetected: (listener) => subscribe(EVENTS.meetingDetected, listener),
    onEnded: (listener) => subscribe(EVENTS.meetingEnded, () => listener())
  },
  app: {
    info: () => request(CHANNELS.appInfo),
    copyText: (text) => request(CHANNELS.appCopyText, text),
    onCommand: (listener) => subscribe(EVENTS.command, listener),
    reportRecorder: (status) => request(CHANNELS.appReportRecorder, status)
  }
}

contextBridge.exposeInMainWorld('vozcrita', api)
