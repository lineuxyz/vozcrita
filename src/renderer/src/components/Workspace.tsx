import { useCallback, useEffect, useRef, useState } from 'react'
import type { AppCommand, AppInfo, MeetingSignal } from '@shared/api'
import type { Settings, SettingsPatch } from '@shared/settings'
import { bestText, type TranscriptKind } from '@shared/types'
import { useApiKey } from '../hooks/useApiKey'
import { useHistory } from '../hooks/useHistory'
import { useRecorder, type FinishedRecording } from '../hooks/useRecorder'
import { useSpeechModel } from '../hooks/useSpeechModel'
import { shortcutKeys } from '../lib/shortcut'
import { strings } from '../strings'
import { MeetingBanner } from './MeetingBanner'
import { RecorderView } from './RecorderView'
import { SettingsView } from './SettingsView'
import { Sidebar } from './Sidebar'
import { TranscriptView, type Arrival } from './TranscriptView'

type View =
  | { readonly name: 'home' }
  | { readonly name: 'transcript'; readonly id: string; readonly arrival: Arrival | null }
  | { readonly name: 'settings' }

const HOME: View = { name: 'home' }

type Props = {
  settings: Settings
  info: AppInfo
  /** Saves a change to the settings; resolves to false when it could not be saved. */
  onUpdateSettings: (patch: SettingsPatch) => Promise<boolean>
}

function copyToClipboard(text: string): Promise<boolean> {
  return window.vozcrita.app.copyText(text).then(
    () => true,
    () => false // The transcript page then simply does not claim the text was copied.
  )
}

/** The app once it has what it needs to start: the sidebar and the view beside it. */
export function Workspace({ settings, info, onUpdateSettings }: Props) {
  const apiKey = useApiKey()
  const history = useHistory()
  const speech = useSpeechModel(settings.speechModel)
  const [view, setView] = useState<View>(HOME)
  // Each view takes the focus when the person arrives at it, but not the one the app opens with.
  const [hasNavigated, setHasNavigated] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [call, setCall] = useState<MeetingSignal | null>(null)

  const { copyWhenDone } = settings
  const refreshHistory = history.refresh

  const show = useCallback((next: View): void => {
    setView(next)
    setHasNavigated(true)
  }, [])

  const handleFinished = useCallback(
    async ({ kind, result, wasMicLost }: FinishedRecording): Promise<void> => {
      refreshHistory()
      const { transcript } = result
      if (!transcript) {
        setNotice(strings.recorder.nothingHeard)
        show(HOME)
        return
      }
      const wasCopied =
        kind === 'dictation' && copyWhenDone && (await copyToClipboard(bestText(transcript)))
      const arrival: Arrival = {
        polishError: result.polishError,
        wasCopied,
        failedChunks: result.failedChunks,
        wasMicLost
      }
      show({ name: 'transcript', id: transcript.id, arrival })
    },
    [copyWhenDone, refreshHistory, show]
  )

  const recorder = useRecorder(handleFinished)
  const { phase, kind: recordingKind } = recorder.state
  const isRecording = phase !== 'idle'
  const isInSession = phase === 'recording' || phase === 'paused'
  const canRecord = phase === 'idle' && speech.status?.state === 'ready'

  function beginRecording(kind: TranscriptKind): void {
    show(HOME)
    if (!canRecord) return
    setNotice(null)
    setCall(null)
    recorder.start(kind)
  }

  /** What the tray, the menu and the global shortcut can ask for. */
  const commands: Readonly<Record<AppCommand, () => void>> = {
    'toggle-dictation': () => {
      if (phase === 'idle') beginRecording('dictation')
      else if (isInSession && recordingKind === 'dictation') recorder.stop()
    },
    'start-meeting': () => {
      if (phase === 'idle') beginRecording('meeting')
    },
    'toggle-pause': () => recorder.togglePause(),
    'stop-recording': () => {
      if (isInSession) recorder.stop()
    },
    'open-settings': () => show({ name: 'settings' })
  }

  // A command always acts on the latest state, whatever render subscribed to it.
  const runCommand = useRef<(command: AppCommand) => void>(() => undefined)
  useEffect(() => {
    runCommand.current = (command) => commands[command]()
  })

  // The tray shows what the recorder is doing, so the app core is told of every change.
  useEffect(() => {
    window.vozcrita.app.reportRecorder({ phase, kind: recordingKind }).catch(
      () => undefined // The tray then keeps its last label; the window still shows the truth.
    )
  }, [phase, recordingKind])

  useEffect(() => {
    const unsubscribe = [
      window.vozcrita.app.onCommand((command) => runCommand.current(command)),
      window.vozcrita.meeting.onDetected(setCall),
      window.vozcrita.meeting.onEnded(() => setCall(null))
    ]
    return () => unsubscribe.forEach((stop) => stop())
  }, [])

  const shortcut = shortcutKeys(settings.dictationShortcut, info.platform)
  const openSettings = (): void => show({ name: 'settings' })

  return (
    <div className="flex h-screen">
      <Sidebar
        history={history}
        selectedId={view.name === 'transcript' ? view.id : null}
        isSettingsOpen={view.name === 'settings'}
        canRecord={canRecord}
        isRecording={isRecording}
        isLive={phase === 'recording'}
        shortcutKeys={shortcut}
        hasWordmark={info.platform === 'darwin'}
        onNewDictation={() => beginRecording('dictation')}
        onRecordMeeting={() => beginRecording('meeting')}
        onSelect={(id) => show({ name: 'transcript', id, arrival: null })}
        onOpenSettings={openSettings}
      />

      <main className="flex min-w-0 flex-1 flex-col">
        {call && !isRecording && (
          <MeetingBanner
            appName={call.appName}
            canRecord={canRecord}
            onRecord={() => beginRecording('meeting')}
            onDismiss={() => setCall(null)}
          />
        )}

        {view.name === 'home' && (
          <RecorderView
            recorder={recorder}
            model={speech.status}
            shortcutKeys={shortcut}
            hasKeyHint={settings.polishEnabled && apiKey.status?.present === false}
            notice={notice}
            isFocusedOnArrival={hasNavigated}
            onDownloadModel={speech.download}
            onStartDictation={() => beginRecording('dictation')}
            onOpenSettings={openSettings}
          />
        )}
        {view.name === 'transcript' && (
          <TranscriptView
            key={view.id}
            transcriptId={view.id}
            arrival={view.arrival}
            onChanged={refreshHistory}
            onRemoved={() => show(HOME)}
            onOpenSettings={openSettings}
          />
        )}
        {view.name === 'settings' && (
          <SettingsView
            settings={settings}
            info={info}
            apiKey={apiKey}
            modelStatus={speech.status}
            onUpdate={onUpdateSettings}
            onDownloadModel={speech.download}
          />
        )}
      </main>
    </div>
  )
}
