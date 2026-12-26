import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { collect } from '../src/collect.ts';
import { defaultSources, loadConfig } from '../src/config.ts';
import { dedupe, makeEvent, mergeEvents } from '../src/lib/events.ts';
import { localDay } from '../src/lib/time.ts';
import { logs } from './helpers.ts';

describe('local days', () => {
  it('splits at local midnight, not UTC midnight', () => {
    expect(localDay('2026-03-01T23:59:59.999Z', 'UTC')).toBe('2026-03-01');
    expect(localDay('2026-03-02T00:00:00.000Z', 'UTC')).toBe('2026-03-02');
    expect(localDay('2026-03-01T20:59:59.999Z', 'Asia/Baghdad')).toBe('2026-03-01');
    expect(localDay('2026-03-01T21:00:00.000Z', 'Asia/Baghdad')).toBe('2026-03-02');
    expect(localDay('2026-01-01T04:59:59.000Z', 'America/New_York')).toBe('2025-12-31');
  });
  it('follows daylight saving changes', () => {
    expect(localDay('2026-03-08T04:59:59Z', 'America/New_York')).toBe('2026-03-07'); // UTC-5
    expect(localDay('2026-03-09T04:00:00Z', 'America/New_York')).toBe('2026-03-09'); // UTC-4
    expect(localDay('2026-03-09T03:59:59Z', 'America/New_York')).toBe('2026-03-08');
  });
});

describe('merging copies', () => {
  const make = (timestamp: string, output: number, account?: string) =>
    makeEvent({ key: 'k', timestamp, tool: 'claude', input: 1, cacheRead: 0, cacheWrite: 0, output, reasoning: 0, account })!;
  it('gives the same result in any order', () => {
    const [a, b] = [make('2026-01-01T00:00:00.000Z', 5), make('2026-01-02T00:00:00.000Z', 9, 'Work')];
    expect(mergeEvents(a, b)).toEqual(mergeEvents(b, a));
    expect(mergeEvents(a, b)).toMatchObject({ timestamp: a.timestamp, output: 9, total: 10, account: 'Work' });
    expect(dedupe([a, b, a, b])).toEqual(dedupe([b, a]));
  });
});

describe('sources and accounts', () => {
  it('respects CLAUDE_CONFIG_DIR and CODEX_HOME', () => {
    const dirs = defaultSources({ CLAUDE_CONFIG_DIR: '/c1,/c2', CODEX_HOME: '/x' }, '/home/u').map(s => `${s.tool}:${s.dir}`);
    expect(dirs.slice(0, 3)).toEqual([`claude:${path.resolve('/c1')}`, `claude:${path.resolve('/c2')}`, `codex:${path.resolve('/x')}`]);
  });
  it('names default folders, adds others, and combines accounts', async () => {
    const line = (id: string) => ({ type: 'assistant', timestamp: '2026-03-01T10:00:00Z', requestId: id, message: { id, model: 'm', usage: { input_tokens: 1, output_tokens: 1 } } });
    const home = logs({
      '.claude/projects/p/a.jsonl': [line('a')], '.claude-work/projects/p/b.jsonl': [line('b')],
      'config.json': JSON.stringify({ sources: [{ tool: 'claude', dir: '~/.claude', account: 'Personal' }, { tool: 'claude', dir: '~/.claude-work', account: 'Work' }] }),
    });
    const config = loadConfig(path.join(home, 'config.json'), {}, home);
    expect(config.sources.filter(s => s.dir === path.join(home, '.claude'))).toHaveLength(1);
    const { events } = await collect(config);
    expect(events.map(e => [e.key, e.account])).toEqual([['claude:a:a', 'Personal'], ['claude:b:b', 'Work']]);
  });
  it('explains a broken config', () => {
    const dir = logs({ 'a.json': '{', 'b.json': '{"sources":[{"tool":"nope","dir":"x"}]}' });
    expect(() => loadConfig(path.join(dir, 'a.json'), {}, dir)).toThrow(/valid JSON/);
    expect(() => loadConfig(path.join(dir, 'b.json'), {}, dir)).toThrow(/each source needs/);
  });
});
