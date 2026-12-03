import { describe, expect, test } from 'vitest'
import type { MeetingNotes } from '@shared/types'
import { notesToText } from './notes-text'

const NOTES: MeetingNotes = {
  summary: 'Fechamos o orçamento do trimestre.',
  topics: [
    { title: 'Orçamento', points: ['Marketing pediu 20% a mais', 'Sem contratações até março'] }
  ],
  decisions: ['Aprovar o orçamento revisado'],
  actionItems: [
    { task: 'Enviar a planilha final', owner: 'Você' },
    { task: 'Marcar a revisão de março', owner: null }
  ]
}

describe('notesToText', () => {
  test('writes the notes as Markdown that reads well when pasted anywhere', () => {
    expect(notesToText('Orçamento do trimestre', NOTES)).toBe(
      [
        '# Orçamento do trimestre',
        '',
        'Fechamos o orçamento do trimestre.',
        '',
        '## Tópicos',
        '',
        '### Orçamento',
        '- Marketing pediu 20% a mais',
        '- Sem contratações até março',
        '',
        '## Decisões',
        '- Aprovar o orçamento revisado',
        '',
        '## Próximos passos',
        '- Enviar a planilha final (Você)',
        '- Marcar a revisão de março'
      ].join('\n')
    )
  })

  test('leaves out the sections that have nothing in them', () => {
    const bare: MeetingNotes = {
      summary: 'Conversa rápida.',
      topics: [],
      decisions: [],
      actionItems: []
    }

    expect(notesToText('Alinhamento', bare)).toBe('# Alinhamento\n\nConversa rápida.')
  })
})
