import { describe, expect, test } from 'vitest'
import {
  dayLabel,
  formatBytes,
  formatDateTime,
  formatDurationWords,
  formatPercent,
  formatTime
} from './format'

/** Local-time timestamps, so the tests give the same answer in any time zone. */
const at = (year: number, month: number, day: number, hour = 12, minute = 0): number =>
  new Date(year, month - 1, day, hour, minute).getTime()

describe('formatBytes', () => {
  test('shows megabytes without decimals', () => {
    expect(formatBytes(574_041_195)).toBe('574 MB')
    expect(formatBytes(81_768_585)).toBe('82 MB')
  })

  test('shows gigabytes with one decimal, the Brazilian way', () => {
    expect(formatBytes(1_620_000_000)).toBe('1,6 GB')
  })
})

describe('formatDurationWords', () => {
  test('uses the largest units that matter', () => {
    expect(formatDurationWords(900)).toBe('1 s')
    expect(formatDurationWords(42_000)).toBe('42 s')
    expect(formatDurationWords(72_000)).toBe('1 min 12 s')
    expect(formatDurationWords(3_900_000)).toBe('1 h 5 min')
  })
})

describe('dayLabel', () => {
  const now = at(2026, 12, 3, 15)

  test('names today and yesterday', () => {
    expect(dayLabel(at(2026, 12, 3, 0, 5), now)).toBe('Hoje')
    expect(dayLabel(at(2026, 12, 2, 23, 55), now)).toBe('Ontem')
  })

  test('gives the date for older days, with the year only when it differs', () => {
    expect(dayLabel(at(2026, 11, 20), now)).toBe('20 de novembro')
    expect(dayLabel(at(2025, 3, 14), now)).toBe('14 de março de 2025')
  })
})

describe('formatDateTime', () => {
  test('writes the date and the time of day the way a person would say them', () => {
    expect(formatDateTime(at(2026, 12, 3, 14, 40))).toBe('3 de dezembro de 2026 às 14:40')
  })
})

describe('formatTime', () => {
  test('writes the time of day with two digits each', () => {
    expect(formatTime(at(2026, 12, 3, 9, 5))).toBe('09:05')
  })
})

describe('formatPercent', () => {
  test('rounds progress to a whole percentage', () => {
    expect(formatPercent(0)).toBe('0%')
    expect(formatPercent(0.417)).toBe('42%')
    expect(formatPercent(1)).toBe('100%')
  })
})
