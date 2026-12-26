import fs from 'node:fs';
import { setImmediate as pause } from 'node:timers/promises';
import type { Config } from '../config.ts';
import { parseSource } from '../collect.ts';
import { mergeEvents } from '../lib/events.ts';
import { errorName } from '../lib/files.ts';
import type { UsageEvent } from '../types.ts';
import { applyConfig, getMeta, PARSER_VERSION, setMeta, transaction, type Db } from './db.ts';

export interface SyncResult { at: string; added: number; updated: number; filesRead: number; warnings: string[] }

const BATCH = 2000;
const FIELDS = 'key, ts, tool, source_id, log_account, model, project, session, input, cache_read, cache_write, cache_write_1h, output, reasoning, total';

const fromRow = (r: any): UsageEvent => ({
  key: r.key, timestamp: new Date(r.ts).toISOString(), tool: r.tool, account: r.log_account, model: r.model, project: r.project,
  session: r.session, input: r.input, cacheRead: r.cache_read, cacheWrite: r.cache_write, cacheWrite1h: r.cache_write_1h,
  output: r.output, reasoning: r.reasoning, total: r.total,
});

/**
 * Imports logs that are new or changed since the last sync. Rows are only ever added or completed,
 * never deleted, so history outlives the original logs.
 */
export async function sync(db: Db, config: Config): Promise<SyncResult> {
  applyConfig(db, config);
  const result: SyncResult = { at: new Date().toISOString(), added: 0, updated: 0, filesRead: 0, warnings: [] };
  const rescan = getMeta(db, 'parser_version') !== PARSER_VERSION;
  const known = new Map((db.prepare('SELECT path, size, mtime, error FROM files').all() as any[]).map(f => [f.path, f]));
  const select = db.prepare(`SELECT ${FIELDS} FROM events WHERE key = ?`);
  const write = db.prepare(`INSERT OR REPLACE INTO events (${FIELDS}) VALUES (${FIELDS.replace(/\w+/g, '?')})`);
  const saveFile = db.prepare('INSERT OR REPLACE INTO files (path, source_id, size, mtime, bad_lines, error) VALUES (?, ?, ?, ?, ?, ?)');

  let failed = false;
  for (const source of config.sources) {
    const sourceId = (db.prepare('SELECT id FROM sources WHERE tool = ? AND dir = ?').get(source.tool, source.dir) as any).id as number;
    const stats = new Map<string, fs.Stats>();
    // The size and time are taken before reading: a file that grows meanwhile is read again next time.
    const skip = (file: string) => {
      try {
        const s = fs.statSync(file);
        const k = known.get(file);
        if (!rescan && k && !k.error && k.size === s.size && k.mtime === s.mtimeMs) return true;
        stats.set(file, s);
      } catch { /* the parser reports it */ }
      return false;
    };
    try {
      // The configured name is left out on purpose: names are applied when reading.
      const { events, reports, warnings } = await parseSource({ tool: source.tool, dir: source.dir }, {}, skip);
      result.warnings.push(...warnings);
      for (let i = 0; i < events.length; i += BATCH) {
        transaction(db, () => {
          for (const e of events.slice(i, i + BATCH)) {
            const old = select.get(e.key) as any;
            const m = old ? mergeEvents(fromRow(old), e) : e;
            const row = [m.key, Date.parse(m.timestamp), m.tool, old?.source_id ?? sourceId, m.account, m.model, m.project, m.session,
              m.input, m.cacheRead, m.cacheWrite, m.cacheWrite1h, m.output, m.reasoning, m.total];
            if (!old) result.added++;
            else if (Object.values(old).every((v, n) => v === row[n])) continue;
            else result.updated++;
            write.run(...row);
          }
        });
        await pause(); // keep the dashboard responsive during a large first import
      }
      transaction(db, () => {
        for (const r of reports) {
          const s = stats.get(r.file);
          saveFile.run(r.file, sourceId, s?.size ?? -1, s?.mtimeMs ?? -1, r.badLines, r.error ?? null);
        }
      });
      result.filesRead += reports.length;
    } catch (e) {
      failed = true;
      result.warnings.push(`${source.tool}: reading its logs failed (${errorName(e)}). The other tools are unaffected.`);
    }
  }
  if (!failed) setMeta(db, 'parser_version', PARSER_VERSION);
  setMeta(db, 'last_sync', JSON.stringify(result));
  return result;
}

/** One sync at a time: callers during a sync share its result. */
export class Syncer {
  running: Promise<SyncResult> | undefined;
  constructor(private db: Db, private config: () => Config) {}
  run(): Promise<SyncResult> {
    return this.running ??= (async () => sync(this.db, this.config()))().finally(() => { this.running = undefined; });
  }
}
