import { Download } from 'lucide-react'
import type { SpeechModelStatus } from '@shared/api'
import { formatBytes, formatPercent } from '../lib/format'
import { strings } from '../strings'
import { Button } from './Button'

type Props = {
  model: SpeechModelStatus
  onDownload: () => void
  /** Opens the settings, where a smaller model can be chosen. */
  onChooseAnother?: () => void
}

/** Shown until the speech model is on disk: what it is, how big, and its download. */
export function ModelSetup({ model, onDownload, onChooseAnother }: Props) {
  const isDownloading = model.state === 'downloading'
  const hasFailed = model.state === 'failed'

  return (
    <div className="animate-arrive flex flex-col items-start gap-4">
      <div>
        {/* Second level: the home screen it appears on carries the page's own heading. */}
        <h2 className="text-read font-semibold text-balance text-ink">{strings.model.title}</h2>
        <p className="mt-1.5 max-w-prose text-ui text-pretty text-muted">{strings.model.body}</p>
      </div>

      {isDownloading ? (
        <div className="w-full max-w-sm" role="status">
          <p className="text-ui text-ink tabular-nums">
            {strings.model.downloading(formatPercent(model.progress))}
          </p>
          <progress
            value={model.progress}
            max={1}
            aria-label={model.label}
            className="mt-2 h-1.5 w-full appearance-none overflow-hidden rounded-full bg-line [&::-webkit-progress-bar]:bg-line [&::-webkit-progress-value]:bg-primary"
          />
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            icon={<Download aria-hidden="true" className="size-4" />}
            onClick={onDownload}
          >
            {hasFailed ? strings.model.retry : strings.model.download(formatBytes(model.sizeBytes))}
          </Button>
          {onChooseAnother && (
            <Button variant="quiet" onClick={onChooseAnother}>
              {strings.model.choose}
            </Button>
          )}
        </div>
      )}

      {hasFailed && (
        <p role="alert" className="text-ui text-danger">
          {strings.model.failed}
        </p>
      )}
    </div>
  )
}
