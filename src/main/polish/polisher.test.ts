import { describe, expect, test } from 'vitest'
import type { z } from 'zod'
import { PAUSE_THRESHOLDS } from '@shared/pauses'
import type { TranscriptSegment } from '@shared/types'
import { ModelError, type LanguageModel, type ModelRequest } from './language-model'
import { createPolisher } from './polisher'

interface FakeModel extends LanguageModel {
  readonly requests: ModelRequest[]
}

function fakeModel(reply: { text?: string; object?: unknown; error?: Error }): FakeModel {
  const requests: ModelRequest[] = []
  return {
    requests,
    async generateText(request) {
      requests.push(request)
      if (reply.error) throw reply.error
      return reply.text ?? ''
    },
    async generateObject<T>(request: ModelRequest, schema: z.ZodType<T>) {
      requests.push(request)
      if (reply.error) throw reply.error
      return schema.parse(reply.object)
    }
  }
}

const spoken: TranscriptSegment[] = [
  { startMs: 0, endMs: 1000, text: 'eu queria montar um projeto', source: 'mic' },
  {
    startMs: 1000 + PAUSE_THRESHOLDS.longMs,
    endMs: 5000,
    text: 'ele transcreve áudio',
    source: 'mic'
  }
]

const validNotes = {
  title: 'Orçamento do trimestre',
  summary: 'A equipe aprovou o teto de gastos.',
  topics: [{ title: 'Orçamento', points: ['Teto de 10 mil'] }],
  decisions: ['Aprovar o teto'],
  actionItems: [{ task: 'Enviar a planilha', owner: 'Participantes' }]
}

describe('polishDictation', () => {
  test('sends the pause-annotated transcript and returns the model text trimmed', async () => {
    const model = fakeModel({ text: '  Eu queria montar um projeto.\n\nEle transcreve áudio.  ' })

    const polished = await createPolisher(model).polishDictation(spoken, {
      language: 'pt',
      style: 'clean'
    })

    expect(polished).toBe('Eu queria montar um projeto.\n\nEle transcreve áudio.')
    expect(model.requests).toHaveLength(1)
    expect(model.requests[0].user).toContain(
      'eu queria montar um projeto [pausa longa] ele transcreve áudio'
    )
  })

  test('does not call the model when nothing was spoken', async () => {
    const model = fakeModel({ text: 'should not be used' })
    const silence: TranscriptSegment[] = [{ startMs: 0, endMs: 500, text: '  ', source: 'mic' }]

    const polished = await createPolisher(model).polishDictation(silence, {
      language: 'pt',
      style: 'clean'
    })

    expect(polished).toBe('')
    expect(model.requests).toHaveLength(0)
  })

  test('keeps the system prompt identical across calls with the same style', async () => {
    const model = fakeModel({ text: 'ok' })
    const polisher = createPolisher(model)

    await polisher.polishDictation(spoken, { language: 'pt', style: 'clean' })
    await polisher.polishDictation(spoken.slice(0, 1), { language: 'en', style: 'clean' })

    expect(model.requests[0].system).toBe(model.requests[1].system)
  })

  test('uses different instructions for the faithful and clean styles', async () => {
    const model = fakeModel({ text: 'ok' })
    const polisher = createPolisher(model)

    await polisher.polishDictation(spoken, { language: 'pt', style: 'clean' })
    await polisher.polishDictation(spoken, { language: 'pt', style: 'faithful' })

    expect(model.requests[0].system).not.toBe(model.requests[1].system)
  })

  test('tells the model which language the speech is in', async () => {
    const model = fakeModel({ text: 'ok' })

    await createPolisher(model).polishDictation(spoken, { language: 'pt', style: 'clean' })

    expect(model.requests[0].user).toContain('pt')
  })

  test('removes pause markers the model left in its answer', async () => {
    const model = fakeModel({
      text: 'Primeiro ponto. [pausa longa] Depois, [pausa curta] o resto.\n\n[pausa longa] Fim.'
    })

    const polished = await createPolisher(model).polishDictation(spoken, {
      language: 'pt',
      style: 'clean'
    })

    expect(polished).toBe('Primeiro ponto. Depois, o resto.\n\nFim.')
  })

  test('lets model failures reach the caller unchanged', async () => {
    const failure = new ModelError('rate-limited', 'slow down')
    const model = fakeModel({ error: failure })

    await expect(
      createPolisher(model).polishDictation(spoken, { language: 'pt', style: 'clean' })
    ).rejects.toBe(failure)
  })
})

describe('summarizeMeeting', () => {
  const meeting: TranscriptSegment[] = [
    { startMs: 0, endMs: 2000, text: 'vamos falar do orçamento', source: 'system' },
    { startMs: 3000, endMs: 4000, text: 'pode ser dez mil', source: 'mic' }
  ]

  test('sends the dialogue with speakers and returns title and notes', async () => {
    const model = fakeModel({ object: validNotes })

    const result = await createPolisher(model).summarizeMeeting(meeting, { language: 'pt' })

    expect(model.requests[0].user).toContain('[00:00] Participantes: vamos falar do orçamento')
    expect(model.requests[0].user).toContain('[00:03] Você: pode ser dez mil')
    expect(result.title).toBe('Orçamento do trimestre')
    expect(result.notes.decisions).toEqual(['Aprovar o teto'])
    expect(result.notes).not.toHaveProperty('title')
  })

  test('rejects when the model returns notes in the wrong shape', async () => {
    const model = fakeModel({ object: { title: 'x', summary: 42 } })

    await expect(
      createPolisher(model).summarizeMeeting(meeting, { language: 'pt' })
    ).rejects.toThrow()
  })

  test('fails with a clear error instead of calling the model for an empty meeting', async () => {
    const model = fakeModel({ object: validNotes })

    await expect(createPolisher(model).summarizeMeeting([], { language: 'pt' })).rejects.toThrow(
      /nothing was said/i
    )
    expect(model.requests).toHaveLength(0)
  })
})
