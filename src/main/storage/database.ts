import { DatabaseSync } from 'node:sqlite'

export type AppDatabase = DatabaseSync

/**
 * Schema changes, applied in order. Never edit a shipped entry; append a new one.
 * The number of applied entries is stored in SQLite's `user_version`.
 */
const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE transcripts (
    id            TEXT PRIMARY KEY,
    kind          TEXT NOT NULL CHECK (kind IN ('dictation', 'meeting')),
    title         TEXT NOT NULL,
    raw_text      TEXT NOT NULL,
    polished_text TEXT,
    notes_json    TEXT,
    segments_json TEXT NOT NULL,
    language      TEXT NOT NULL,
    duration_ms   INTEGER NOT NULL,
    created_at    INTEGER NOT NULL
  );
  CREATE INDEX idx_transcripts_created_at ON transcripts (created_at DESC);

  CREATE VIRTUAL TABLE transcripts_fts USING fts5 (
    id UNINDEXED,
    title,
    body,
    tokenize = "unicode61 remove_diacritics 2"
  );

  CREATE TABLE settings (
    key        TEXT PRIMARY KEY,
    value_json TEXT NOT NULL
  );
  `
]

function currentVersion(database: AppDatabase): number {
  const row = database.prepare('PRAGMA user_version').get() as { user_version: number } | undefined
  return row?.user_version ?? 0
}

/** Runs `work` atomically: every write inside it lands, or none does. */
export function runInTransaction<T>(database: AppDatabase, work: () => T): T {
  database.exec('BEGIN')
  try {
    const result = work()
    database.exec('COMMIT')
    return result
  } catch (error: unknown) {
    database.exec('ROLLBACK')
    throw error
  }
}

function migrate(database: AppDatabase): void {
  const applied = currentVersion(database)

  MIGRATIONS.slice(applied).forEach((sql, index) => {
    runInTransaction(database, () => {
      database.exec(sql)
      database.exec(`PRAGMA user_version = ${applied + index + 1}`)
    })
  })
}

/** Opens (creating if needed) the app database at `path`; `:memory:` is used by tests. */
export function openDatabase(path: string): AppDatabase {
  const database = new DatabaseSync(path)
  database.exec('PRAGMA journal_mode = WAL')
  database.exec('PRAGMA foreign_keys = ON')
  migrate(database)
  return database
}
