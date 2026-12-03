import { useEffect, useId, useRef, type RefObject } from 'react'
import type { SpeechModelStatus } from '@shared/api'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { useFocusOnMount } from '../hooks/useFocusOnMount'
import type { Recorder } from '../hooks/useRecorder'
import type { RecorderPhase, RecorderState } from '../lib/recorder-state'
import { strings } from '../strings'
import { Button } from './Button'
import { Dialogue } from './Dialogue'
import { Keys } from './Keys'
import { ModelSetup } from './ModelSetup'
import { Notice } from './Notice'
import { RecorderDock } from './RecorderDock'

type Props = {
  recorder: Recorder
  /** Null while the model's status is still being read. */
  model: SpeechModelStatus | null
  shortcutKeys: readonly string[]
  /** True when formatting is on but there is no API key to do it with. */
  hasKeyHint: boolean
  /** Something to tell the person about the recording that just ended. */
  notice: string | null
  /** False when the app opens on this view: launching must not move the focus past the sidebar. */
  isFocusedOnArrival: boolean
  onDownloadModel: () => void
  onStartDictation: () => void
  onOpenSettings: () => void
}

/** What the recorder is doing, in a few words. Empty while there is nothing true to say. */
function statusLine(state: RecorderState, isModelReady: boolean): string {
  const isMeeting = state.kind === 'meeting'
  const { recorder } = strings
  if (state.phase === 'starting') return recorder.starting
  if (state.phase === 'finishing') return strings.stages[state.stage ?? 'transcribing']
  if (state.phase === 'recording') {
    return isMeeting ? recorder.recordingMeeting : recorder.recordingDictation
  }
  if (state.phase === 'paused') return isMeeting ? recorder.pausedMeeting : recorder.pausedDictation
  return isModelReady ? recorder.ready : ''
}

/** True when the focus is on nothing, as after the focused control left the page or was disabled. */
function isFocusLost(): boolean {
  const focused = document.activeElement
  return focused === null || focused === document.body || focused.matches(':disabled')
}

/**
 * Each phase of a recording swaps the dock's buttons, and the one that was
 * pressed goes away with the swap. This keeps the keyboard on the control that
 * matters next: "stop" while recording, "start" again after a discard, and the
 * view's heading while the recording is being saved and there is nothing to press.
 * A pause swaps nothing, so the focus stays on the button that was pressed.
 */
function usePhaseFocus(
  phase: RecorderPhase,
  heading: RefObject<HTMLElement | null>,
  startButton: RefObject<HTMLElement | null>,
  stopButton: RefObject<HTMLElement | null>
): void {
  const previous = useRef(phase)

  useEffect(() => {
    const from = previous.current
    if (from === phase) return
    previous.current = phase
    if (phase === 'paused' || (from === 'paused' && phase === 'recording')) return
    if (phase === 'recording') {
      stopButton.current?.focus()
      return
    }
    // Once the recording is over, focus the person has put elsewhere is left where it is.
    if (!isFocusLost()) return
    if (phase === 'idle') startButton.current?.focus()
    if (phase === 'finishing') heading.current?.focus()
  }, [phase, heading, startButton, stopButton])
}

type SheetProps = Pick<Props, 'shortcutKeys' | 'hasKeyHint' | 'notice' | 'onOpenSettings'> & {
  state: RecorderState
  onDismissFailure: () => void
}

