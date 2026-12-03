import type { ReactNode } from 'react'
import { CircleAlert, Info } from 'lucide-react'

type Props = {
  tone?: 'info' | 'problem'
  children: ReactNode
  /** A button that lets the person act on the notice. */
  action?: ReactNode
}

/** A short message inside the page: something to know, or something that went wrong. */
export function Notice({ tone = 'info', children, action }: Props) {
  const Icon = tone === 'problem' ? CircleAlert : Info
  return (
    <div
      role={tone === 'problem' ? 'alert' : 'status'}
      className="animate-arrive flex items-start gap-3 rounded-lg bg-surface px-4 py-3 text-ui text-ink"
    >
      <Icon
        aria-hidden="true"
        className={`mt-0.5 size-4 shrink-0 ${tone === 'problem' ? 'text-danger' : 'text-muted'}`}
      />
      <p className="min-w-0 flex-1 text-pretty">{children}</p>
      {action}
    </div>
  )
}
