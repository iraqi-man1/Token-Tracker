import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { parseAntigravity } from '../src/parsers/antigravity.ts';
import { openDb } from '../src/server/db.ts';
import { sync } from '../src/server/sync.ts';
import { logs, sum } from './helpers.ts';

const varint = (n: number): number[] => (n < 128 ? [n] : [(n % 128) + 128, ...varint(Math.floor(n / 128))]);
const int = (f: number, n: number) => [...varint(f * 8), ...varint(n)];
const msg = (f: number, b: number[]) => [...varint(f * 8 + 2), ...varint(b.length), ...b];
const txt = (f: number, s: string) => msg(f, [...Buffer.from(s)]);
const at = int(1, 1_780_000_000);
const usage = (id: string, input = 100, output = 40) => [...int(1, 1318), ...int(2, input), ...int(3, output), ...int(4, 5), ...int(5, 20), ...int(9, 10), ...(id ? txt(11, id) : [])];
const generation = (u: number[], name = 'Gemini 3.8 Flash (High)') => msg(1, [...int(3, 1318), ...msg(4, u), ...txt(19, name), ...msg(9, msg(4, at)), ...txt(6, 'SECRET')]);
const step = (u: number[], retry?: number[]) => [...msg(9, u), ...msg(8, at), ...(retry ? msg(28, msg(2, retry)) : [])];

function conversation(dir: string, name: string, generations: number[][], steps: number[][]) {
  const file = path.join(dir, 'antigravity-cli', 'conversations', name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE IF NOT EXISTS gen_metadata (idx INTEGER, data BLOB); CREATE TABLE IF NOT EXISTS steps (idx INTEGER, metadata BLOB)');
  generations.forEach((g, i) => db.prepare('INSERT INTO gen_metadata VALUES (?, ?)').run(i, new Uint8Array(g)));
  steps.forEach((s, i) => db.prepare('INSERT INTO steps VALUES (?, ?)').run(i, new Uint8Array(s)));
  return { file, db };
}
const run = (dir: string) => parseAntigravity({ tool: 'antigravity', dir });

describe('Antigravity', () => {
  it('counts a response once though a step and a generation both store it, and adds retries', async () => {
    const dir = logs({});
    conversation(dir, 's1.db', [generation(usage('r1'))], [step(usage('r1'), usage('retry', 7, 3))]).db.close();
    const { events, reports } = await run(dir);
    expect(events).toHaveLength(2);
    expect(events.find(e => e.key === 'antigravity:11:r1')).toMatchObject({ input: 100, output: 40, cacheWrite: 5, cacheRead: 20, reasoning: 10, total: 165, model: 'gemini-3.8-flash-high', session: 's1', timestamp: '2026-05-28T20:26:40.000Z' });
    expect(JSON.stringify([events, reports])).not.toContain('SECRET');
  });
  it('does not count both copies when they have no id to match them by', async () => {
    const dir = logs({});
    conversation(dir, 's1.db', [generation(usage(''))], [step(usage(''))]).db.close();
    expect(sum((await run(dir)).events, 'total')).toBe(165);
  });
  it('reads rows still in the write-ahead log, and creates no files next to closed databases', async () => {
    const dir = logs({});
    const { file, db } = conversation(dir, 'live.db', [], []);
    db.exec('PRAGMA journal_mode = WAL');
    db.prepare('INSERT INTO gen_metadata VALUES (0, ?)').run(new Uint8Array(generation(usage('live'))));
    expect((await run(dir)).events).toHaveLength(1);
    const own = openDb(':memory:');
    const config = { sources: [{ tool: 'antigravity' as const, dir }], codexAccounts: {} };
    expect((await sync(own, config)).added).toBe(1);
    expect((await sync(own, config)).filesRead).toBe(0);
    db.prepare('INSERT INTO gen_metadata VALUES (1, ?)').run(new Uint8Array(generation(usage('next'))));
    expect((await sync(own, config)).added).toBe(1);
    db.close();
    await run(dir);
    expect(fs.readdirSync(path.dirname(file))).toEqual(['live.db']);
  });
  it('reports a damaged or changed format instead of guessing', async () => {
    const dir = logs({ 'antigravity/conversations/broken.db': 'not a database' });
    conversation(dir, 'changed.db', [[255, 255, 255]], []).db.close();
    conversation(dir, 'good.db', [generation(usage('ok'))], []).db.close();
    const { events, reports } = await run(dir);
    expect(events).toHaveLength(1);
    expect(reports.filter(r => r.error)).toHaveLength(2);
  });
});
