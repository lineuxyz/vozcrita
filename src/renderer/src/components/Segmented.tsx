import { useId } from 'react'

type Option<T extends string> = {
  readonly value: T
  readonly label: string
}

type Props<T extends string> = {
  /** What the group chooses, for screen readers. */
  label: string
  options: readonly Option<T>[]
  value: T
  onChange: (value: T) => void
}

const SEGMENT =
  'relative inline-flex min-h-8 items-center rounded-md px-3 text-ui font-medium whitespace-nowrap ' +
  'transition-[background-color,color,box-shadow] duration-150 ease-out ' +
  // The radio itself is invisible, so the segment around it wears the focus ring.
  'has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus'

// A hairline drawn as a shadow, so the chosen segment does not grow by its border.
const SELECTED = 'bg-raised text-ink shadow-[0_0_0_1px_var(--line)]'
const UNSELECTED = 'text-muted hover:text-ink'

/**
 * A small set of mutually exclusive choices shown side by side. They are native
 * radios, so the group is one Tab stop and the arrow keys move the choice.
 */
export function Segmented<T extends string>({ label, options, value, onChange }: Props<T>) {
  const groupName = useId()

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="no-drag inline-flex rounded-lg bg-wash p-0.5"
    >
      {options.map((option) => {
        const isSelected = option.value === value
        return (
          <label key={option.value} className={`${SEGMENT} ${isSelected ? SELECTED : UNSELECTED}`}>
            {/* Stretched over the whole segment so a click anywhere on it lands on the radio. */}
            <input
              type="radio"
              name={groupName}
              value={option.value}
              checked={isSelected}
              onChange={() => onChange(option.value)}
              className="absolute inset-0 m-0 size-full appearance-none opacity-0"
            />
            {option.label}
          </label>
        )
      })}
    </div>
  )
}
