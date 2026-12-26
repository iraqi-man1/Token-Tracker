import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { codexAccountLabel, parseCodex } from '../src/parsers/codex.ts';
import { jsonl, logs, sum } from './helpers.ts';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const file = (id: string, dir = 'sessions/2026/03/01') => `${dir}/rollout-2026-03-01T10-00-00-${id}.jsonl`;
const at = (seconds: number) => new Date(Date.UTC(2026, 2, 1, 10) + seconds * 1000).toISOString();
/** [input, cached, output, reasoning, cache write] */
type T = [number, number?, number?, number?, number?];
const usage = ([i, c = 0, o = 0, r = 0, w = 0]: T) => ({ input_tokens: i, cached_input_tokens: c, cache_write_input_tokens: w, output_tokens: o, reasoning_output_tokens: r, total_tokens: i + o });
const meta = (id: string, s = 0, more = {}) => ({ timestamp: at(s), type: 'session_meta', payload: { id, cwd: '/work/app', ...more } });
const turn = (model = 'gpt-test', s = 0) => ({ timestamp: at(s), type: 'turn_context', payload: { model, cwd: '/work/app' } });
const tokens = (s: number, total: T, last: T) => ({ timestamp: at(s), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: usage(total), last_token_usage: usage(last) } } });
const record = (s: number, id: string, u: T, thread = A) => ({ timestamp: at(s), type: 'token_usage_record', payload: { response_id: id, thread_id: thread, model: 'gpt-record', usage: usage(u) } });
const run = (dir: string, account?: string) => parseCodex({ tool: 'codex', dir, account });