/** The page the words land on: an invitation while idle, the live text while recording. */
function Sheet({
  state,
  shortcutKeys,
  hasKeyHint,
  notice,
  onDismissFailure,
  onOpenSettings
}: SheetProps) {
  const isIdle = state.phase === 'idle'
  const hasText = state.segments.length > 0

  return (
    <div className="flex flex-col gap-5">
      {state.failure && (
        <Notice
          tone="problem"
          action={
            <Button variant="quiet" onClick={onDismissFailure}>
              {strings.recorder.dismiss}
            </Button>
          }
        >
          {strings.failure(state.failure)}
        </Notice>
      )}
      {isIdle && notice && <Notice>{notice}</Notice>}
      {state.systemAudio === 'unavailable' && <Notice>{strings.recorder.micOnly}</Notice>}
      {state.failedChunks > 0 && (
        <Notice tone="problem">{strings.recorder.failedChunks(state.failedChunks)}</Notice>
      )}

      {state.kind === 'meeting' && hasText ? (
        <Dialogue segments={state.segments} />
      ) : (
        // Each piece of speech is its own node, so a screen reader says only what is new.
        <p
          className={`spoken ${hasText ? 'text-ink' : 'text-muted'}`}
          aria-live="polite"
          aria-relevant="additions"
        >
          {state.segments.map((segment) => (
            <span key={`${segment.source}-${segment.startMs}`}>{segment.text} </span>
          ))}
          {!hasText && (isIdle ? strings.recorder.idleDictation : strings.recorder.listening)}
        </p>
      )}

      {state.phase === 'paused' && (
        <p className="text-meta text-pretty text-muted">{strings.recorder.pausedBody}</p>
      )}
      {isIdle && (
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-meta text-muted">
          {strings.recorder.idleHintBefore} <Keys keys={shortcutKeys} />{' '}
          {strings.recorder.idleHintAfter}
        </p>
      )}
      {isIdle && hasKeyHint && (
        <p className="text-meta text-pretty text-muted">
          {strings.recorder.noKey}{' '}
          <button type="button" onClick={onOpenSettings} className="min-h-8 text-ink underline">
            {strings.recorder.addKey}
          </button>
        </p>
      )}
    </div>
  )
}

/** The home screen: the page the words land on, and the recorder under it. */
export function RecorderView({
  recorder,
  model,
  shortcutKeys,
  hasKeyHint,
  notice,
  isFocusedOnArrival,
  onDownloadModel,
  onStartDictation,
  onOpenSettings
}: Props) {
  const { state } = recorder
  const isModelReady = model?.state === 'ready'
  const isSetupShown = model !== null && !isModelReady && state.phase === 'idle'
  const title =
    state.kind === 'meeting' ? strings.recorder.newMeeting : strings.sidebar.newDictation
  const titleId = useId()
  const sheetEnd = useRef<HTMLDivElement>(null)
  const heading = useFocusOnMount<HTMLHeadingElement>(isFocusedOnArrival)
  const startButton = useRef<HTMLButtonElement>(null)
  const stopButton = useRef<HTMLButtonElement>(null)

  useDocumentTitle(null)
  usePhaseFocus(state.phase, heading, startButton, stopButton)

  function dismissFailure(): void {
    recorder.dismissFailure()
    // The button that was pressed leaves with the notice; trying again is what comes next.
    const next = startButton.current?.disabled ? heading.current : startButton.current
    next?.focus()
  }

  // Keeps the newest words in view while the text grows.
  useEffect(() => {
    sheetEnd.current?.scrollIntoView({ block: 'end' })
  }, [state.segments.length])

  return (
    <section aria-labelledby={titleId} className="flex h-full min-w-0 flex-1 flex-col">
      <header className="drag h-(--titlebar) min-h-6 shrink-0" />

      <div className="min-h-0 flex-1 overflow-y-auto px-(--gutter) [scrollbar-gutter:stable_both-edges]">
        <div className="mx-auto max-w-(--measure) pt-2 pb-12">
          {/* Focused by script alone when the person arrives, so it shows no focus ring. */}
          <h1
            ref={heading}
            id={titleId}
            tabIndex={-1}
            className="text-title font-semibold tracking-[-0.015em] text-ink outline-none"
          >
            {title}
          </h1>
          <p role="status" className="mt-1 min-h-5 pb-7 text-ui text-muted">
            {statusLine(state, isModelReady)}
          </p>

          {isSetupShown ? (
            <ModelSetup
              model={model}
              onDownload={onDownloadModel}
              onChooseAnother={onOpenSettings}
            />
          ) : (
            <Sheet
              state={state}
              shortcutKeys={shortcutKeys}
              hasKeyHint={hasKeyHint}
              notice={notice}
              onDismissFailure={dismissFailure}
              onOpenSettings={onOpenSettings}
            />
          )}
          <div ref={sheetEnd} />
        </div>
      </div>

      <RecorderDock
        recorder={recorder}
        canStart={isModelReady}
        onStartDictation={onStartDictation}
        startButton={startButton}
        stopButton={stopButton}
      />
    </section>
  )
}
