import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { crontab, windowsArgs } from '../src/lib/schedule.ts';
import { adoptConfig, openDb } from '../src/server/db.ts';
import { cost, priceOf } from '../src/server/prices.ts';
import { csvCell } from '../src/server/queries.ts';
import { createApp } from '../src/server/server.ts';
import { sync } from '../src/server/sync.ts';
import { jsonl, logs } from './helpers.ts';

const line = (id: string, timestamp: string, output = 10, model = 'claude-sonnet-4-5') => ({
  type: 'assistant', timestamp, requestId: id, sessionId: `s-${id}`, cwd: '/work/app',
  message: { id, model, usage: { input_tokens: 5, cache_read_input_tokens: 85, output_tokens: output } },
});
const NOW = Date.parse('2026-03-18T12:00:00Z'); // a Wednesday

async function start(files: Record<string, string | unknown[]>, config?: object) {
  const home = logs(files);
  const configFile = path.join(home, 'config.json');
  if (config) fs.writeFileSync(configFile, JSON.stringify(config));
  const db = openDb(path.join(home, 'data', 'tokentrack.db'));
  const read = () => loadConfig(configFile, {}, home);
  const app = createApp({ db, dataDir: path.join(home, 'data'), configFile, loadConfig: read, now: () => NOW, timeZone: 'UTC' });
  await new Promise<void>(r => app.server.listen(0, '127.0.0.1', r));
  onTestFinished(async () => { await new Promise(r => app.server.close(r)); db.close(); });
  await app.runSync();
  const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  const get = (p: string) => fetch(base + p).then(r => r.json()) as Promise<any>;
  const post = (p: string, body: object, headers = {}) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { home, db, base, get, post, read, count: () => (db.prepare('SELECT COUNT(*) n, SUM(total) t FROM events').get() as any) };
}

describe('sync', () => {
  it('never duplicates, picks up additions, and keeps rows after logs are deleted', async () => {
    const s = await start({ '.claude/projects/p/a.jsonl': [line('a', '2026-03-18T10:00:00Z', 1)] });
    const file = path.join(s.home, '.claude/projects/p/a.jsonl');
    expect(await sync(s.db, s.read())).toMatchObject({ added: 0, updated: 0, filesRead: 0 });
    fs.appendFileSync(file, jsonl([line('a', '2026-03-18T10:00:00Z', 10), line('b', '2026-03-18T11:00:00Z')]));
    expect(await sync(s.db, s.read())).toMatchObject({ added: 1, updated: 1, filesRead: 1 });
    fs.rmSync(path.join(s.home, '.claude'), { recursive: true });
    await sync(s.db, s.read());
    expect(s.count()).toEqual({ n: 2, t: 200 });
  });
  it('gives the same database whether files arrive one by one or all at once', async () => {
    const a = [line('a', '2026-03-18T10:00:00Z', 10)];
    const b = [line('a', '2026-03-17T10:00:00Z', 3), line('b', '2026-03-18T11:00:00Z')];
    const rows = (s: any) => s.db.prepare('SELECT key, ts, session, output, total FROM events ORDER BY key').all();
    const together = await start({ '.claude/projects/p/a.jsonl': a, '.claude/projects/p/b.jsonl': b });
    const apart = await start({ '.claude/projects/p/b.jsonl': b });
    fs.writeFileSync(path.join(apart.home, '.claude/projects/p/a.jsonl'), jsonl(a));
    await sync(apart.db, apart.read());
    expect(rows(apart)).toEqual(rows(together));
  });
});

