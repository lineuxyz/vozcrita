import { join } from 'node:path'
import type { MenuItemConstructorOptions } from 'electron'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { AppCommand, RecorderStatus } from '@shared/api'
import { createAppTray, type AppTray, type TrayOptions } from './tray'

/** A stand-in for Electron: a tray that remembers what it was told, and images by file name. */
const electron = vi.hoisted(() => {
  const world = {
    trays: [] as FakeTray[],
    /** Image files that "do not exist" or cannot be read. */
    unreadableImages: new Set<string>(),
    creationError: null as Error | null,
    menuError: null as Error | null
  }

  class FakeTray {
    toolTip = ''
    readonly titles: string[] = []
    readonly menus: unknown[][] = []
    readonly listeners = new Map<string, () => void>()

    constructor(readonly image: { readonly path: string }) {
      if (world.creationError) throw world.creationError
      world.trays.push(this)
    }

    setToolTip(toolTip: string): void {
      this.toolTip = toolTip
    }

    setTitle(title: string): void {
      this.titles.push(title)
    }

    setContextMenu(menu: { readonly template: unknown[] }): void {
      if (world.menuError) throw world.menuError
      this.menus.push(menu.template)
    }

    on(event: string, listener: () => void): this {
      this.listeners.set(event, listener)
      return this
    }
  }

  return { world, FakeTray }
})

vi.mock('electron', () => ({
  Tray: electron.FakeTray,
  Menu: { buildFromTemplate: (template: unknown[]) => ({ template }) },
  nativeImage: {
    createFromPath: (path: string) => ({
      path,
      isEmpty: () => [...electron.world.unreadableImages].some((name) => path.endsWith(name))
    })
  }
}))

const IMAGES = join('/app', 'resources')
const SHORTCUT = 'CommandOrControl+Shift+Space'
const IDLE: RecorderStatus = { phase: 'idle', kind: null }
const RECORDING: RecorderStatus = { phase: 'recording', kind: 'dictation' }

interface Built {
  readonly appTray: AppTray
  readonly commands: AppCommand[]
  readonly errors: string[]
  /** How many times each of these was asked for. */
  readonly counts: { showWindow: number; quit: number }
}

function build(platform: NodeJS.Platform, patch: Partial<TrayOptions> = {}): Built {
  const commands: AppCommand[] = []
  const errors: string[] = []
  const counts = { showWindow: 0, quit: 0 }
  const appTray = createAppTray({
    imagesDirectory: IMAGES,
    platform,
    logger: { info: () => undefined, error: (message) => void errors.push(message) },
    initial: { status: IDLE, canRecord: true, shortcut: SHORTCUT },
    onCommand: (command) => void commands.push(command),
    onShowWindow: () => void (counts.showWindow += 1),
    onQuit: () => void (counts.quit += 1),
    ...patch
  })
  return { appTray, commands, errors, counts }
}

function theTray(): InstanceType<typeof electron.FakeTray> {
  const tray = electron.world.trays.at(-1)
  if (!tray) throw new Error('No tray was created')
  return tray
}

function currentMenu(): MenuItemConstructorOptions[] {
  return (theTray().menus.at(-1) ?? []) as MenuItemConstructorOptions[]
}

function entry(label: string): MenuItemConstructorOptions {
  const found = currentMenu().find((item) => item.label === label)
  if (!found) throw new Error(`No menu item "${label}"`)
  return found
}

function press(label: string): void {
  ;(entry(label).click as () => void)()
}

