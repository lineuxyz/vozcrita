import { useId } from 'react'
import type { SpeechModelStatus } from '@shared/api'
import { SPEECH_MODEL_CATALOG, type SpeechModelId } from '@shared/settings'
import { formatBytes, formatPercent } from '../lib/format'
import { strings } from '../strings'
import { Button } from './Button'
import { SettingRow } from './SettingRow'

type Props = {
  selectedId: SpeechModelId
  /** Status of the selected model; null while it is being read. */
  status: SpeechModelStatus | null
  onSelect: (id: SpeechModelId) => void
  onDownload: () => void
}

type StateProps = Pick<Props, 'status' | 'onDownload'>

function ModelState({ status, onDownload }: StateProps) {
  if (!status) return null
  if (status.state === 'ready') return <p className="text-meta text-muted">{strings.model.ready}</p>
  if (status.state === 'downloading') {
    return (
      <p role="status" className="text-meta text-ink tabular-nums">
        {strings.model.downloading(formatPercent(status.progress))}
      </p>
    )
  }
  return (
    <div className="flex flex-col items-start gap-2">
      {status.state === 'failed' && (
        <p role="alert" className="text-meta text-danger">
          {strings.model.failed}
        </p>
      )}
      <Button variant="primary" onClick={onDownload}>
        {status.state === 'failed'
          ? strings.model.retry
          : strings.model.download(formatBytes(status.sizeBytes))}
      </Button>
    </div>
  )
}

/** Chooses which local speech model transcribes, and downloads it when missing. */
export function SpeechModelPicker({ selectedId, status, onSelect, onDownload }: Props) {
  const labelId = useId()

  return (
    <SettingRow
      label={strings.settings.speechModel}
      labelId={labelId}
      hint={strings.settings.speechModelHint}
    >
      <div role="radiogroup" aria-labelledby={labelId} className="flex flex-col gap-0.5">
        {SPEECH_MODEL_CATALOG.map((model) => {
          const isSelected = model.id === selectedId
          return (
            <div key={model.id} className={`rounded-lg px-3 py-2.5 ${isSelected ? 'bg-wash' : ''}`}>
              <label className="flex items-start gap-3">
                <input
                  type="radio"
                  name="speech-model"
                  checked={isSelected}
                  onChange={() => onSelect(model.id)}
                  className="mt-0.5 size-4 shrink-0 accent-(--primary)"
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-3 text-ui text-ink">
                    <span className="font-medium">{model.label}</span>
                    <span className="shrink-0 text-meta text-muted tabular-nums">
                      {formatBytes(model.sizeBytes)}
                    </span>
                  </span>
                  <span className="mt-0.5 block text-meta text-pretty text-muted">
                    {model.hint}
                  </span>
                </span>
              </label>
              {isSelected && status && (
                <div className="mt-2 pl-7">
                  <ModelState status={status} onDownload={onDownload} />
                </div>
              )}
            </div>
          )
        })}
      </div>
    </SettingRow>
  )
}
