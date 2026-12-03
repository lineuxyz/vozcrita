import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Check, Copy, PenLine, Trash2 } from 'lucide-react'
import type { Transcript } from '@shared/types'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { useFocusOnMount } from '../hooks/useFocusOnMount'
import { useTranscript, type TranscriptStore } from '../hooks/useTranscript'
import { formatDateTime, formatDurationWords } from '../lib/format'
import { notesToText } from '../lib/notes-text'
import { strings } from '../strings'
import { Button } from './Button'
import { Dialogue } from './Dialogue'
import { MeetingNotesPanel } from './MeetingNotesPanel'
import { Notice } from './Notice'
import { Segmented } from './Segmented'

const COPIED_FEEDBACK_MS = 2000
const CONFIRM_WINDOW_MS = 4000
const KEY_FAILURES: ReadonlySet<string> = new Set(['missing-key', 'invalid-key'])
/** A label the toolbar drops in a narrow window, where the button keeps its icon and its name. */
const WIDE_ONLY = 'hidden @2xl:inline'

/** What the recording that produced this transcript has to report, shown once on arrival. */
export type Arrival = {
  readonly polishError: string | null
  readonly wasCopied: boolean
  readonly failedChunks: number
  readonly wasMicLost: boolean
}

type Props = {
  transcriptId: string
  arrival: Arrival | null
  /** Called after the transcript is renamed, formatted or deleted, so lists can refresh. */
  onChanged: () => void
  onRemoved: () => void
  onOpenSettings: () => void
}

/** Which of the two versions of a transcript is on screen. */
type Side = 'refined' | 'original'

function hasRefinement(transcript: Transcript): boolean {
  return transcript.kind === 'meeting'
    ? transcript.notes !== null
    : transcript.polishedText !== null
}

function textToCopy(transcript: Transcript, side: Side): string {
  if (side === 'original' || !hasRefinement(transcript)) return transcript.rawText
  if (transcript.notes) return notesToText(transcript.title, transcript.notes)
  return transcript.polishedText ?? transcript.rawText
}

function polishLabel(transcript: Transcript, isPolishing: boolean): string {
  if (isPolishing) return strings.transcript.polishing
  if (hasRefinement(transcript)) return strings.transcript.polishAgain
  return transcript.kind === 'meeting' ? strings.transcript.writeNotes : strings.transcript.polish
}

type TitleProps = {
  title: string
  /** Resolves to false when the new title could not be saved. */
  onRename: (title: string) => Promise<boolean>
}

/**
 * The title, editable in place. It saves when the field loses focus or Enter is
 * pressed; Escape gives the edit up. Whatever was not saved is taken off the
 * screen, so the field never shows a title the transcript does not have.
 */
function Title({ title, onRename }: TitleProps) {
  const [draft, setDraft] = useState(title)
  // Escape leaves the field too, and the save that leaving triggers has to be skipped.
  const isGivingUp = useRef(false)

  async function commit(): Promise<void> {
    const next = draft.trim()
    const hasNewTitle = !isGivingUp.current && next.length > 0 && next !== title
    isGivingUp.current = false
    // A saved title arrives as a new `title`, which mounts this field afresh.
    const wasRenamed = hasNewTitle && (await onRename(next))
    if (!wasRenamed) setDraft(title)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key !== 'Enter' && event.key !== 'Escape') return
    isGivingUp.current = event.key === 'Escape'
    event.currentTarget.blur()
  }

  return (
    <input
      aria-label={strings.transcript.title}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => void commit()}
      onKeyDown={handleKeyDown}
      className="-mx-2 w-[calc(100%+1rem)] cursor-text rounded-md bg-transparent px-2 py-1 text-title font-semibold tracking-[-0.015em] text-ink select-text hover:bg-wash focus:bg-wash"
    />
  )
}

type RemoveProps = {
  onRemove: () => void
}

/** Deleting cannot be undone, so the button asks once more before doing it. */
function RemoveButton({ onRemove }: RemoveProps) {
  const [isConfirming, setIsConfirming] = useState(false)

  useEffect(() => {
    if (!isConfirming) return
    const timer = setTimeout(() => setIsConfirming(false), CONFIRM_WINDOW_MS)
    return () => clearTimeout(timer)
  }, [isConfirming])

  if (isConfirming) {
    return (
      <Button variant="danger" onClick={onRemove}>
        {strings.transcript.confirmRemove}
      </Button>
    )
  }
  return (
    <Button
      variant="quiet"
      aria-label={strings.transcript.remove}
      icon={<Trash2 aria-hidden="true" className="size-4" />}
      onClick={() => setIsConfirming(true)}
    >
      <span className={WIDE_ONLY}>{strings.transcript.remove}</span>
    </Button>
  )
}

type NoticesProps = {
  transcript: Transcript
  arrival: Arrival | null
  polishError: string | null
  onPolish: () => void
  onOpenSettings: () => void
}

function Notices({ transcript, arrival, polishError, onPolish, onOpenSettings }: NoticesProps) {
  const failure = polishError ?? arrival?.polishError ?? null
  const hasFailure = failure !== null && !hasRefinement(transcript)
  const action = failure && KEY_FAILURES.has(failure) ? onOpenSettings : onPolish
  const actionLabel =
    failure && KEY_FAILURES.has(failure) ? strings.sidebar.settings : strings.sidebar.retry

  return (
    <div className="flex flex-col gap-2 empty:hidden">
      {arrival?.wasCopied && <Notice>{strings.transcript.autoCopied}</Notice>}
      {arrival?.wasMicLost && <Notice tone="problem">{strings.failure('mic-lost')}</Notice>}
      {arrival && arrival.failedChunks > 0 && (
        <Notice tone="problem">{strings.recorder.failedChunks(arrival.failedChunks)}</Notice>
      )}
      {hasFailure && (
        <Notice tone="problem" action={<Button onClick={action}>{actionLabel}</Button>}>
          {strings.transcript.savedRaw} {strings.failure(failure)}
        </Notice>
      )}
    </div>
  )
}

