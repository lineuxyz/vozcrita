import { describe, expect, test } from 'vitest'
import type { AppCommand } from '@shared/api'
import { createCommandRouter, type WindowControl } from './command-router'

interface FakeWindows {
  readonly control: WindowControl
  /** Everything asked of the window, in order. */
  readonly calls: string[]
}

type PageState = 'listening' | 'loading'

function fakeWindows(
  state: 'none' | 'hidden' | 'visible',
  page: PageState = 'listening'
): FakeWindows {
  const calls: string[] = []
  const control: WindowControl = {
    hasWindow: () => state !== 'none',
    isVisible: () => state === 'visible',
    isListening: () => state !== 'none' && page === 'listening',
    open: () => void calls.push('open'),
    revive: () => void calls.push('revive'),
    showInactive: () => void calls.push('showInactive'),
    showInFront: () => void calls.push('showInFront'),
    send: (command) => void calls.push(`send ${command}`)
  }
  return { control, calls }
}

describe('command router', () => {
  test('toggles a dictation in a window already on screen without touching the window', () => {
    const windows = fakeWindows('visible')

    createCommandRouter(windows.control).run('toggle-dictation')

    expect(windows.calls).toEqual(['send toggle-dictation'])
  })

  test('shows a hidden window without taking the keyboard, then toggles the dictation', () => {
    const windows = fakeWindows('hidden')

    createCommandRouter(windows.control).run('toggle-dictation')

    expect(windows.calls).toEqual(['showInactive', 'send toggle-dictation'])
  })

  test.each<AppCommand>(['toggle-dictation', 'start-meeting', 'open-settings'])(
    'opens a window when there is none and sends %s once its page is listening',
    (command) => {
      const windows = fakeWindows('none')
      const router = createCommandRouter(windows.control)

      router.run(command)
      const beforeListening = [...windows.calls]
      router.pageIsListening()

      expect(beforeListening).toEqual(['open'])
      expect(windows.calls).toEqual(['open', `send ${command}`])
    }
  )

  test('keeps a command for a page that is still loading, and revives a page that crashed', () => {
    const windows = fakeWindows('hidden', 'loading')
    const router = createCommandRouter(windows.control)

    router.run('open-settings')
    const beforeListening = [...windows.calls]
    router.pageIsListening()

    expect(beforeListening).toEqual(['revive', 'showInFront'])
    expect(windows.calls).toEqual(['revive', 'showInFront', 'send open-settings'])
  })

  test('delivers a kept command once, and only the last one asked for', () => {
    const windows = fakeWindows('visible', 'loading')
    const router = createCommandRouter(windows.control)

    router.run('open-settings')
    router.run('toggle-dictation')
    router.pageIsListening()
    router.pageIsListening()

    expect(windows.calls.filter((call) => call.startsWith('send'))).toEqual([
      'send toggle-dictation'
    ])
  })

  test('has nothing to deliver when a page starts listening unasked', () => {
    const windows = fakeWindows('visible')

    createCommandRouter(windows.control).pageIsListening()

    expect(windows.calls).toEqual([])
  })

  test.each<AppCommand>(['start-meeting', 'open-settings'])(
    'brings the window to the front before sending %s',
    (command) => {
      const hidden = fakeWindows('hidden')
      const visible = fakeWindows('visible')

      createCommandRouter(hidden.control).run(command)
      createCommandRouter(visible.control).run(command)

      expect(hidden.calls).toEqual(['showInFront', `send ${command}`])
      expect(visible.calls).toEqual(['showInFront', `send ${command}`])
    }
  )

  test.each<AppCommand>(['toggle-pause', 'stop-recording'])(
    'sends %s to the recording window as it is, hidden or not',
    (command) => {
      const hidden = fakeWindows('hidden')
      const visible = fakeWindows('visible')

      createCommandRouter(hidden.control).run(command)
      createCommandRouter(visible.control).run(command)

      expect(hidden.calls).toEqual([`send ${command}`])
      expect(visible.calls).toEqual([`send ${command}`])
    }
  )

  test.each<AppCommand>(['toggle-pause', 'stop-recording'])(
    'ignores %s when no page is listening, because then nothing is being recorded',
    (command) => {
      const none = fakeWindows('none')
      const loading = fakeWindows('visible', 'loading')
      const routers = [createCommandRouter(none.control), createCommandRouter(loading.control)]

      routers.forEach((router) => {
        router.run(command)
        router.pageIsListening()
      })

      expect(none.calls).toEqual([])
      expect(loading.calls).toEqual([])
    }
  )
})
