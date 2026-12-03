import { StartupFailure } from './components/StartupFailure'
import { Workspace } from './components/Workspace'
import { useAppInfo } from './hooks/useAppInfo'
import { useSettings } from './hooks/useSettings'

/** Reads what the app cannot start without, then hands over to the workspace. */
export default function App() {
  const settings = useSettings()
  const app = useAppInfo()

  if (settings.hasFailed || app.hasFailed) {
    const retry = (): void => {
      if (settings.hasFailed) settings.retry()
      if (app.hasFailed) app.retry()
    }
    return <StartupFailure onRetry={retry} />
  }

  // Both reads answer within milliseconds; the window is empty only for that long.
  if (!settings.settings || !app.info) return null

  return (
    <Workspace settings={settings.settings} info={app.info} onUpdateSettings={settings.update} />
  )
}
