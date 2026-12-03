import { describe, expect, test } from 'vitest'
import { clampTitle, deriveTitle, meetingFallbackTitle } from './title'

describe('deriveTitle', () => {
  test('uses the first words of the text', () => {
    expect(
      deriveTitle('Eu queria montar um projeto desktop que transcreve áudio para texto.')
    ).toBe('Eu queria montar um projeto desktop que…')
  })

  test('keeps a short text whole and drops the final period', () => {
    expect(deriveTitle('Comprar pão.')).toBe('Comprar pão')
  })

  test('stops at the end of the first sentence when it is short enough', () => {
    expect(deriveTitle('Ideia nova. Depois eu explico melhor o resto com calma.')).toBe(
      'Ideia nova'
    )
  })

  test('collapses line breaks and extra spaces', () => {
    expect(deriveTitle('  Lista\n\n de   compras ')).toBe('Lista de compras')
  })

  test('falls back to a generic title for empty text', () => {
    expect(deriveTitle('   ')).toBe('Ditado sem título')
  })
})

describe('meetingFallbackTitle', () => {
  test('names the meeting after its date', () => {
    const date = new Date(2026, 11, 3, 14, 30)

    expect(meetingFallbackTitle(date.getTime())).toBe('Reunião de 3 de dezembro')
  })

  test('uses the placeholder when the text is nothing but punctuation', () => {
    expect(deriveTitle('...')).toBe('Ditado sem título')
    expect(deriveTitle('…')).toBe('Ditado sem título')
  })

  test('cuts a title that is one very long word', () => {
    expect(deriveTitle('a'.repeat(500)).length).toBeLessThanOrEqual(120)
  })

  test('shortens a title that is too long to store', () => {
    const title = clampTitle('Orçamento '.repeat(40))

    expect(title.length).toBeLessThanOrEqual(120)
    expect(title.endsWith('…')).toBe(true)
  })

  test('leaves a short title untouched', () => {
    expect(clampTitle('  Planejamento do lançamento ')).toBe('Planejamento do lançamento')
  })
})
