import { describe, expect, test } from 'vitest'
import { listOptionsSchema, transcriptPatchSchema } from './schemas'

describe('listOptionsSchema', () => {
  test('accepts an ordinary search', () => {
    expect(listOptionsSchema.parse({ query: 'orçamento', limit: 50 })).toEqual({
      query: 'orçamento',
      limit: 50
    })
  })

  test('rejects a search text far longer than anything a person types', () => {
    expect(listOptionsSchema.safeParse({ query: 'a'.repeat(201) }).success).toBe(false)
  })

  test('rejects a page larger than the history ever shows', () => {
    expect(listOptionsSchema.safeParse({ limit: 100_000 }).success).toBe(false)
  })
})

describe('transcriptPatchSchema', () => {
  test('accepts an edited text', () => {
    expect(transcriptPatchSchema.parse({ polishedText: 'Olá, mundo.' })).toEqual({
      polishedText: 'Olá, mundo.'
    })
  })

  test('rejects a text larger than any recording could produce', () => {
    const huge = 'a'.repeat(2_000_001)

    expect(transcriptPatchSchema.safeParse({ rawText: huge }).success).toBe(false)
    expect(transcriptPatchSchema.safeParse({ polishedText: huge }).success).toBe(false)
  })
})
