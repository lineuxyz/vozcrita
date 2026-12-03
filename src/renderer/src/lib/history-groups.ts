import type { TranscriptSummary } from '@shared/types'
import { dayLabel } from './format'

export interface HistoryGroup {
  readonly label: string
  readonly items: readonly TranscriptSummary[]
}

/** Splits the history (already newest first) into one group per day. */
export function groupByDay(items: readonly TranscriptSummary[], now: number): HistoryGroup[] {
  return items.reduce<HistoryGroup[]>((groups, item) => {
    const label = dayLabel(item.createdAt, now)
    const last = groups.at(-1)
    if (last && last.label === label) {
      return [...groups.slice(0, -1), { label, items: [...last.items, item] }]
    }
    return [...groups, { label, items: [item] }]
  }, [])
}
