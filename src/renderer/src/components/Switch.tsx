import { useId } from 'react'
import { SETTING_COLUMNS } from './SettingRow'

type Props = {
  label: string
  hint?: string
  isOn: boolean
  onChange: (isOn: boolean) => void
}

/**
 * An on/off setting, laid out like the other rows of the settings: the whole
 * row is the control, so its label and explanation can be clicked too.
 */
export function Switch({ label, hint, isOn, onChange }: Props) {
  const labelId = useId()
  const hintId = useId()

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isOn}
      aria-labelledby={labelId}
      aria-describedby={hint ? hintId : undefined}
      onClick={() => onChange(!isOn)}
      className={`grid w-full grid-cols-[minmax(0,1fr)_auto] items-start gap-x-10 py-5 text-left ${SETTING_COLUMNS}`}
    >
      <span className="min-w-0">
        <span id={labelId} className="block text-ui font-medium text-ink">
          {label}
        </span>
        {hint && (
          <span id={hintId} className="mt-1 block text-meta text-pretty text-muted">
            {hint}
          </span>
        )}
      </span>
      <span
        aria-hidden="true"
        className={
          'flex h-5.5 w-9 shrink-0 items-center justify-self-end rounded-full border px-0.5 ' +
          'transition-[background-color,border-color] duration-150 ease-out @2xl:justify-self-start ' +
          (isOn ? 'border-primary bg-primary' : 'border-field bg-transparent')
        }
      >
        <span
          className={
            'size-4 rounded-full transition-transform duration-150 ease-out ' +
            (isOn ? 'translate-x-3.5 bg-primary-ink' : 'translate-x-0 bg-field')
          }
        />
      </span>
    </button>
  )
}
