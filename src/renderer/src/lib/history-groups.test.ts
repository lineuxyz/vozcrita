import { describe, expect, test } from 'vitest'
import type { TranscriptSummary } from '@shared/types'
import { groupByDay } from './history-groups'

const at = (day: number, hour: number): number => new Date(2026, 11, day, hour).getTime()

function summary(id: string, createdAt: number): TranscriptSummary {
  return { id, kind: 'dictation', title: id, preview: '', durationMs: 1000, createdAt }
}

describe('groupByDay', () => {
  test('puts transcripts under the day they were made, keeping their order', () => {
    const now = at(3, 18)
    const items = [
      summary('this afternoon', at(3, 15)),
      summary('this morning', at(3, 9)),
      summary('last night', at(2, 22)),
      summary('last week', at(1, 10))
    ]

    expect(groupByDay(items, now)).toEqual([
      { label: 'Hoje', items: [items[0], items[1]] },
      { label: 'Ontem', items: [items[2]] },
      { label: '1 de dezembro', items: [items[3]] }
    ])
  })

  test('returns no groups for an empty history', () => {
    expect(groupByDay([], at(3, 18))).toEqual([])
  })
})
