import type { ComponentProps, ReactNode } from 'react'

/** `live` is for the one control that ends what the microphone is hearing. */
type Variant = 'primary' | 'secondary' | 'quiet' | 'danger' | 'live'

/** Everything a `<button>` takes, `ref` included, so a caller can move focus to it. */
type Props = ComponentProps<'button'> & {
  variant?: Variant
  /** An icon shown before the label. */
  icon?: ReactNode
}

const BASE =
  'no-drag inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded-lg px-3.5 ' +
  'text-ui font-medium whitespace-nowrap [&>svg]:shrink-0 ' +
  'transition-[background-color,border-color,color,transform] duration-150 ease-out ' +
  'active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45'

const VARIANTS: Readonly<Record<Variant, string>> = {
  primary: 'bg-primary text-primary-ink hover:bg-primary-hover',
  secondary: 'bg-wash text-ink hover:bg-wash-strong',
  quiet: 'text-muted hover:bg-wash hover:text-ink',
  danger: 'border border-danger text-danger hover:bg-wash',
  live: 'bg-live text-live-ink hover:bg-live-hover'
}

export function Button({ variant = 'secondary', icon, className = '', children, ...rest }: Props) {
  return (
    <button type="button" className={`${BASE} ${VARIANTS[variant]} ${className}`} {...rest}>
      {icon}
      {children}
    </button>
  )
}
