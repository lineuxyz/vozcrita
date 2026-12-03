import type { ApiKeyStatus } from '@shared/api'
import type { AppDatabase } from './database'

const VAULT_KEY = 'anthropic-api-key'
const KEY_PATTERN = /^sk-ant-[A-Za-z0-9_-]{20,}$/
const HINT_LENGTH = 4

/** Encryption backed by the operating system (Keychain, DPAPI, libsecret). */
export interface SecretBox {
  isAvailable(): boolean
  encrypt(plainText: string): Buffer
  decrypt(cipher: Buffer): string
}

export interface ApiKeyVault {
  status(): ApiKeyStatus
  /** Validates, encrypts and stores the key. Throws with a reason the interface can show. */
  save(key: string): ApiKeyStatus
  clear(): ApiKeyStatus
  /** The key to use for requests: the stored one, else the environment's, else null. */
  read(): string | null
}

type Environment = Readonly<Record<string, string | undefined>>

function toStatus(key: string | null): ApiKeyStatus {
  return key
    ? { present: true, hint: `…${key.slice(-HINT_LENGTH)}` }
    : { present: false, hint: null }
}

export function createApiKeyVault(
  database: AppDatabase,
  box: SecretBox,
  environment: Environment = process.env
): ApiKeyVault {
  const select = database.prepare('SELECT value_json FROM settings WHERE key = ?')
  const upsert = database.prepare(`
    INSERT INTO settings (key, value_json) VALUES (?, ?)
    ON CONFLICT (key) DO UPDATE SET value_json = excluded.value_json
  `)
  const remove = database.prepare('DELETE FROM settings WHERE key = ?')

  function readStored(): string | null {
    const row = select.get(VAULT_KEY) as { value_json: string } | undefined
    if (!row) return null
    try {
      const { cipher } = JSON.parse(row.value_json) as { cipher: string }
      return box.decrypt(Buffer.from(cipher, 'base64'))
    } catch {
      // The keychain entry changed or the row is damaged: treat as "no key" so the person can save a new one.
      return null
    }
  }

  function read(): string | null {
    return readStored() ?? environment.ANTHROPIC_API_KEY?.trim() ?? null
  }

  function save(key: string): ApiKeyStatus {
    const trimmed = key.trim()
    if (!KEY_PATTERN.test(trimmed)) {
      throw new Error('This does not look like an Anthropic API key (it should start with sk-ant-)')
    }
    if (!box.isAvailable()) {
      throw new Error('This system cannot encrypt the key, so it was not stored')
    }
    const cipher = box.encrypt(trimmed).toString('base64')
    upsert.run(VAULT_KEY, JSON.stringify({ cipher }))
    return toStatus(trimmed)
  }

  function clear(): ApiKeyStatus {
    remove.run(VAULT_KEY)
    return toStatus(read())
  }

  return { status: () => toStatus(read()), save, clear, read }
}
