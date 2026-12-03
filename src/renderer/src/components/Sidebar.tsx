import { Mic, Search, Settings as SettingsIcon, Users } from 'lucide-react'
import type { TranscriptSummary } from '@shared/types'
import type { HistoryStore } from '../hooks/useHistory'
import { formatDurationWords, formatTime } from '../lib/format'
import { groupByDay } from '../lib/history-groups'
import { strings } from '../strings'
import { Button } from './Button'
import { Keys } from './Keys'
import { Mark } from './Mark'

type Props = {
  history: HistoryStore
  selectedId: string | null
  isSettingsOpen: boolean
  /** False while a recording is under way or the speech model is missing. */
  canRecord: boolean
  /**
   * While true, the main button leads back to the recording instead of starting
   * one. That button is never disabled: it is also the way back to the first
   * screen, which is where a missing speech model gets downloaded.
   */
  isRecording: boolean
  /** True while the microphone is being heard, which a paused recording is not. */
  isLive: boolean
  shortcutKeys: readonly string[]
  /** True where the window has no title bar of its own to carry the app's name. */
  hasWordmark: boolean
  onNewDictation: () => void
  onRecordMeeting: () => void
  onSelect: (id: string) => void
  onOpenSettings: () => void
}

const KIND_ICONS = { dictation: Mic, meeting: Users } as const

type ItemProps = {
  item: TranscriptSummary
  isSelected: boolean
  onSelect: (id: string) => void
}

function HistoryItem({ item, isSelected, onSelect }: ItemProps) {
  const KindIcon = KIND_ICONS[item.kind]
  return (
    <li>
      <button
        type="button"
        aria-current={isSelected ? 'true' : undefined}
        onClick={() => onSelect(item.id)}
        className={
          'flex w-full flex-col gap-0.5 rounded-lg px-3 py-2 text-left ' +
          'transition-[background-color] duration-150 ease-out ' +
          (isSelected ? 'bg-wash-strong' : 'hover:bg-wash')
        }
      >
        <span className="flex items-center gap-2">
          <KindIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
          <span className="truncate text-ui text-ink">{item.title}</span>
        </span>
        {/* The day is the heading of the group, so the row gives the hour and the length. */}
        <span className="flex justify-between gap-3 pl-5.5 text-meta text-muted tabular-nums">
          <span>
            <span className="sr-only">{strings.kinds[item.kind]}, </span>
            {formatTime(item.createdAt)}
          </span>
          <span>{formatDurationWords(item.durationMs)}</span>
        </span>
      </button>
    </li>
  )
}

type ListProps = Pick<Props, 'history' | 'selectedId' | 'onSelect'>

function HistoryList({ history, selectedId, onSelect }: ListProps) {
  const { state, query, refresh } = history
  const groups = groupByDay(state.items, state.loadedAt)

  if (state.status === 'failed') {
    return (
      <div className="px-3 py-2 text-meta text-muted">
        <p>{strings.sidebar.historyFailed}</p>
        <button type="button" onClick={refresh} className="mt-1 min-h-8 text-ink underline">
          {strings.sidebar.retry}
        </button>
      </div>
    )
  }
  if (state.status === 'ready' && groups.length === 0) {
    const message = query.trim()
      ? strings.sidebar.searchEmpty(query.trim())
      : strings.sidebar.historyEmpty
    return <p className="px-3 py-2 text-meta text-pretty text-muted">{message}</p>
  }

  return (
    <>
      {groups.map((group) => (
        <section key={group.label} aria-label={group.label} className="mb-4">
          <h2 className="px-3 pb-1.5 text-meta font-medium text-muted">{group.label}</h2>
          <ul className="flex flex-col gap-0.5">
            {group.items.map((item) => (
              <HistoryItem
                key={item.id}
                item={item}
                isSelected={item.id === selectedId}
                onSelect={onSelect}
              />
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}

export function Sidebar({
  history,
  selectedId,
  isSettingsOpen,
  canRecord,
  isRecording,
  isLive,
  shortcutKeys,
  hasWordmark,
  onNewDictation,
  onRecordMeeting,
  onSelect,
  onOpenSettings
}: Props) {
  return (
    <aside className="flex w-(--sidebar) shrink-0 flex-col border-r border-line bg-surface">
      <div className="drag flex h-(--titlebar) shrink-0 items-center justify-end gap-2 px-4 text-ink">
        {hasWordmark && (
          <>
            <Mark isLive={isLive} />
            <span className="text-ui font-semibold tracking-[-0.01em]">{strings.appName}</span>
          </>
        )}
      </div>

      <div className="flex flex-col gap-1.5 px-3 pt-3">
        <Button
          variant="primary"
          className="w-full"
          icon={<Mic aria-hidden="true" className="size-4" />}
          onClick={onNewDictation}
        >
          <span className="flex-1 text-left">
            {isRecording ? strings.sidebar.backToRecording : strings.sidebar.newDictation}
          </span>
          {!isRecording && (
            <span aria-hidden="true" className="flex">
              <Keys keys={shortcutKeys} />
            </span>
          )}
        </Button>
        <Button
          className="w-full"
          icon={<Users aria-hidden="true" className="size-4" />}
          disabled={!canRecord}
          onClick={onRecordMeeting}
        >
          <span className="flex-1 text-left">{strings.sidebar.recordMeeting}</span>
        </Button>
      </div>

      <label className="relative mx-3 mt-5 block">
        <span className="sr-only">{strings.sidebar.search}</span>
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
        />
        <input
          type="search"
          value={history.query}
          onChange={(event) => history.setQuery(event.target.value)}
          placeholder={strings.sidebar.searchPlaceholder}
          className="field cursor-text pl-9 select-text"
        />
      </label>

      <nav
        aria-label={strings.sidebar.history}
        className="mt-5 min-h-0 flex-1 overflow-y-auto px-2 pb-2"
      >
        <HistoryList history={history} selectedId={selectedId} onSelect={onSelect} />
      </nav>

      <div className="border-t border-line p-2">
        <button
          type="button"
          aria-current={isSettingsOpen ? 'page' : undefined}
          onClick={onOpenSettings}
          className={
            'flex min-h-9 w-full items-center gap-2.5 rounded-lg px-3 text-ui ' +
            'transition-[background-color,color] duration-150 ease-out ' +
            (isSettingsOpen ? 'bg-wash-strong text-ink' : 'text-muted hover:bg-wash hover:text-ink')
          }
        >
          <SettingsIcon aria-hidden="true" className="size-4" />
          {strings.sidebar.settings}
        </button>
      </div>
    </aside>
  )
}
