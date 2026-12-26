import { describe, expect, it } from 'vitest';
import { parseAntigravity } from '../src/parsers/antigravity.ts';
import { parseGemini } from '../src/parsers/gemini.ts';
import { logs } from './helpers.ts';

const msg = (id: string, tokens?: object) => ({ id, timestamp: '2026-03-01T10:00:00.000Z', type: 'gemini', model: 'gemini-test', content: 'SECRET', tokens });
const head = { sessionId: 's1', projectHash: 'h' };
const t = { input: 100, cached: 40, output: 10, thoughts: 5, tool: 7, total: 122 };
const run = (dir: string) => parseGemini({ tool: 'gemini', dir });

describe('Gemini CLI', () => {
  it('splits cached input, and adds thoughts and tool tokens so the total matches', async () => {
    const { events } = await run(logs({ 'tmp/app/.project_root': '/work/app\n', 'tmp/app/chats/session-1.jsonl': [head, msg('a'), msg('a', t), msg('a', t)] }));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ input: 67, cacheRead: 40, output: 15, reasoning: 5, total: 122, project: '/work/app', session: 's1' });
  });
  it('does not add tool tokens that the total shows are already in the input', async () => {
    const { events } = await run(logs({ 'tmp/app/chats/session-1.jsonl': [head, msg('a', { ...t, total: 115 })] }));
    expect(events[0]?.total).toBe(115);
  });
  it('counts a chat migrated from .json to .jsonl once, keeps rewound messages, reads subagents', async () => {
    const { events } = await run(logs({
      'tmp/app/chats/session-1.json': JSON.stringify({ ...head, messages: [msg('a', t)] }),
      'tmp/app/chats/session-1.jsonl': [head, msg('a', t), msg('b', t), { $rewindTo: 'b' }, { $set: { messages: [msg('a', t)] } }],
      'tmp/app/chats/s1/sub.jsonl': [{ ...head, sessionId: 'sub' }, msg('c', t)],
      'tmp/app/logs/other.json': '{}',
    }));
    expect(events.map(e => e.key)).toEqual(['gemini:a', 'gemini:b', 'gemini:c']);
  });
  it('reports a malformed file and still reads the others', async () => {
    const { events, reports } = await run(logs({ 'tmp/app/chats/session-1.json': '{SECRET', 'tmp/app/chats/session-2.jsonl': ['{SECRET', msg('a', t)] }));
    expect(events).toHaveLength(1);
    expect(reports.map(r => [r.error, r.badLines])).toEqual([['SyntaxError', 0], [undefined, 1]]);
    expect(JSON.stringify(reports)).not.toContain('SECRET');
  });
});

describe('Antigravity', () => {
  it('says exact counts are unavailable instead of guessing', async () => {
    const r = await parseAntigravity({ tool: 'antigravity', dir: logs({ 'antigravity-cli/conversations/x.db': 'x' }) });
    expect(r.events).toEqual([]);
    expect(r.warnings[0]).toMatch(/1 database.*unavailable/);
    expect((await parseAntigravity({ tool: 'antigravity', dir: logs({}) })).warnings).toEqual([]);
  });
});
