// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { Segmented } from './Segmented'

const THEMES = [
  { value: 'system', label: 'Sistema' },
  { value: 'light', label: 'Claro' },
  { value: 'dark', label: 'Escuro' }
] as const

type Theme = (typeof THEMES)[number]['value']

function renderThemes(value: Theme, onChange: (value: Theme) => void = () => undefined): void {
  render(
    <>
      <Segmented label="Tema" options={THEMES} value={value} onChange={onChange} />
      <button type="button">Depois</button>
    </>
  )
}

function isChecked(name: string): boolean {
  return screen.getByRole<HTMLInputElement>('radio', { name }).checked
}

describe('Segmented', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  test('offers its options as one named group of radios with the current one checked', () => {
    renderThemes('light')

    expect(screen.getByRole('radiogroup', { name: 'Tema' })).toBeDefined()
    expect(screen.getAllByRole('radio')).toHaveLength(THEMES.length)
    expect(isChecked('Claro')).toBe(true)
    expect(isChecked('Escuro')).toBe(false)
  })

  test('chooses an option when it is clicked', async () => {
    const onChange = vi.fn()
    renderThemes('system', onChange)

    await userEvent.click(screen.getByRole('radio', { name: 'Escuro' }))

    expect(onChange).toHaveBeenCalledWith('dark')
  })

  test('is a single Tab stop, on the chosen option', async () => {
    renderThemes('light')

    await userEvent.tab()
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Claro' }))

    await userEvent.tab()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Depois' }))
  })

  test('moves the choice with the arrow keys', async () => {
    // jsdom has no CSS.escape, which user-event needs to find the other radios of the
    // group. The group's name sits inside a quoted attribute selector, so it needs none.
    vi.stubGlobal('CSS', { escape: (value: string): string => value })
    const onChange = vi.fn()
    renderThemes('light', onChange)
    await userEvent.tab()

    await userEvent.keyboard('{ArrowRight}')

    expect(onChange).toHaveBeenCalledWith('dark')
  })

  test('keeps two groups on one page independent of each other', () => {
    render(
      <>
        <Segmented label="Tema" options={THEMES} value="dark" onChange={() => undefined} />
        <Segmented label="Outro tema" options={THEMES} value="light" onChange={() => undefined} />
      </>
    )

    const checked = screen.getAllByRole<HTMLInputElement>('radio').filter((radio) => radio.checked)

    expect(checked.map((radio) => radio.value)).toEqual(['dark', 'light'])
  })
})
