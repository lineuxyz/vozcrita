import { expect, test } from '@playwright/test'
import { launchApp, type LaunchedApp } from './launch'

/** Quitting frees the speech model and closes the database first; that takes moments, not seconds. */
const QUIT_TIMEOUT_MS = 5000

let launched: LaunchedApp

test.beforeEach(async () => {
  launched = await launchApp()
})

test.afterEach(async () => {
  await launched.app.close()
})

test('on first run, offers to download the speech model before anything can be recorded', async () => {
  const { window } = launched

  await expect(window.getByRole('heading', { name: 'Falta baixar o modelo de voz' })).toBeVisible()
  await expect(window.getByRole('button', { name: /Baixar modelo \(574 MB\)/ })).toBeEnabled()
  await expect(window.getByRole('button', { name: 'Começar ditado' })).toBeDisabled()
  await expect(window.getByRole('button', { name: 'Gravar reunião' })).toBeDisabled()
  await expect(
    window.getByText('O que você ditar fica guardado aqui, só neste computador.')
  ).toBeVisible()
})

test('without the speech model, the way back from the settings still works', async () => {
  const { window } = launched
  const setupHeading = window.getByRole('heading', { name: 'Falta baixar o modelo de voz' })

  await window.getByRole('button', { name: 'Ajustes' }).click()
  await expect(setupHeading).toBeHidden()
  await window.getByRole('button', { name: /Novo ditado/ }).click()

  await expect(setupHeading).toBeVisible()
})

test('settings are saved as they change and survive a restart', async () => {
  const { window, app, userDataDir } = launched

  await window.getByRole('button', { name: 'Ajustes' }).click()
  await window.getByRole('radio', { name: 'Base' }).check()
  await expect(window.getByRole('button', { name: /Baixar modelo \(82 MB\)/ })).toBeVisible()
  await window.getByRole('switch', { name: /Copiar o texto ao terminar/ }).click()
  await app.close()

  launched = await launchApp({ userDataDir })
  await launched.window.getByRole('button', { name: 'Ajustes' }).click()

  await expect(launched.window.getByRole('radio', { name: 'Base' })).toBeChecked()
  await expect(
    launched.window.getByRole('switch', { name: /Copiar o texto ao terminar/ })
  ).not.toBeChecked()
})

test('refuses an API key that is not an Anthropic key', async () => {
  const { window } = launched

  await window.getByRole('button', { name: 'Ajustes' }).click()
  await window.getByLabel('Chave da Anthropic').fill('not-a-key')
  await window.getByRole('button', { name: 'Salvar chave' }).click()

  await expect(
    window.getByText('Isso não parece uma chave da Anthropic.', { exact: false })
  ).toBeVisible()
})

test('quits the first time the system asks it to', async () => {
  const { app } = launched
  const hasQuit = app.waitForEvent('close', { timeout: QUIT_TIMEOUT_MS })

  // The way the system asks (logging out, Quit in the Dock or the menu): from
  // outside the app's own code, which a call to `app.quit()` here would not be.
  app.process().kill('SIGTERM')

  await hasQuit
})