describe('app tray', () => {
  beforeEach(() => {
    electron.world.trays.length = 0
    electron.world.unreadableImages.clear()
    electron.world.creationError = null
    electron.world.menuError = null
  })

  test('shows the state it starts in as hover text and as a menu', () => {
    const { appTray } = build('linux')

    expect(appTray.isAvailable).toBe(true)
    expect(theTray().toolTip).toBe('Vozcrita – Pronto para ouvir')
    expect(currentMenu().map((item) => item.label ?? item.type)).toEqual([
      'Pronto para ouvir',
      'Novo ditado',
      'Gravar reunião',
      'separator',
      'Abrir o Vozcrita',
      'Ajustes…',
      'separator',
      'Sair do Vozcrita'
    ])
  })

  test('greys out the line that says the state, and recording while it is not possible', () => {
    build('linux', { initial: { status: IDLE, canRecord: false, shortcut: SHORTCUT } })

    expect(entry('Falta baixar o modelo de voz').enabled).toBe(false)
    expect(entry('Novo ditado').enabled).toBe(false)
    expect(entry('Gravar reunião').enabled).toBe(false)
    expect(entry('Ajustes…').enabled).toBe(true)
  })

  test('shows the dictation shortcut beside its item without binding it a second time', () => {
    build('win32')

    expect(entry('Novo ditado')).toMatchObject({
      accelerator: SHORTCUT,
      registerAccelerator: false
    })
    expect(entry('Gravar reunião')).not.toHaveProperty('accelerator')
    expect(entry('Ajustes…')).not.toHaveProperty('accelerator')
  })

  test('sends the command of the item the person picks', () => {
    const { appTray, commands } = build('darwin')

    press('Novo ditado')
    press('Gravar reunião')
    press('Ajustes…')
    appTray.update({ status: RECORDING })
    press('Pausar')
    press('Terminar ditado')

    expect(commands).toEqual([
      'toggle-dictation',
      'start-meeting',
      'open-settings',
      'toggle-pause',
      'stop-recording'
    ])
  })

  test('opens the window or quits the app from the menu', () => {
    const { commands, counts } = build('linux')

    press('Abrir o Vozcrita')
    press('Sair do Vozcrita')

    expect(counts).toEqual({ showWindow: 1, quit: 1 })
    expect(commands).toEqual([])
  })

  test('follows the recording, the shortcut and the speech model', () => {
    const { appTray } = build('linux')

    appTray.update({ status: RECORDING })
    const whileRecording = { toolTip: theTray().toolTip, stop: entry('Terminar ditado') }
    appTray.update({ status: IDLE, shortcut: 'Alt+D', canRecord: false })

    expect(whileRecording.toolTip).toBe('Vozcrita – Gravando ditado')
    expect(whileRecording.stop.accelerator).toBe(SHORTCUT)
    expect(theTray().toolTip).toBe('Vozcrita – Falta baixar o modelo de voz')
    expect(entry('Novo ditado')).toMatchObject({ accelerator: 'Alt+D', enabled: false })
  })

  test('rebuilds the menu only when something actually changed', () => {
    const { appTray } = build('linux')

    appTray.update({ status: { phase: 'idle', kind: null } })
    appTray.update({ canRecord: true })
    appTray.update({ shortcut: SHORTCUT })
    const afterNoChange = theTray().menus.length
    appTray.update({ status: RECORDING })

    expect(afterNoChange).toBe(1)
    expect(theTray().menus.length).toBe(2)
  })

  describe('on macOS', () => {
    test('uses the template image, which the system colours to match the menu bar', () => {
      build('darwin')

      expect(theTray().image.path).toBe(join(IMAGES, 'trayTemplate.png'))
    })

    test('writes the recording state beside the icon and clears it afterwards', () => {
      const { appTray } = build('darwin')

      appTray.update({ status: RECORDING })
      appTray.update({ status: { phase: 'paused', kind: 'dictation' } })
      appTray.update({ status: IDLE })

      expect(theTray().titles).toEqual(['', ' Gravando', ' Em pausa', ''])
    })

    test('leaves the click to the system, which opens the menu', () => {
      build('darwin')

      expect(theTray().listeners.has('click')).toBe(false)
    })
  })

  describe('on Windows', () => {
    test('uses the icon file, which holds a sharp image for every screen scale', () => {
      build('win32')

      expect(theTray().image.path).toBe(join(IMAGES, 'tray.ico'))
    })

    test('falls back to the PNG when the icon file cannot be read', () => {
      electron.world.unreadableImages.add('tray.ico')

      build('win32')

      expect(theTray().image.path).toBe(join(IMAGES, 'tray.png'))
    })

    test('shows the window on a left click, and writes nothing beside the icon', () => {
      const { appTray, counts } = build('win32')

      theTray().listeners.get('click')?.()
      appTray.update({ status: RECORDING })

      expect(counts.showWindow).toBe(1)
      expect(theTray().titles).toEqual([])
    })
  })

  describe('on Linux', () => {
    test('uses the colour PNG and offers the menu only', () => {
      build('linux')

      expect(theTray().image.path).toBe(join(IMAGES, 'tray.png'))
      expect(theTray().listeners.has('click')).toBe(false)
      expect(theTray().titles).toEqual([])
    })
  })

  describe('when the system has no tray', () => {
    test('logs it and carries on without one', () => {
      electron.world.creationError = new Error('no StatusNotifierWatcher')

      const { appTray, errors } = build('linux')

      expect(appTray.isAvailable).toBe(false)
      expect(errors).toHaveLength(1)
      expect(() => appTray.update({ status: RECORDING })).not.toThrow()
    })

    test('treats a missing image the same way instead of showing an invisible icon', () => {
      electron.world.unreadableImages.add('tray.png')

      const { appTray, errors } = build('linux')

      expect(appTray.isAvailable).toBe(false)
      expect(electron.world.trays).toEqual([])
      expect(errors).toHaveLength(1)
    })
  })

  test('logs a menu that cannot be rebuilt instead of failing whoever reported the change', () => {
    const { appTray, errors } = build('linux')
    electron.world.menuError = new Error('tray is gone')

    expect(() => appTray.update({ status: RECORDING })).not.toThrow()
    expect(errors).toHaveLength(1)
  })
})
