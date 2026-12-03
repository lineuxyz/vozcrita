import { Users } from 'lucide-react'
import { strings } from '../strings'
import { Button } from './Button'

type Props = {
  appName: string
  canRecord: boolean
  onRecord: () => void
  onDismiss: () => void
}

/** Offers to record a call the app noticed. Nothing is recorded until the person says so. */
export function MeetingBanner({ appName, canRecord, onRecord, onDismiss }: Props) {
  return (
    <div
      role="status"
      className="animate-arrive no-drag flex shrink-0 items-center gap-3 border-b border-line bg-surface py-2 pr-3 pl-(--gutter)"
    >
      <Users aria-hidden="true" className="size-4 shrink-0 text-muted" />
      <p className="min-w-0 flex-1 truncate text-ui text-ink">
        {strings.meetingBanner.detected(appName)}
      </p>
      <Button variant="quiet" onClick={onDismiss}>
        {strings.meetingBanner.dismiss}
      </Button>
      <Button variant="primary" disabled={!canRecord} onClick={onRecord}>
        {strings.meetingBanner.record}
      </Button>
    </div>
  )
}
