import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { collect } from '../src/collect.ts';
import { loadConfig } from '../src/config.ts';
import { logs } from './helpers.ts';

const line = (id: string) => ({ type: 'assistant', timestamp: '2026-03-01T10:00:00Z', requestId: id, message: { id, model: 'm', usage: { input_tokens: 1, output_tokens: 1 } } });
const settings = (providerInstances: object) => JSON.stringify({ providerInstances });
const load = (home: string) => loadConfig(path.join(home, 'config.json'), {}, home);

describe('T3 Code', () => {
  it('finds account folders and uses their names, without touching keys', async () => {
    const home = logs({
      '.t3/userdata/settings.json': settings({
        claudeAgent: { driver: 'claudeAgent', displayName: 'Everyday', config: {} },
        claude_2: { driver: 'claudeAgent', displayName: 'Lab', config: { homePath: '~/.claude-lab' }, environment: [{ name: 'ANTHROPIC_API_KEY', value: 'SECRET', sensitive: true }] },
        codex_2: { driver: 'codex', displayName: 'Codex lab', environment: [{ name: 'codex_home', value: '~/.codex-lab' }] },
        other: { driver: 'cursor', config: { homePath: '~/x' } }, bad: null,
      }),
      '.claude/projects/p/a.jsonl': [line('a')], '.claude-lab/projects/p/b.jsonl': [line('b')],
      '.t3/userdata/usage/codex-samples/ab/t.jsonl': [{ type: 'session_meta', payload: { id: 'T' } }, { type: 'turn_context', payload: { model: 'gpt' } },
        { type: 'token_usage_record', timestamp: '2026-03-01T10:00:00Z', payload: { response_id: 'r', usage: { input_tokens: 10, cached_input_tokens: 4, output_tokens: 1 } } }],
    });
    const config = load(home);
    expect(config.sources.find(s => s.dir === path.join(home, '.codex-lab'))?.account).toBe('Codex lab');
    expect(JSON.stringify(config)).not.toContain('SECRET');
    const { events } = await collect(config);
    expect(events.map(e => [e.key, e.account, e.total]).sort()).toEqual([['claude:a:a', 'unassigned', 2], ['claude:b:b', 'Lab', 2], ['codex:response:r', 'unassigned', 11]]);
  });
  it('leaves a folder shared by two accounts unnamed, and your own names win', () => {
    const both = { a: { driver: 'codex', displayName: 'A', config: { homePath: '~/.cx' } }, b: { driver: 'codex', displayName: 'B', config: { homePath: '~/.cx', shadowHomePath: '~/.cx-b' } } };
    const home = logs({ '.t3/userdata/settings.json': settings(both) });
    const find = () => load(home).sources.filter(s => s.dir === path.join(home, '.cx'));
    expect(find()).toEqual([{ tool: 'codex', dir: path.join(home, '.cx'), account: undefined }]);
    const named = logs({ '.t3/userdata/settings.json': settings({ a: both.a }), 'config.json': JSON.stringify({ sources: [{ tool: 'codex', dir: '~/.cx', account: 'Mine' }] }) });
    expect(load(named).sources.find(s => s.dir === path.join(named, '.cx'))?.account).toBe('Mine');
  });
  it('works without T3 Code or with an unreadable settings file', () => {
    expect(load(logs({})).sources).toHaveLength(6);
    expect(load(logs({ '.t3/userdata/settings.json': '{' })).sources).toHaveLength(6);
  });
});
