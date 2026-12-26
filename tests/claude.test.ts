import { describe, expect, it } from 'vitest';
import { parseClaude } from '../src/parsers/claude.ts';
import { jsonl, logs, sum } from './helpers.ts';

const line = (id: string, output: number, more: Record<string, unknown> = {}, usage: Record<string, unknown> = {}) => ({
  type: 'assistant', timestamp: '2026-03-01T10:00:00.000Z', requestId: `req_${id}`, sessionId: 's1', cwd: '/work/app', uuid: `u_${id}_${output}`,
  message: {
    id: `msg_${id}`, model: 'claude-test', content: [{ type: 'text', text: 'SECRET' }],
    usage: { input_tokens: 3, cache_read_input_tokens: 100, cache_creation_input_tokens: 20, output_tokens: output, ...usage },
  }, ...more,
});
const run = (dir: string) => parseClaude({ tool: 'claude', dir });

describe('Claude Code', () => {
  it('keeps the final usage when a message spans several lines', async () => {
    const { events } = await run(logs({ 'projects/p/s1.jsonl': [line('a', 1), line('a', 1), line('a', 50)] }));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ input: 3, cacheRead: 100, cacheWrite: 20, output: 50, total: 173, model: 'claude-test', project: '/work/app', session: 's1' });
  });
  it('counts a message once when a resumed session copies it, and keeps the original session', async () => {
    const { events } = await run(logs({
      'projects/p/a-resumed.jsonl': [line('a', 50, { sessionId: 's2', timestamp: '2026-03-02T10:00:00.000Z' }), line('b', 7, { sessionId: 's2' })],
      'projects/p/z-original.jsonl': [line('a', 50)],
    }));
    expect(events).toHaveLength(2);
    expect(events.find(e => e.key.includes('msg_a'))).toMatchObject({ session: 's1', timestamp: '2026-03-01T10:00:00.000Z' });
  });
  it('treats the same message id with another request id as separate usage', async () => {
    const { events } = await run(logs({ 'projects/p/s.jsonl': [line('a', 5), line('a', 5, { requestId: 'other' })] }));
    expect(events).toHaveLength(2);
  });
  it('reads subagent files and older progress lines without double counting', async () => {
    const { events } = await run(logs({
      'projects/p/s1.jsonl': [line('a', 5), { type: 'progress', sessionId: 's1', data: { type: 'agent_progress', message: line('sub', 9) } }],
      'projects/p/s1/subagents/agent-1.jsonl': [line('sub', 9)],
    }));
    expect(events).toHaveLength(2);
    expect(sum(events, 'output')).toBe(14);
  });
  it('adds compaction and advisor steps, which the top-level usage leaves out', async () => {
    const step = (type: string, output: number, more = {}) => ({ type, input_tokens: 10, output_tokens: output, ...more });
    const iterations = [step('message', 5), step('compaction', 100), step('advisor_message', 40, { model: 'claude-advisor' })];
    const { events } = await run(logs({ 'projects/p/s.jsonl': [line('a', 5, {}, { iterations }), line('a', 5, {}, { iterations })] }));
    expect(events).toHaveLength(3);
    expect(sum(events, 'output')).toBe(145);
    expect(events.find(e => e.model === 'claude-advisor')?.output).toBe(40);
  });
  it('survives malformed, half-written and unusable lines', async () => {
    const { events, reports } = await run(logs({
      'projects/p/s.jsonl': '\uFEFF' + jsonl([line('a', 5), '{broken', '[1]', '', line('bad-time', 5, { timestamp: 'nope' }), line('synthetic', 0, {}, { input_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 })]) + '{"type":"assis',
    }));
    expect(events).toHaveLength(1);
    expect(reports[0]).toMatchObject({ badLines: 2, notes: { 'incomplete last line': 1, 'usage without a valid time': 1 } });
  });
  it('never carries message text, and returns nothing for a missing folder', async () => {
    const r = await run(logs({ 'projects/p/s.jsonl': [line('a', 5)] }));
    expect(JSON.stringify(r)).not.toContain('SECRET');
    expect(await run('/does/not/exist')).toEqual({ events: [], reports: [], warnings: [] });
  });
});