describe('Codex', () => {
  it('never sums cumulative totals, skips repeats, and splits overlapping fields', async () => {
    const { events } = await run(logs({ [file(A)]: [
      meta(A), turn(), { timestamp: at(5), type: 'event_msg', payload: { type: 'token_count', info: null } },
      tokens(10, [100, 40, 20, 5, 10], [100, 40, 20, 5, 10]),
      tokens(11, [100, 40, 20, 5, 10], [100, 40, 20, 5, 10]),
      tokens(20, [250, 140, 50, 15, 10], [150, 100, 30, 10]),
    ] }));
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ input: 50, cacheRead: 40, cacheWrite: 10, output: 20, reasoning: 5, total: 120, model: 'gpt-test', session: A });
    expect(sum(events, 'total')).toBe(300);
  });
  it('counts compaction, where the total grows but the last turn stays stale', async () => {
    const { events } = await run(logs({ [file(A)]: [meta(A), turn(), tokens(10, [100, 0, 10], [100, 0, 10]), tokens(20, [180, 0, 25], [100, 0, 10])] }));
    expect(sum(events, 'total')).toBe(205);
  });
  it('ignores context-size estimates that are not usage', async () => {
    const estimate = (s: number, total: T) => { const t = tokens(s, total, [0]); t.payload.info.last_token_usage.total_tokens = 9999; return t; };
    const { events } = await run(logs({ [file(A)]: [meta(A), turn(), tokens(10, [100, 0, 10], [100, 0, 10]), estimate(11, [100, 0, 10]), estimate(12, [0]), tokens(20, [30, 0, 5], [30, 0, 5])] }));
    expect(sum(events, 'total')).toBe(145);
  });
  it('uses each model for its own turns', async () => {
    const { events } = await run(logs({ [file(A)]: [meta(A), turn('one'), tokens(10, [10], [10]), turn('two'), tokens(20, [30], [20])] }));
    expect(events.map(e => [e.model, e.total])).toEqual([['one', 10], ['two', 20]]);
  });

  const parent = [meta(A), turn(), tokens(10, [100, 0, 10], [100, 0, 10]), tokens(20, [300, 0, 30], [200, 0, 20])];
  // A fork rewrites the copied lines with new timestamps.
  const fork = [meta(B, 1000, { forked_from_id: A }), meta(A, 1000), turn('gpt-test', 1000), tokens(1000, [100, 0, 10], [100, 0, 10]), tokens(1000, [300, 0, 30], [200, 0, 20]), tokens(1030, [350, 0, 35], [50, 0, 5])];
  it('skips history copied into a fork', async () => {
    const { events } = await run(logs({ [file(A)]: parent, [file(B)]: fork }));
    expect(sum(events, 'total')).toBe(385);
    expect(sum(events.filter(e => e.session === B), 'total')).toBe(55);
  });
  it('skips copied history even when the parent log was deleted', async () => {
    const { events } = await run(logs({ [file(B)]: fork }));
    expect(sum(events, 'total')).toBe(55);
  });
  it('does not count an inherited total that a referenced fork repeats', async () => {
    const child = [meta(B, 1000, { forked_from_id: A, history_base: { thread_id: A } }), turn(), tokens(1010, [300, 0, 30], [200, 0, 20]), tokens(1030, [350, 0, 35], [50, 0, 5])];
    const { events } = await run(logs({ [file(A)]: parent, [file(B)]: child }));
    expect(sum(events.filter(e => e.session === B), 'total')).toBe(55);
  });
  it('keeps two subagents with identical numbers apart', async () => {
    const sub = (id: string) => [meta(id, 0, { parent_thread_id: A }), turn(), tokens(10, [7, 0, 1], [7, 0, 1])];
    const C = B.replace(/b$/, 'c');
    const { events } = await run(logs({ [file(A)]: parent, [file(B)]: sub(B), [file(C)]: sub(C) }));
    expect(sum(events, 'total')).toBe(330 + 16);
  });

  it('uses exact response records and does not also count the matching totals', async () => {
    const { events } = await run(logs({ [file(A)]: [
      meta(A), turn(), tokens(5, [10], [10]), // written by an older version
      record(10, 'r1', [100, 0, 10]), tokens(10, [10], [10]), tokens(11, [110, 0, 10], [100, 0, 10]),
      record(20, 'r2', [50, 0, 5]), tokens(21, [160, 0, 15], [50, 0, 5]),
    ] }));
    expect(events.map(e => e.total)).toEqual([10, 110, 55]);
    expect(events[1]).toMatchObject({ model: 'gpt-record', key: 'codex:response:r1' });
  });
  it('counts a copied response record and an automatic review once', async () => {
    const review = { timestamp: at(12), type: 'event_msg', payload: { type: 'raw_response_completed', response_id: 'rev', guardian: { model: 'gpt-review' }, token_usage: usage([40, 0, 2]) } };
    const { events } = await run(logs({
      [file(A)]: [meta(A), turn(), record(10, 'r1', [100, 0, 10]), review, tokens(13, [100, 0, 10], [100, 0, 10])],
      [file(B)]: [meta(B, 1000, { forked_from_id: A }), record(1000, 'r1', [100, 0, 10]), record(1000, 'rev', [40, 0, 2])],
    }));
    expect(events.map(e => [e.total, e.session])).toEqual([[110, A], [42, A]]);
  });

  it('reads archived and compressed copies once, and reports a corrupt one', async () => {
    const { events, reports } = await run(logs({
      [file(A)]: parent,
      [file(A, 'archived_sessions') + '.zst']: zlib.zstdCompressSync(jsonl(parent)),
      [file(B, 'archived_sessions') + '.zst']: Buffer.from('not zstd'),
    }));
    expect(sum(events, 'total')).toBe(330);
    expect(reports.filter(r => r.error)).toHaveLength(1);
  });
  it('labels accounts without exposing the raw id', async () => {
    const dir = logs({ [file(A)]: [meta(A, 0, { creator_account_id: 'acct-private' }), turn(), tokens(10, [10], [10])], [file(B)]: [meta(B), turn(), tokens(10, [20], [20])] });
    const label = codexAccountLabel('acct-private');
    const plain = await run(dir);
    expect(plain.events.map(e => e.account).sort()).toEqual([label, 'unassigned'].sort());
    expect(JSON.stringify(plain)).not.toContain('acct-private');
    expect((await parseCodex({ tool: 'codex', dir }, { [label]: 'Work' })).events.some(e => e.account === 'Work')).toBe(true);
    expect((await run(dir, 'Home')).events.every(e => e.account === 'Home')).toBe(true);
  });
});
