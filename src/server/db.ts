import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { CONFIG_FILE, OLD_CONFIG_FILE, type Config } from '../config.ts';
import { UNASSIGNED } from '../types.ts';

export type Db = DatabaseSync;

/** Bump when a parser changes meaning: every log still on disk is then read again. */
export const PARSER_VERSION = '2';

export function openDb(file: string): Db {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 10000;
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sources (
      id INTEGER PRIMARY KEY, tool TEXT NOT NULL, dir TEXT NOT NULL, account TEXT, UNIQUE (tool, dir));
    CREATE TABLE IF NOT EXISTS log_accounts (label TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS files (
      path TEXT PRIMARY KEY, source_id INTEGER NOT NULL, size INTEGER NOT NULL, mtime REAL NOT NULL,
      bad_lines INTEGER NOT NULL, error TEXT);
    CREATE TABLE IF NOT EXISTS events (
      key TEXT PRIMARY KEY, ts INTEGER NOT NULL, tool TEXT NOT NULL, source_id INTEGER NOT NULL, log_account TEXT NOT NULL,
      model TEXT NOT NULL, project TEXT NOT NULL, session TEXT NOT NULL,
      input INTEGER NOT NULL, cache_read INTEGER NOT NULL, cache_write INTEGER NOT NULL, cache_write_1h INTEGER NOT NULL,
      output INTEGER NOT NULL, reasoning INTEGER NOT NULL, total INTEGER NOT NULL) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS events_ts ON events (ts);
    CREATE VIEW IF NOT EXISTS usage AS
      SELECT e.*, COALESCE(n.name, s.account, e.log_account) AS account
      FROM events e LEFT JOIN sources s ON s.id = e.source_id LEFT JOIN log_accounts n ON n.label = e.log_account;
  `);
  return db;
}

export const getMeta = (db: Db, key: string) => (db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as any)?.value as string | undefined;
export const setMeta = (db: Db, key: string, value: string) => {
  db.prepare('INSERT INTO meta VALUES (?, ?) ON CONFLICT DO UPDATE SET value = excluded.value').run(key, value);
};

export function transaction<T>(db: Db, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try { const r = work(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

/** Account names are applied when reading, so renaming an account also renames its past usage. */
export function applyConfig(db: Db, config: Config): void {
  transaction(db, () => {
    const put = db.prepare('INSERT INTO sources (tool, dir, account) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET account = excluded.account');
    for (const s of config.sources) put.run(s.tool, s.dir, s.account ?? null);
    db.exec('DELETE FROM log_accounts');
    const name = db.prepare('INSERT INTO log_accounts VALUES (?, ?)');
    for (const [label, n] of Object.entries(config.codexAccounts)) if (label !== UNASSIGNED) name.run(label, String(n));
  });
}

/**
 * Makes sure the config sits next to the database, so the desktop app and the browser version share
 * account names. Uses the old file in the project folder, or else the names already in the database.
 */
export function adoptConfig(db: Db, file = CONFIG_FILE, old = OLD_CONFIG_FILE): void {
  if (fs.existsSync(file)) return;
  if (fs.existsSync(old)) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.copyFileSync(old, file); return; }
  const sources = db.prepare('SELECT tool, dir, account FROM sources WHERE account IS NOT NULL').all();
  const names = db.prepare('SELECT label, name FROM log_accounts').all() as { label: string; name: string }[];
  if (!sources.length && !names.length) return;
  fs.writeFileSync(file, JSON.stringify({ sources, codexAccounts: Object.fromEntries(names.map(n => [n.label, n.name])) }, null, 2) + '\n');
}