type LoadedProps = Omit<Props, 'transcriptId'> & {
  transcript: Transcript
  store: TranscriptStore
}

function LoadedTranscript({ transcript, store, arrival, onRemoved, onOpenSettings }: LoadedProps) {
  const [side, setSide] = useState<Side>('refined')
  const [hasCopied, setHasCopied] = useState(false)
  const isMeeting = transcript.kind === 'meeting'
  const isRefined = hasRefinement(transcript)
  const isOriginalShown = side === 'original' || !isRefined
  const heading = useFocusOnMount<HTMLHeadingElement>()

  useEffect(() => {
    if (!hasCopied) return
    const timer = setTimeout(() => setHasCopied(false), COPIED_FEEDBACK_MS)
    return () => clearTimeout(timer)
  }, [hasCopied])

  function copy(): void {
    window.vozcrita.app.copyText(textToCopy(transcript, side)).then(
      () => setHasCopied(true),
      () => undefined // The button simply does not confirm; pressing it again retries.
    )
  }

  async function remove(): Promise<void> {
    if (await store.remove()) onRemoved()
  }

  const copyLabel =
    isMeeting && !isOriginalShown ? strings.transcript.copyNotes : strings.transcript.copy
  const sides = isMeeting
    ? [
        { value: 'refined' as const, label: strings.transcript.notesTab },
        { value: 'original' as const, label: strings.transcript.transcriptTab }
      ]
    : [
        { value: 'refined' as const, label: strings.transcript.showPolished },
        { value: 'original' as const, label: strings.transcript.showOriginal }
      ]

  return (
    <article className="flex h-full min-w-0 flex-1 flex-col">
      <header className="drag @container flex h-(--titlebar) min-h-14 shrink-0 items-center justify-end gap-1.5 px-5">
        {isRefined && (
          <Segmented
            label={isMeeting ? strings.transcript.tabs : strings.transcript.versions}
            options={sides}
            value={side}
            onChange={setSide}
          />
        )}
        <span className="flex-1" />
        <RemoveButton onRemove={() => void remove()} />
        <Button
          variant="quiet"
          icon={<PenLine aria-hidden="true" className="size-4" />}
          aria-label={polishLabel(transcript, store.isPolishing)}
          disabled={store.isPolishing}
          onClick={() => void store.polish()}
        >
          <span className={WIDE_ONLY}>{polishLabel(transcript, store.isPolishing)}</span>
        </Button>
        <Button
          variant="primary"
          icon={
            hasCopied ? (
              <Check aria-hidden="true" className="size-4" />
            ) : (
              <Copy aria-hidden="true" className="size-4" />
            )
          }
          onClick={copy}
        >
          <span aria-live="polite">{hasCopied ? strings.transcript.copied : copyLabel}</span>
        </Button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-(--gutter) [scrollbar-gutter:stable_both-edges]">
        <div className="mx-auto flex max-w-(--measure) flex-col gap-7 pt-2 pb-20">
          <div>
            {/* The page's heading for screen readers; on screen, the title is the field below. */}
            <h1 ref={heading} tabIndex={-1} className="sr-only">
              {transcript.title}
            </h1>
            <Title key={transcript.title} title={transcript.title} onRename={store.rename} />
            <p className="mt-1 text-meta text-muted">
              {strings.transcript.recorded(
                transcript.kind,
                formatDurationWords(transcript.durationMs),
                formatDateTime(transcript.createdAt)
              )}
            </p>
          </div>

          <Notices
            transcript={transcript}
            arrival={arrival}
            polishError={store.polishError}
            onPolish={() => void store.polish()}
            onOpenSettings={onOpenSettings}
          />

          {isMeeting && !isOriginalShown && transcript.notes && (
            <MeetingNotesPanel notes={transcript.notes} />
          )}
          {isMeeting && isOriginalShown && <Dialogue segments={transcript.segments} />}
          {!isMeeting && (
            <div className="spoken whitespace-pre-wrap text-ink">
              {isOriginalShown ? transcript.rawText : transcript.polishedText}
            </div>
          )}
        </div>
      </div>
    </article>
  )
}

/** A saved dictation or meeting: read it, copy it, format it again, or delete it. */
export function TranscriptView({ transcriptId, onChanged, ...rest }: Props) {
  const store = useTranscript(transcriptId, onChanged)
  const { load } = store

  useDocumentTitle(load.status === 'ready' ? load.transcript.title : null)

  if (load.status === 'ready') {
    return (
      <LoadedTranscript
        transcript={load.transcript}
        store={store}
        onChanged={onChanged}
        {...rest}
      />
    )
  }

  const message =
    load.status === 'loading'
      ? strings.transcript.loading
      : load.status === 'missing'
        ? strings.transcript.missing
        : strings.transcript.loadFailed

  return (
    <section className="flex h-full min-w-0 flex-1 flex-col">
      <header className="drag h-(--titlebar) min-h-14 shrink-0" />
      <p role="status" className="px-(--gutter) pt-4 text-ui text-muted">
        {message}
      </p>
    </section>
  )
}
