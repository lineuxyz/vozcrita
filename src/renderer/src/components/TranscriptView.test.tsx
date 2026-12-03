// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi, type Mock } from 'vitest'
import type { Transcript } from '@shared/types'
import { strings } from '../strings'
import { TranscriptView } from './TranscriptView'

const SAVED: Transcript = {
  id: 't1',
  kind: 'dictation',
  title: 'Lista de compras',
  rawText: 'pão leite e café',
  polishedText: 'Pão, leite e café.',
  notes: null,
  segments: [],
  language: 'pt',
  durationMs: 4000,
  createdAt: Date.UTC(2026, 0, 5, 12)
}

type Transcripts = Record<'get' | 'update', Mock>

/** Stands in for the app core: one saved transcript, and an `update` the test decides. */
function stubCore(update: Mock): Transcripts {
  const transcripts = { get: vi.fn(() => Promise.resolve(SAVED)), update }
  vi.stubGlobal('vozcrita', { transcripts })
  return transcripts
}

async function openTranscript(): Promise<HTMLInputElement> {
  render(
    <TranscriptView
      transcriptId={SAVED.id}
      arrival={null}
      onChanged={() => undefined}
      onRemoved={() => undefined}
      onOpenSettings={() => undefined}
    />
  )
  return screen.findByRole<HTMLInputElement>('textbox', { name: strings.transcript.title })
}

async function retitle(field: HTMLInputElement, title: string): Promise<void> {
  await userEvent.clear(field)
  await userEvent.type(field, title)
}

describe('TranscriptView', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    document.title = ''
  })

  test('says what was recorded, for how long and when, as one sentence', async () => {
    stubCore(vi.fn())
    await openTranscript()

    expect(screen.getByText(/^Ditado de 4 s, \d+ de janeiro de 2026 às \d\d:\d\d$/)).toBeDefined()
  })

  test('opens with the title as the page heading, the window name and the focus', async () => {
    stubCore(vi.fn())
    await openTranscript()

    const heading = screen.getByRole('heading', { level: 1, name: SAVED.title })
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(document.activeElement).toBe(heading)
    expect(document.title).toBe(`${SAVED.title} — Vozcrita`)
  })

  test('shows the words that were said in one place only', async () => {
    stubCore(vi.fn())
    await openTranscript()

    const spoken = screen.getAllByText(SAVED.polishedText ?? '')

    expect(spoken).toHaveLength(1)
    expect(spoken[0].classList.contains('spoken')).toBe(true)
  })

  test('saves a new title when Enter is pressed and shows it everywhere', async () => {
    const renamed = { ...SAVED, title: 'Feira de sábado' }
    const core = stubCore(vi.fn(() => Promise.resolve(renamed)))
    const field = await openTranscript()

    await retitle(field, `${renamed.title}{Enter}`)

    expect(core.update).toHaveBeenCalledWith(SAVED.id, { title: renamed.title })
    expect(await screen.findByRole('heading', { level: 1, name: renamed.title })).toBeDefined()
    expect(screen.getByRole<HTMLInputElement>('textbox').value).toBe(renamed.title)
    expect(document.title).toBe(`${renamed.title} — Vozcrita`)
  })

  test('puts the saved title back when the new one could not be saved', async () => {
    const core = stubCore(vi.fn(() => Promise.reject(new Error('disk full'))))
    const field = await openTranscript()

    await retitle(field, 'Feira de sábado{Enter}')

    await waitFor(() => expect(field.value).toBe(SAVED.title))
    expect(core.update).toHaveBeenCalledOnce()
  })

  test('puts the saved title back, without saving, when Escape is pressed', async () => {
    const core = stubCore(vi.fn())
    const field = await openTranscript()

    await retitle(field, 'Feira de sábado{Escape}')

    await waitFor(() => expect(field.value).toBe(SAVED.title))
    expect(document.activeElement).not.toBe(field)
    expect(core.update).not.toHaveBeenCalled()
  })

  test('puts the saved title back when the field is left empty', async () => {
    const core = stubCore(vi.fn())
    const field = await openTranscript()

    await userEvent.clear(field)
    await userEvent.tab()

    await waitFor(() => expect(field.value).toBe(SAVED.title))
    expect(core.update).not.toHaveBeenCalled()
  })
})