describe('API', () => {
  const events = [line('now', '2026-03-18T10:00:00Z'), line('yesterday-early', '2026-03-17T09:00:00Z', 60), line('yesterday-late', '2026-03-17T20:00:00Z', 910), line('sunday', '2026-03-15T10:00:00Z'), line('old', '2025-01-01T00:00:00Z', 10, 'mystery')];
  const files = { '.claude/projects/p/a.jsonl': events };

  it('sums each view and compares with the same elapsed part of the previous period', async () => {
    const { get } = await start(files);
    const today = await get('/api/summary?view=today');
    expect(today.totals).toMatchObject({ total: 100, input: 5, cacheRead: 85, output: 10 });
    expect(today.previous.total).toBe(150); // not the usage after 12:00 yesterday
    expect(today.series).toHaveLength(24);
    expect((await get('/api/summary?view=24h')).totals.total).toBe(1100);
    expect((await get('/api/summary?view=week')).totals.total).toBe(1250);
    expect((await get('/api/summary?view=all')).totals.total).toBe(1450);
    expect((await get('/api/summary?view=custom&from=2026-03-15&to=2026-03-15')).totals.total).toBe(100);
    for (const view of ['24h', 'today', 'week', 'month', 'year', 'all']) {
      const r = await get(`/api/summary?view=${view}`);
      expect(r.series.reduce((s: number, b: any) => s + (b.tools.claude?.total ?? 0), 0)).toBe(r.totals.total);
    }
    const heat = await get('/api/heatmap');
    expect(heat).toHaveLength(365);
    expect(heat.at(-1)).toEqual({ day: '2026-03-18', total: 100, noCache: 15 });
  });
  it('uses the chosen first day of the week', async () => {
    const { get, post } = await start(files);
    expect((await post('/api/settings', { weekStart: 0 })).status).toBe(200);
    expect((await get('/api/summary?view=week')).totals.total).toBe(1350); // Sunday now counts
    expect((await post('/api/settings', { weekStart: 9 })).status).toBe(400);
  });
  it('prices known models and names the ones it cannot price', async () => {
    const r = await (await start(files)).get('/api/summary?view=all');
    expect(r.cost.unpriced).toEqual([{ name: 'mystery', total: 100 }]);
    expect(r.cost.total).toBeGreaterThan(0);
    expect(r.byModel.find((m: any) => m.name === 'mystery').cost).toBeNull();
  });
  it('splits accounts, combines them, and renames past usage', async () => {
    const { get, post } = await start(
      { ...files, '.claude-work/projects/p/w.jsonl': [line('w', '2026-03-18T10:00:00Z')] },
      { sources: [{ tool: 'claude', dir: '~/.claude-work', account: 'Work' }] });
    expect((await get('/api/summary?view=today')).matrix.map((a: any) => a.account).sort()).toEqual(['Work', 'unassigned']);
    const source = (await get('/api/status')).sources.find((s: any) => s.account === 'Work');
    expect((await post('/api/accounts', { tool: 'claude', dir: source.dir, account: 'Office' })).status).toBe(200);
    expect((await get('/api/summary?view=today&account=Office')).totals.total).toBe(100);
    expect((await get('/api/summary?view=today')).totals.total).toBe(200);
    expect((await post('/api/accounts', { tool: 'claude', dir: '/no/such/folder', account: 'X' })).status).toBe(400);
  });
  it('lets a named Codex account win over the name of its folder', async () => {
    const id = '00000000-0000-4000-8000-00000000000a';
    const rollout = [{ timestamp: '2026-03-18T10:00:00Z', type: 'session_meta', payload: { id, creator_account_id: 'x' } }, { timestamp: '2026-03-18T10:01:00Z', type: 'token_usage_record', payload: { response_id: 'r', thread_id: id, model: 'm', usage: { input_tokens: 5, output_tokens: 5 } } }];
    const s = await start({ [`.codex/sessions/rollout-2026-03-18T10-00-00-${id}.jsonl`]: rollout }, { sources: [{ tool: 'codex', dir: '~/.codex', account: 'Folder' }] });
    const name = async () => (await s.get('/api/summary?view=today')).matrix[0].account;
    expect(await name()).toBe('Folder');
    const [found] = (await s.get('/api/status')).logAccounts;
    expect((await s.post('/api/accounts', { label: found.label, account: 'Mine' })).status).toBe(200);
    expect(await name()).toBe('Mine');
  });
  it('keeps every account in the comparison table while one is selected', async () => {
    const { get } = await start({ ...files, '.claude-work/projects/p/w.jsonl': [line('w', '2026-03-18T10:00:00Z')] }, { sources: [{ tool: 'claude', dir: '~/.claude-work', account: 'Work' }] });
    const r = await get('/api/summary?view=today&account=Work&tool=claude&project=%2Fwork%2Fapp');
    expect(r.projects).toHaveLength(1);
    expect((await get('/api/summary?view=today&project=other')).projects).toHaveLength(1);
    expect([r.totals.total, r.matrix.length, r.matrix.reduce((s: number, m: any) => s + m.total, 0)]).toEqual([100, 2, 200]);
  });
  it('moves account names next to the database once, from the old file or the database', async () => {
    const s = await start({ ...files, 'old.json': '{"codexAccounts":{"a":"Old"}}' }, { sources: [{ tool: 'claude', dir: '~/.claude', account: 'Main' }] });
    const [copied, seeded] = [path.join(s.home, 'new', 'c.json'), path.join(s.home, 'seeded.json')];
    adoptConfig(s.db, copied, path.join(s.home, 'old.json'));
    adoptConfig(s.db, seeded, path.join(s.home, 'missing.json'));
    adoptConfig(s.db, copied, seeded); // already there: left alone
    expect(loadConfig(copied, {}, s.home).codexAccounts).toEqual({ a: 'Old' });
    expect(loadConfig(seeded, {}, s.home).sources.find(x => x.account === 'Main')?.dir).toBe(path.join(s.home, '.claude'));
  });
  it('exports the filtered rows as CSV and JSON', async () => {
    const { base, get } = await start(files);
    const csv = await (await fetch(`${base}/api/export?view=today&format=csv`)).text();
    expect(csv.trim().split('\r\n')).toHaveLength(2);
    expect(await get('/api/export?view=all&format=json&model=mystery')).toMatchObject([{ total: 100, total_without_cache: 15, model: 'mystery' }]);
    expect([csvCell('=1+1'), csvCell('a,"b"'), csvCell(-1)]).toEqual([`'=1+1`, '"a,""b"""', '-1']);
  });
  it('refuses other websites and unknown hosts', async () => {
    const { base, post } = await start(files);
    expect((await post('/api/sync', {}, { origin: 'http://evil.example' })).status).toBe(403);
    expect((await fetch(`${base}/api/sync`, { method: 'POST', body: '{}' })).status).toBe(400);
    const code = await new Promise(r => http.get(`${base}/api/status`, { headers: { host: 'evil.example' } }, x => { x.resume(); r(x.statusCode); }));
    expect(code).toBe(403);
    expect((await fetch(`${base}/..%2fpackage.json`)).status).toBe(404);
  });
});

describe('prices and schedule', () => {
  it('prices each kind of token once', () => {
    const p = { input: 10, output: 50, cacheRead: 1, cacheWrite: 12.5, cacheWrite1h: 20 };
    expect(cost({ input: 1e6, output: 1e6, cacheRead: 1e6, cacheWrite: 2e6, cacheWrite1h: 1e6 }, p)).toBeCloseTo(93.5);
    expect(priceOf({ models: { m: p }, asOf: '', file: '' }, 'm-20260101')).toBe(p);
  });
  it('edits only its own crontab line', () => {
    const on = crontab('0 1 * * * backup\n', true, '/usr/bin/node', "/a b/it's.mjs");
    expect(on.split('\n')[0]).toBe('0 1 * * * backup');
    expect(crontab(on, true, 'n', 's').match(/tokentrack/g)).toHaveLength(1);
    expect(crontab(on, false)).toBe('0 1 * * * backup\n');
    expect(windowsArgs('C:\\Program Files\\node.exe', 'C:\\t.mjs').at(-1)).toBe('"C:\\Program Files\\node.exe" "C:\\t.mjs" sync');
  });
});
