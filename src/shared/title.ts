const MAX_TITLE_WORDS = 7
/** Longest title that is stored; comfortably inside what the database accepts. */
const MAX_TITLE_CHARS = 120
const EMPTY_DICTATION_TITLE = 'Ditado sem título'

const dayAndMonth = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long' })

/** Trims a title and cuts it, with an ellipsis, if it is too long to store. */
export function clampTitle(title: string): string {
  const flat = title.replace(/\s+/g, ' ').trim()
  if (flat.length <= MAX_TITLE_CHARS) return flat
  return `${flat.slice(0, MAX_TITLE_CHARS - 1).trimEnd()}…`
}

/** A short title for a dictation, taken from how it begins. */
export function deriveTitle(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (flat.length === 0) return EMPTY_DICTATION_TITLE

  const firstSentence = flat.split(/(?<=[.!?…])\s/)[0]
  const words = firstSentence.split(' ')
  const head = words
    .slice(0, MAX_TITLE_WORDS)
    .join(' ')
    .replace(/[.,;:!?…]+$/, '')

  if (head.length === 0) return EMPTY_DICTATION_TITLE
  return clampTitle(words.length > MAX_TITLE_WORDS ? `${head}…` : head)
}

/** Used when a meeting was recorded but could not be summarized. */
export function meetingFallbackTitle(createdAt: number): string {
  return `Reunião de ${dayAndMonth.format(new Date(createdAt))}`
}
