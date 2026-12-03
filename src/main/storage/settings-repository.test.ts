import { beforeEach, describe, expect, test } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/settings'
import { openDatabase, type AppDatabase } from './database'
import { createSettingsRepository, type SettingsRepository } from './settings-repository'

describe('settings repository', () => {
  let database: AppDatabase
  let repository: SettingsRepository

  beforeEach(() => {
    database = openDatabase(':memory:')
    repository = createSettingsRepository(database)
  })

  test('returns the defaults when nothing was saved', () => {
    expect(repository.get()).toEqual(DEFAULT_SETTINGS)
  })

  test('saves a partial change and keeps the other values', () => {
    const updated = repository.update({ polishStyle: 'faithful' })

    expect(updated).toEqual({ ...DEFAULT_SETTINGS, polishStyle: 'faithful' })
    expect(repository.get()).toEqual(updated)
  })

  test('keeps earlier changes when a later one touches a different setting', () => {
    repository.update({ speechModel: 'base-q8' })

    const updated = repository.update({ copyWhenDone: false })

    expect(updated).toEqual({ ...DEFAULT_SETTINGS, speechModel: 'base-q8', copyWhenDone: false })
  })

  test('persists changes across repository instances on the same database', () => {
    repository.update({ theme: 'dark', copyWhenDone: false })

    const reopened = createSettingsRepository(database)

    expect(reopened.get().theme).toBe('dark')
    expect(reopened.get().copyWhenDone).toBe(false)
  })

  test('rejects an invalid change and keeps what was stored', () => {
    repository.update({ theme: 'dark' })

    expect(() => repository.update({ theme: 'neon' } as never)).toThrow()
    expect(repository.get().theme).toBe('dark')
  })

  test('falls back to defaults when the stored value is corrupted', () => {
    database
      .prepare('INSERT INTO settings (key, value_json) VALUES (?, ?)')
      .run('settings', '{ not json')

    expect(repository.get()).toEqual(DEFAULT_SETTINGS)
  })

  test('fills settings added in a newer version with their defaults', () => {
    database
      .prepare('INSERT INTO settings (key, value_json) VALUES (?, ?)')
      .run('settings', JSON.stringify({ theme: 'light' }))

    expect(repository.get()).toEqual({ ...DEFAULT_SETTINGS, theme: 'light' })
  })

  test('keeps the other settings when one stored value is no longer valid', () => {
    const stored = { ...DEFAULT_SETTINGS, theme: 'dark', speechModel: 'a-model-removed-later' }
    database
      .prepare('INSERT INTO settings (key, value_json) VALUES (?, ?)')
      .run('settings', JSON.stringify(stored))

    const settings = repository.get()

    expect(settings.theme).toBe('dark')
    expect(settings.speechModel).toBe(DEFAULT_SETTINGS.speechModel)
  })

  test('a change that names a setting without a value leaves that setting alone', () => {
    repository.update({ theme: 'dark' })

    const updated = repository.update({ theme: undefined, copyWhenDone: false })

    expect(updated).toMatchObject({ theme: 'dark', copyWhenDone: false })
  })

  test.each(['CommandOrControl+Shift+Space', 'Alt+F5', 'Super+Control+A', 'Command+Shift+9'])(
    'accepts the shortcut %s',
    (dictationShortcut) => {
      expect(repository.update({ dictationShortcut }).dictationShortcut).toBe(dictationShortcut)
    }
  )

  test.each(['A', 'Shift+A', 'Command+Shift', 'Space', 'Command+Tab+Q', 'rm -rf'])(
    'refuses %s as a shortcut, because it would take over ordinary typing or is not one',
    (dictationShortcut) => {
      expect(() => repository.update({ dictationShortcut })).toThrow()
    }
  )
})
