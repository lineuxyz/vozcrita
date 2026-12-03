import { defineConfig } from '@playwright/test'

/**
 * End-to-end tests drive the built Electron app, so run `npm run build` first
 * (`npm run test:e2e` does both). One worker: each test opens its own app window.
 */
export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  outputDir: 'e2e/.results'
})
