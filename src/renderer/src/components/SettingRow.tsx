import type { ReactNode } from 'react'

/**
 * The two columns of a settings row once the page is wide enough for them: what
 * the setting is on the left, its control on the right. Narrower than that, the
 * control goes under its label. The page declares the container these measure.
 */
export const SETTING_COLUMNS = '@2xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]'

type Props = {
  label: string
  /** A sentence on what the setting does or what to choose. */
  hint?: ReactNode
  /** The id of the control, when it is a single field the label should name. */
  labelFor?: string
  /** An id for the label, for a group of controls to be named by it. */
  labelId?: string
  children: ReactNode
}

/** One setting: its name and explanation beside the control that changes it. */
export function SettingRow({ label, hint, labelFor, labelId, children }: Props) {
  return (
    <div className={`grid gap-x-10 gap-y-3 py-5 ${SETTING_COLUMNS}`}>
      <div className="min-w-0">
        {labelFor ? (
          <label htmlFor={labelFor} className="block text-ui font-medium text-ink">
            {label}
          </label>
        ) : (
          <p id={labelId} className="text-ui font-medium text-ink">
            {label}
          </p>
        )}
        {hint && <p className="mt-1 text-meta text-pretty text-muted">{hint}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  )
}
