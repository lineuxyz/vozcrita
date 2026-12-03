// @vitest-environment jsdom
import { useState } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { ApiKeyStatus } from '@shared/api'
import type { ApiKeyStore } from '../hooks/useApiKey'
import { strings } from '../strings'
import { ApiKeyField, ShortcutField } from './SettingsParts'

const NO_KEY: ApiKeyStatus = { present: false, hint: null }
const SAVED_KEY: ApiKeyStatus = { present: true, hint: '…abcd' }

afterEach(cleanup)

describe('ShortcutField', () => {
  function renderField(onChange: (accelerator: string) => void = () => undefined): void {
    render(
      <>
        <ShortcutField accelerator="Control+Alt+D" platform="linux" onChange={onChange} />
        <button type="button">Depois</button>
      </>
    )
  }

  async function startListening(): Promise<void> {
    await userEvent.click(screen.getByRole('button', { name: strings.settings.shortcutChange }))
  }

  test('takes the pressed combination as the new shortcut', async () => {
    const onChange = vi.fn()
    renderField(onChange)
    await startListening()

    await userEvent.keyboard('{Control>}{Alt>}k{/Alt}{/Control}')

    expect(onChange).toHaveBeenCalledWith('Control+Alt+K')
    expect(screen.getByRole('button', { name: strings.settings.shortcutChange })).toBeDefined()
  })

  test('lets Tab leave the button while it waits for a combination', async () => {
    const onChange = vi.fn()
    renderField(onChange)
    await startListening()

    await userEvent.tab()

    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Depois' }))
    expect(screen.getByRole('button', { name: strings.settings.shortcutChange })).toBeDefined()
    expect(onChange).not.toHaveBeenCalled()
  })

  test('cancels with Escape, as its hint says, and keeps the focus', async () => {
    const onChange = vi.fn()
    renderField(onChange)
    await startListening()
    expect(screen.getByText(/Esc cancela/)).toBeDefined()

    await userEvent.keyboard('{Escape}')

    const button = screen.getByRole('button', { name: strings.settings.shortcutChange })
    expect(document.activeElement).toBe(button)
    expect(onChange).not.toHaveBeenCalled()
  })

  test('stops waiting when the button is pressed again from the keyboard', async () => {
    renderField()
    await startListening()

    await userEvent.keyboard('{Enter}')

    expect(screen.getByRole('button', { name: strings.settings.shortcutChange })).toBeDefined()
  })
})

describe('ApiKeyField', () => {
  type HarnessProps = {
    initial: ApiKeyStatus | null
    isAccepted?: boolean
  }

  /** A key store that behaves like the real one, minus the app core. */
  function Harness({ initial, isAccepted = true }: HarnessProps) {
    const [status, setStatus] = useState(initial)
    const store: ApiKeyStore = {
      status,
      save: async () => {
        if (isAccepted) setStatus(SAVED_KEY)
        return isAccepted
      },
      clear: async () => setStatus(NO_KEY)
    }
    return <ApiKeyField apiKey={store} />
  }

  async function submitKey(key: string): Promise<void> {
    await userEvent.type(screen.getByLabelText(strings.settings.apiKey), key)
    await userEvent.click(screen.getByRole('button', { name: strings.settings.saveKey }))
  }

  test('announces a refused key and puts the focus back on the field', async () => {
    render(<Harness initial={NO_KEY} isAccepted={false} />)

    await submitKey('not-a-key')

    expect(screen.getByRole('alert').textContent).toBe(strings.settings.apiKeyInvalid)
    expect(document.activeElement).toBe(screen.getByLabelText(strings.settings.apiKey))
  })

  test('does not raise an alert before a key was refused', () => {
    render(<Harness initial={NO_KEY} />)

    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText(strings.settings.apiKeyHelp)).toBeDefined()
  })

  test('moves the focus to "remove" once the key is saved, as the form is gone', async () => {
    render(<Harness initial={NO_KEY} />)

    await submitKey('sk-ant-test')

    const remove = await screen.findByRole('button', { name: strings.settings.removeKey })
    expect(document.activeElement).toBe(remove)
  })

  test('moves the focus to the field once the key is removed', async () => {
    render(<Harness initial={SAVED_KEY} />)

    await userEvent.click(screen.getByRole('button', { name: strings.settings.removeKey }))

    const field = await screen.findByLabelText(strings.settings.apiKey)
    expect(document.activeElement).toBe(field)
  })

  test('leaves the focus alone when the saved key is merely read from disk', () => {
    const store = (status: ApiKeyStatus | null): ApiKeyStore => ({
      status,
      save: () => Promise.resolve(true),
      clear: () => Promise.resolve()
    })
    const { rerender } = render(<ApiKeyField apiKey={store(null)} />)

    rerender(<ApiKeyField apiKey={store(SAVED_KEY)} />)

    expect(document.activeElement).toBe(document.body)
  })
})
