import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject
} from 'react'
import type { AppInfo } from '@shared/api'
import type { ApiKeyStore } from '../hooks/useApiKey'
import { acceleratorFromKeys, shortcutKeys, shortcutLabel } from '../lib/shortcut'
import { strings } from '../strings'
import { Button } from './Button'
import { Keys } from './Keys'
import { SettingRow } from './SettingRow'

type SectionProps = {
  title: string
  /** One line on what the section is about. */
  about?: string
  children: ReactNode
}

/** A group of settings under one heading, its rows parted by hairlines. */
export function SettingsSection({ title, about, children }: SectionProps) {
  return (
    <section className="mt-11">
      <h2 className="text-read font-semibold text-ink">{title}</h2>
      {about && <p className="mt-0.5 text-meta text-muted">{about}</p>}
      <div className="mt-4 divide-y divide-line border-t border-line">{children}</div>
    </section>
  )
}

type Choice = {
  readonly value: string
  readonly label: string
}

type SelectProps = {
  label: string
  hint?: string
  value: string
  choices: readonly Choice[]
  onChange: (value: string) => void
}

export function SelectField({ label, hint, value, choices, onChange }: SelectProps) {
  const id = useId()
  return (
    <SettingRow label={label} hint={hint} labelFor={id}>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="field"
      >
        {choices.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.label}
          </option>
        ))}
      </select>
    </SettingRow>
  )
}

type ApiKeyProps = {
  apiKey: ApiKeyStore
}

/** Says whether the next change of the stored key is one the person makes here. */
type ExpectChange = (isExpected: boolean) => void

/**
 * Saving or removing the key swaps the form for the "saved" row or back, and the
 * control that was pressed goes away with it. This hands the focus to the control
 * that took its place, but only for a change made here, never for the first read.
 */
function useKeyFocus(
  hasKey: boolean,
  field: RefObject<HTMLElement | null>,
  removeButton: RefObject<HTMLElement | null>
): ExpectChange {
  const isChangeExpected = useRef(false)

  useEffect(() => {
    if (!isChangeExpected.current) return
    isChangeExpected.current = false
    const replacement = hasKey ? removeButton.current : field.current
    replacement?.focus()
  }, [hasKey, field, removeButton])

  return useCallback((isExpected: boolean): void => {
    isChangeExpected.current = isExpected
  }, [])
}

/** Stores or removes the Anthropic key. The key itself is never shown again once saved. */
export function ApiKeyField({ apiKey }: ApiKeyProps) {
  const [draft, setDraft] = useState('')
  const [wasRefused, setWasRefused] = useState(false)
  const saved = apiKey.status?.present ? apiKey.status.hint : null
  const field = useRef<HTMLInputElement>(null)
  const removeButton = useRef<HTMLButtonElement>(null)
  const expectChange = useKeyFocus(saved !== null, field, removeButton)

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault()
    expectChange(true)
    const isSaved = await apiKey.save(draft)
    setWasRefused(!isSaved)
    if (isSaved) {
      setDraft('')
      return
    }
    expectChange(false)
    // The key has to be corrected, so the person is taken back to it.
    field.current?.focus()
  }

  function handleRemove(): void {
    expectChange(true)
    void apiKey.clear()
  }

  if (saved) {
    return (
      <SettingRow label={strings.settings.apiKey} hint={strings.settings.apiKeyHelp}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="min-w-0 flex-1 text-ui text-ink">{strings.settings.apiKeySaved(saved)}</p>
          <Button ref={removeButton} onClick={handleRemove}>
            {strings.settings.removeKey}
          </Button>
        </div>
      </SettingRow>
    )
  }

  return (
    <SettingRow
      label={strings.settings.apiKey}
      labelFor="api-key"
      hint={<span id="api-key-help">{strings.settings.apiKeyHelp}</span>}
    >
      <form onSubmit={(event) => void handleSubmit(event)} className="flex gap-2">
        <input
          ref={field}
          id="api-key"
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={strings.settings.apiKeyPlaceholder}
          aria-describedby={wasRefused ? 'api-key-error api-key-help' : 'api-key-help'}
          aria-invalid={wasRefused}
          className="field min-w-0 flex-1 cursor-text font-mono select-text"
        />
        <Button type="submit" variant="primary" disabled={draft.trim().length === 0}>
          {strings.settings.saveKey}
        </Button>
      </form>
      {/* Not there until the key is refused: an alert is announced when it appears. */}
      {wasRefused && (
        <p id="api-key-error" role="alert" className="mt-2 text-meta text-pretty text-danger">
          {strings.settings.apiKeyInvalid}
        </p>
      )}
    </SettingRow>
  )
}

type ShortcutProps = {
  accelerator: string
  platform: AppInfo['platform']
  onChange: (accelerator: string) => void
}

/** Shows the global shortcut and lets the person press a new one. */
export function ShortcutField({ accelerator, platform, onChange }: ShortcutProps) {
  const [isListening, setIsListening] = useState(false)

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>): void {
    if (!isListening) return
    if (event.key === 'Escape') {
      event.preventDefault()
      setIsListening(false)
      return
    }
    // Only a usable combination is taken. Tab, Enter and Space keep their meaning,
    // so the keyboard can always leave the button or press it again to cancel.
    const next = acceleratorFromKeys(event, platform)
    if (!next) return
    event.preventDefault()
    setIsListening(false)
    onChange(next)
  }

  return (
    <SettingRow label={strings.settings.shortcut} hint={strings.settings.shortcutHint}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="flex min-h-9 min-w-0 flex-1 items-center text-ui text-ink" aria-live="polite">
          {isListening ? (
            strings.settings.shortcutListening
          ) : (
            <>
              <span className="sr-only">{shortcutLabel(accelerator, platform)}</span>
              <span aria-hidden="true" className="flex">
                <Keys keys={shortcutKeys(accelerator, platform)} />
              </span>
            </>
          )}
        </p>
        <Button
          variant={isListening ? 'primary' : 'secondary'}
          onKeyDown={handleKeyDown}
          onBlur={() => setIsListening(false)}
          onClick={() => setIsListening((current) => !current)}
        >
          {isListening ? strings.settings.shortcutCancel : strings.settings.shortcutChange}
        </Button>
      </div>
    </SettingRow>
  )
}
