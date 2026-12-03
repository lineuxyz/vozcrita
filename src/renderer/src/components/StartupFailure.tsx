import { strings } from '../strings'
import { Button } from './Button'

type Props = {
  onRetry: () => void
}

/** Shown instead of an empty window when the app cannot read what it needs to start. */
export function StartupFailure({ onRetry }: Props) {
  return (
    <main className="drag flex h-screen flex-col items-center justify-center gap-5 px-10 text-center">
      <div role="alert" className="max-w-md">
        <h1 className="text-title font-semibold tracking-[-0.015em] text-balance text-ink">
          {strings.startup.failedTitle}
        </h1>
        <p className="mt-2 text-ui text-pretty text-muted">{strings.startup.failedBody}</p>
      </div>
      <Button variant="primary" onClick={onRetry}>
        {strings.startup.retry}
      </Button>
    </main>
  )
}
