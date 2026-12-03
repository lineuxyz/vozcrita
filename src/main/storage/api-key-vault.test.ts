import { beforeEach, describe, expect, test } from 'vitest'
import { createApiKeyVault, type ApiKeyVault, type SecretBox } from './api-key-vault'
import { openDatabase, type AppDatabase } from './database'

const VALID_KEY = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789-WXYZ'

/** Reversible stand-in for the operating system keychain. */
const reversingBox: SecretBox = {
  isAvailable: () => true,
  encrypt: (plain) => Buffer.from(plain.split('').reverse().join(''), 'utf8'),
  decrypt: (cipher) => cipher.toString('utf8').split('').reverse().join('')
}

describe('API key vault', () => {
  let database: AppDatabase
  let vault: ApiKeyVault

  beforeEach(() => {
    database = openDatabase(':memory:')
    vault = createApiKeyVault(database, reversingBox, {})
  })

  test('starts without a key', () => {
    expect(vault.status()).toEqual({ present: false, hint: null })
    expect(vault.read()).toBeNull()
  })

  test('stores a key and reads it back', () => {
    const status = vault.save(`  ${VALID_KEY}\n`)

    expect(status).toEqual({ present: true, hint: '…WXYZ' })
    expect(vault.read()).toBe(VALID_KEY)
  })

  test('never writes the key to the database in plain text', () => {
    vault.save(VALID_KEY)

    const rows = database.prepare('SELECT value_json FROM settings').all() as {
      value_json: string
    }[]
    expect(rows.map((row) => row.value_json).join('')).not.toContain(VALID_KEY)
  })

  test('rejects text that is not an Anthropic API key', () => {
    expect(() => vault.save('minha senha')).toThrow(/sk-ant-/)
    expect(vault.status().present).toBe(false)
  })

  test('refuses to store a key when the system cannot encrypt it', () => {
    const noKeychain: SecretBox = { ...reversingBox, isAvailable: () => false }
    const unprotected = createApiKeyVault(database, noKeychain, {})

    expect(() => unprotected.save(VALID_KEY)).toThrow(/encrypt/i)
    expect(unprotected.read()).toBeNull()
  })

  test('clears the stored key', () => {
    vault.save(VALID_KEY)

    expect(vault.clear()).toEqual({ present: false, hint: null })
    expect(vault.read()).toBeNull()
  })

  test('uses the environment key when none is stored', () => {
    const fromEnvironment = createApiKeyVault(database, reversingBox, {
      ANTHROPIC_API_KEY: VALID_KEY
    })

    expect(fromEnvironment.read()).toBe(VALID_KEY)
    expect(fromEnvironment.status()).toEqual({ present: true, hint: '…WXYZ' })
  })

  test('prefers the stored key over the environment', () => {
    const other = `${VALID_KEY.slice(0, -4)}QQQQ`
    const both = createApiKeyVault(database, reversingBox, { ANTHROPIC_API_KEY: other })

    both.save(VALID_KEY)

    expect(both.read()).toBe(VALID_KEY)
  })

  test('behaves as if no key was stored when the stored one cannot be decrypted', () => {
    vault.save(VALID_KEY)
    const brokenBox: SecretBox = {
      ...reversingBox,
      decrypt: () => {
        throw new Error('keychain changed')
      }
    }

    expect(createApiKeyVault(database, brokenBox, {}).read()).toBeNull()
  })
})
