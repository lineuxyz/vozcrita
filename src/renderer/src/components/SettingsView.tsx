import { useState } from 'react'
import type { AppInfo, SpeechModelStatus } from '@shared/api'
import {
  POLISH_MODELS,
  SPEECH_LANGUAGES,
  type PolishStyle,
  type Settings,
  type SettingsPatch,
  type Theme
} from '@shared/settings'
import type { ApiKeyStore } from '../hooks/useApiKey'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { useFocusOnMount } from '../hooks/useFocusOnMount'
import { strings } from '../strings'
import { Notice } from './Notice'
import { Segmented } from './Segmented'
import { SettingRow } from './SettingRow'
import { ApiKeyField, SelectField, SettingsSection, ShortcutField } from './SettingsParts'
import { SpeechModelPicker } from './SpeechModelPicker'
import { Switch } from './Switch'

type Props = {
  settings: Settings
  info: AppInfo
  apiKey: ApiKeyStore
  modelStatus: SpeechModelStatus | null
  /** Saves a change; resolves to false when it could not be saved. */
  onUpdate: (patch: SettingsPatch) => Promise<boolean>
  onDownloadModel: () => void
}

const LANGUAGE_CHOICES = SPEECH_LANGUAGES.map((language) => ({
  value: language.code,
  label: language.label
}))
const MODEL_CHOICES = POLISH_MODELS.map((model) => ({
  value: model.id,
  label: `${model.label}: ${model.hint}`
}))
const STYLE_OPTIONS = (['clean', 'faithful'] as const).map((style) => ({
  value: style,
  label: strings.styles[style].label
}))
const THEME_OPTIONS = (['system', 'light', 'dark'] as const).map((theme) => ({
  value: theme,
  label: strings.themes[theme]
}))

/** Every preference, on one page, saved as soon as it is changed. */
export function SettingsView({
  settings,
  info,
  apiKey,
  modelStatus,
  onUpdate,
  onDownloadModel
}: Props) {
  const [hasSaveFailed, setHasSaveFailed] = useState(false)
  const heading = useFocusOnMount<HTMLHeadingElement>()

  useDocumentTitle(strings.settings.title)

  function save(patch: SettingsPatch): void {
    void onUpdate(patch).then((isSaved) => setHasSaveFailed(!isSaved))
  }

  return (
    <section aria-labelledby="settings-title" className="flex h-full min-w-0 flex-1 flex-col">
      <header className="drag h-(--titlebar) min-h-6 shrink-0" />
      <div className="min-h-0 flex-1 overflow-y-auto px-(--gutter) [scrollbar-gutter:stable_both-edges]">
        {/* The container the rows measure to decide between one column and two. */}
        <div className="@container mx-auto max-w-(--measure-wide) pt-2 pb-20">
          {/* Focused when the page opens, by script only, so it shows no focus ring. */}
          <h1
            ref={heading}
            id="settings-title"
            tabIndex={-1}
            className="text-title font-semibold tracking-[-0.015em] text-ink outline-none"
          >
            {strings.settings.title}
          </h1>
          {hasSaveFailed && (
            <div className="pt-6">
              <Notice tone="problem">{strings.settings.saveFailed}</Notice>
            </div>
          )}

          <SettingsSection title={strings.settings.speech} about={strings.settings.speechAbout}>
            <SelectField
              label={strings.settings.language}
              hint={strings.settings.languageHint}
              value={settings.language}
              choices={LANGUAGE_CHOICES}
              onChange={(language) => save({ language: language as Settings['language'] })}
            />
            <SpeechModelPicker
              selectedId={settings.speechModel}
              status={modelStatus}
              onSelect={(speechModel) => save({ speechModel })}
              onDownload={onDownloadModel}
            />
          </SettingsSection>

          <SettingsSection title={strings.settings.polish} about={strings.settings.polishAbout}>
            <Switch
              label={strings.settings.polishToggle}
              hint={strings.settings.polishHint}
              isOn={settings.polishEnabled}
              onChange={(polishEnabled) => save({ polishEnabled })}
            />
            <ApiKeyField apiKey={apiKey} />
            <SettingRow
              label={strings.settings.style}
              hint={strings.styles[settings.polishStyle].hint}
            >
              <Segmented
                label={strings.settings.style}
                options={STYLE_OPTIONS}
                value={settings.polishStyle}
                onChange={(polishStyle: PolishStyle) => save({ polishStyle })}
              />
            </SettingRow>
            <SelectField
              label={strings.settings.polishModel}
              hint={strings.settings.polishModelHint}
              value={settings.polishModel}
              choices={MODEL_CHOICES}
              onChange={(polishModel) =>
                save({ polishModel: polishModel as Settings['polishModel'] })
              }
            />
          </SettingsSection>

          <SettingsSection title={strings.settings.dictation}>
            <ShortcutField
              accelerator={settings.dictationShortcut}
              platform={info.platform}
              onChange={(dictationShortcut) => save({ dictationShortcut })}
            />
            <Switch
              label={strings.settings.copyWhenDone}
              hint={strings.settings.copyWhenDoneHint}
              isOn={settings.copyWhenDone}
              onChange={(copyWhenDone) => save({ copyWhenDone })}
            />
          </SettingsSection>

          <SettingsSection title={strings.settings.meetings}>
            <Switch
              label={strings.settings.meetingDetection}
              hint={strings.settings.meetingDetectionHint}
              isOn={settings.meetingDetection}
              onChange={(meetingDetection) => save({ meetingDetection })}
            />
          </SettingsSection>

          <SettingsSection title={strings.settings.appearance}>
            <SettingRow label={strings.settings.theme} hint={strings.settings.themeHint}>
              <Segmented
                label={strings.settings.theme}
                options={THEME_OPTIONS}
                value={settings.theme}
                onChange={(theme: Theme) => save({ theme })}
              />
            </SettingRow>
          </SettingsSection>

          <p className="mt-12 border-t border-line pt-5 text-meta text-muted">
            {strings.settings.version(info.version)}
          </p>
        </div>
      </div>
    </section>
  )
}
