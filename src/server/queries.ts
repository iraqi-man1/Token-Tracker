import { bucketStart, buckets, DAY, dayStart, type Range } from '../lib/ranges.ts';
import { localDay, localParts } from '../lib/time.ts';
import type { Db } from './db.ts';
import { cost, priceOf, type Prices } from './prices.ts';

export interface Filters { tool?: string; model?: string; project?: string; account?: string }
export const FILTER_KEYS = ['tool', 'model', 'project', 'account'] as const;

const SUMS = `COUNT(*) events, COALESCE(SUM(input),0) input, COALESCE(SUM(cache_read),0) cacheRead, COALESCE(SUM(cache_write),0) cacheWrite,
  COALESCE(SUM(cache_write_1h),0) cacheWrite1h, COALESCE(SUM(output),0) output, COALESCE(SUM(reasoning),0) reasoning, COALESCE(SUM(total),0) total`;
export interface Sums { events: number; input: number; cacheRead: number; cacheWrite: number; cacheWrite1h: number; output: number; reasoning: number; total: number }

function where(r: { start: number; end: number }, f: Filters): { sql: string; args: (string | number)[] } {
  const parts = ['ts >= ?', 'ts < ?'];
  const args: (string | number)[] = [r.start, r.end];
  for (const k of FILTER_KEYS) if (f[k]) { parts.push(`${k} = ?`); args.push(f[k]!); }
  return { sql: parts.join(' AND '), args };
}
/** Quarter hours: every time zone's hours and days are whole numbers of them. */
const SLOT = 900_000;

export function summary(db: Db, range: Range, f: Filters, tz: string, prices: Prices) {
  const w = where(range, f);
  const all = <T>(sql: string) => db.prepare(sql).all(...w.args) as T[];
  const by = (col: string, limit = 1000) =>
    all<Sums & { name: string }>(`SELECT ${col} name, ${SUMS} FROM usage WHERE ${w.sql} GROUP BY 1 ORDER BY total DESC LIMIT ${limit}`);
  const totals = all<Sums>(`SELECT ${SUMS} FROM usage WHERE ${w.sql}`)[0]!;

  let previous: Sums | undefined;
  if (range.previous) {
    const p = where(range.previous, f);
    previous = db.prepare(`SELECT ${SUMS} FROM usage WHERE ${p.sql}`).get(...p.args) as unknown as Sums;
  }

  const starts = buckets(range, tz);
  const series = new Map(starts.map(t => [t, { t, tools: {} as Record<string, { total: number; noCache: number }> }]));
  for (const s of all<{ slot: number; tool: string; total: number; noCache: number }>(
    `SELECT ts / ${SLOT} slot, tool, SUM(total) total, SUM(input + output) noCache FROM usage WHERE ${w.sql} GROUP BY 1, 2`)) {
    const b = series.get(bucketStart(s.slot * SLOT, range.unit, tz));
    if (!b) continue;
    const v = (b.tools[s.tool] ??= { total: 0, noCache: 0 });
    v.total += s.total; v.noCache += s.noCache;
  }

  const models = by('model').map(m => { const p = priceOf(prices, m.name); return { ...m, cost: p ? cost(m, p) : null }; });
  // The table and the project list are also the filters, so their own choice never hides the other rows.
  const others = where(range, { project: f.project });
  const matrix = db.prepare(`SELECT account, tool, model, SUM(total) total, SUM(input + output) noCache FROM usage WHERE ${others.sql} GROUP BY 1, 2, 3`).all(...others.args);
  const anyProject = where(range, { ...f, project: undefined });
  return {
    matrix,
    range: { start: range.start, end: range.end, unit: range.unit, previous: range.previous ?? null },
    totals, previous: previous ?? null, series: [...series.values()],
    byTool: by('tool'), byModel: models, projects: db.prepare(`SELECT project name, ${SUMS} FROM usage WHERE ${anyProject.sql} GROUP BY 1 ORDER BY total DESC LIMIT 200`).all(...anyProject.args),
    sessions: all(`SELECT session name, MIN(tool) tool, MIN(project) project, MIN(ts) first, MAX(ts) last, ${SUMS} FROM usage WHERE ${w.sql} GROUP BY session ORDER BY total DESC LIMIT 50`),
    cost: {
      total: models.reduce((s, m) => s + (m.cost ?? 0), 0),
      unpriced: models.filter(m => m.cost === null).map(m => ({ name: m.name, total: m.total })),
      asOf: prices.asOf, file: prices.file, error: prices.error ?? null,
    },
  };
}

/** Totals for each of the last 365 local days, today included. */
export function heatmap(db: Db, f: Filters, tz: string, now: number) {
  const { y, m, d } = localParts(now, tz);
  const w = where({ start: dayStart(y, m, d - 364, tz), end: now + 1 }, f);
  const days = new Map<string, { day: string; total: number; noCache: number }>();
  for (let i = 364; i >= 0; i--) { const day = new Date(Date.UTC(y, m - 1, d) - i * DAY).toISOString().slice(0, 10); days.set(day, { day, total: 0, noCache: 0 }); }
  for (const s of db.prepare(`SELECT ts / ${SLOT} slot, SUM(total) total, SUM(input + output) noCache FROM usage WHERE ${w.sql} GROUP BY 1`).all(...w.args) as any[]) {
    const day = days.get(localDay(s.slot * SLOT, tz));
    if (day) { day.total += s.total; day.noCache += s.noCache; }
  }
  return [...days.values()];
}

export const COLUMNS = ['timestamp', 'tool', 'account', 'model', 'project', 'session', 'input', 'cache_read', 'cache_write', 'output', 'reasoning', 'total', 'total_without_cache'] as const;
export function* exportRows(db: Db, range: Range, f: Filters): Generator<Record<typeof COLUMNS[number], string | number>> {
  const w = where(range, f);
  const rows = db.prepare(`SELECT ts, tool, account, model, project, session, input, cache_read, cache_write, output, reasoning, total,
    input + output total_without_cache FROM usage WHERE ${w.sql} ORDER BY ts, key`).iterate(...w.args);
  for (const { ts, ...row } of rows as Iterable<any>) yield { timestamp: new Date(ts).toISOString(), ...row };
}
export function csvCell(v: string | number): string {
  if (typeof v === 'number') return String(v);
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v; // spreadsheets would run these as formulas
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function status(db: Db) {
  const list = (sql: string) => db.prepare(sql).all() as any[];
  const names = (col: string) => list(`SELECT ${col} name FROM usage GROUP BY 1 ORDER BY SUM(total) DESC`).map(r => r.name as string);
  return {
    earliest: list('SELECT tool, MIN(ts) ts FROM events GROUP BY tool ORDER BY ts'),
    options: { tool: names('tool'), account: names('account'), model: names('model'), project: names('project') },
    problems: list('SELECT path, error, bad_lines badLines FROM files WHERE error IS NOT NULL OR bad_lines > 0 ORDER BY error IS NULL, path LIMIT 200'),
    sources: list(`SELECT s.tool, s.dir, s.account, COALESCE(SUM(CASE WHEN e.log_account = 'unassigned' THEN e.total END),0) total, MAX(e.ts) last FROM sources s LEFT JOIN events e ON e.source_id = s.id GROUP BY s.id ORDER BY s.tool, s.id`),
    logAccounts: list(`SELECT e.log_account label, n.name, SUM(e.total) total FROM events e LEFT JOIN log_accounts n ON n.label = e.log_account WHERE e.log_account <> 'unassigned' GROUP BY 1`),
  };
}
