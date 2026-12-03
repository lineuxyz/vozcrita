import { describe, expect, test } from 'vitest'
import { annotatePauses, formatDialogue, paragraphsFromPauses, PAUSE_THRESHOLDS } from './pauses'
import type { TranscriptSegment } from './types'

function segment(
  startMs: number,
  endMs: number,
  text: string,
  source: TranscriptSegment['source'] = 'mic'
): TranscriptSegment {
  return { startMs, endMs, text, source }
}

describe('annotatePauses', () => {
  test('returns empty string when there are no segments', () => {
    expect(annotatePauses([])).toBe('')
  })

  test('joins segments with a space when the gap is below the short threshold', () => {
    const segments = [segment(0, 1000, 'eu queria'), segment(1100, 2000, 'montar um projeto')]

    expect(annotatePauses(segments)).toBe('eu queria montar um projeto')
  })

  test('marks a short pause between segments', () => {
    const gap = PAUSE_THRESHOLDS.shortMs
    const segments = [segment(0, 1000, 'primeiro'), segment(1000 + gap, 3000, 'segundo')]

    expect(annotatePauses(segments)).toBe('primeiro [pausa curta] segundo')
  })

  test('marks a long pause between segments', () => {
    const gap = PAUSE_THRESHOLDS.longMs
    const segments = [segment(0, 1000, 'primeiro'), segment(1000 + gap, 5000, 'segundo')]

    expect(annotatePauses(segments)).toBe('primeiro [pausa longa] segundo')
  })

  test('trims segment text and skips empty segments without losing the pause', () => {
    const segments = [
      segment(0, 1000, '  primeiro  '),
      segment(1100, 1200, '   '),
      segment(1200 + PAUSE_THRESHOLDS.longMs, 6000, 'segundo')
    ]

    expect(annotatePauses(segments)).toBe('primeiro [pausa longa] segundo')
  })

  test('orders segments by start time without mutating the input', () => {
    const segments = [segment(2000, 3000, 'depois'), segment(0, 1000, 'antes')]
    const snapshot = structuredClone(segments)

    expect(annotatePauses(segments)).toBe('antes [pausa curta] depois')
    expect(segments).toEqual(snapshot)
  })
})

describe('formatDialogue', () => {
  test('returns empty string when there are no segments', () => {
    expect(formatDialogue([])).toBe('')
  })

  test('labels each turn with timestamp and speaker', () => {
    const segments = [
      segment(0, 2000, 'bom dia pessoal', 'mic'),
      segment(65_000, 68_000, 'bom dia, vamos começar', 'system')
    ]

    expect(formatDialogue(segments)).toBe(
      '[00:00] Você: bom dia pessoal\n[01:05] Participantes: bom dia, vamos começar'
    )
  })

  test('merges consecutive segments from the same source into one turn', () => {
    const segments = [
      segment(0, 2000, 'a primeira pauta', 'system'),
      segment(2100, 4000, 'é o orçamento', 'system'),
      segment(4500, 5000, 'certo', 'mic')
    ]

    expect(formatDialogue(segments)).toBe(
      '[00:00] Participantes: a primeira pauta é o orçamento\n[00:04] Você: certo'
    )
  })

  test('formats timestamps past one hour with hours', () => {
    const segments = [segment(3_725_000, 3_726_000, 'encerrando', 'mic')]

    expect(formatDialogue(segments)).toBe('[1:02:05] Você: encerrando')
  })
})

describe('paragraphsFromPauses', () => {
  const said = (startMs: number, endMs: number, text: string): TranscriptSegment => ({
    startMs,
    endMs,
    text,
    source: 'mic'
  })

  test('joins what was said in one breath into one paragraph', () => {
    const text = paragraphsFromPauses([
      said(0, 2000, 'Oi, pessoal.'),
      said(2700, 5000, 'Tudo bem?')
    ])

    expect(text).toBe('Oi, pessoal. Tudo bem?')
  })

  test('starts a new paragraph after a long pause', () => {
    const text = paragraphsFromPauses([
      said(0, 2000, 'Esse é o primeiro assunto.'),
      said(2000 + PAUSE_THRESHOLDS.longMs, 6000, 'Agora o segundo.')
    ])

    expect(text).toBe('Esse é o primeiro assunto.\n\nAgora o segundo.')
  })

  test('orders segments by time and ignores empty ones', () => {
    const text = paragraphsFromPauses([
      said(3000, 4000, 'depois'),
      said(0, 1000, 'antes'),
      said(1500, 1600, '  ')
    ])

    expect(text).toBe('antes\n\ndepois')
  })
})
