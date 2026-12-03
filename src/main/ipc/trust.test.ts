import { describe, expect, test } from 'vitest'
import { createTrustCheck } from './trust'

describe('trust check', () => {
  test('in a packaged app, trusts only the interface file that ships with it', () => {
    const isTrusted = createTrustCheck({
      devServerUrl: null,
      rendererFile: '/Applications/Vozcrita.app/Contents/Resources/app.asar/out/renderer/index.html'
    })

    expect(
      isTrusted(
        'file:///Applications/Vozcrita.app/Contents/Resources/app.asar/out/renderer/index.html'
      )
    ).toBe(true)
    expect(
      isTrusted(
        'file:///Applications/Vozcrita.app/Contents/Resources/app.asar/out/renderer/index.html#/x'
      )
    ).toBe(true)
    expect(isTrusted('file:///Users/someone/Downloads/page.html')).toBe(false)
    expect(isTrusted('https://example.com/')).toBe(false)
  })

  test('in development, trusts only the local dev server', () => {
    const isTrusted = createTrustCheck({
      devServerUrl: 'http://localhost:5173',
      rendererFile: '/project/out/renderer/index.html'
    })

    expect(isTrusted('http://localhost:5173/')).toBe(true)
    expect(isTrusted('http://localhost:5173/index.html?x=1')).toBe(true)
    expect(isTrusted('http://localhost:9999/')).toBe(false)
    expect(isTrusted('https://localhost.evil.example/')).toBe(false)
  })

  test('never trusts something that is not a URL', () => {
    const isTrusted = createTrustCheck({ devServerUrl: null, rendererFile: '/app/index.html' })

    expect(isTrusted('')).toBe(false)
    expect(isTrusted('not a url')).toBe(false)
  })
})
