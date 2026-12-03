const LOCALE = 'pt-BR'
const BYTES_PER_MEGABYTE = 1_000_000
const BYTES_PER_GIGABYTE = 1_000_000_000
const MS_PER_SECOND = 1000
const SECONDS_PER_MINUTE = 60
const MINUTES_PER_HOUR = 60
const MS_PER_DAY = 86_400_000

const dayAndMonth = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'long' })
const fullDate = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' })
const timeOfDay = new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', minute: '2-digit' })
const oneDecimal = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 })

export function formatBytes(bytes: number): string {
  if (bytes >= BYTES_PER_GIGABYTE) return `${oneDecimal.format(bytes / BYTES_PER_GIGABYTE)} GB`
  return `${Math.round(bytes / BYTES_PER_MEGABYTE)} MB`
}

/** A duration in words ("1 min 12 s"), for labels rather than running timers. */
export function formatDurationWords(durationMs: number): string {
  const totalSeconds = Math.max(1, Math.round(durationMs / MS_PER_SECOND))
  const totalMinutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE)
  const seconds = totalSeconds % SECONDS_PER_MINUTE

  if (totalMinutes === 0) return `${seconds} s`
  if (totalMinutes < MINUTES_PER_HOUR)
    return seconds === 0 ? `${totalMinutes} min` : `${totalMinutes} min ${seconds} s`

  const hours = Math.floor(totalMinutes / MINUTES_PER_HOUR)
  const minutes = totalMinutes % MINUTES_PER_HOUR
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`
}

function startOfDay(timestamp: number): number {
  const date = new Date(timestamp)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

/** The heading a day gets in the history: "Hoje", "Ontem" or its date. */
export function dayLabel(timestamp: number, now: number): string {
  const daysAgo = Math.round((startOfDay(now) - startOfDay(timestamp)) / MS_PER_DAY)
  if (daysAgo === 0) return 'Hoje'
  if (daysAgo === 1) return 'Ontem'

  const sameYear = new Date(timestamp).getFullYear() === new Date(now).getFullYear()
  return (sameYear ? dayAndMonth : fullDate).format(timestamp)
}

/** The time of day alone: "09:05". */
export function formatTime(timestamp: number): string {
  return timeOfDay.format(timestamp)
}

/** A moment the way a person would say it: "3 de dezembro de 2026 às 14:40". */
export function formatDateTime(timestamp: number): string {
  return `${fullDate.format(timestamp)} às ${formatTime(timestamp)}`
}

export function formatPercent(progress: number): string {
  return `${Math.round(progress * 100)}%`
}
