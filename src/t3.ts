import fs from 'node:fs';
import path from 'node:path';
import { isObject } from './lib/files.ts';
import type { Source } from './types.ts';

const list = (dir: string): string[] => {
  try { return fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => path.join(dir, e.name)); } catch { return []; }
};
const words = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/**
 * T3 Code (https://github.com/pingdotgg/t3code) runs each account from its own folder. This reads
 * only the folder and display name of each account from its settings, never keys or sign-in data.
 * A name is used only for a folder that belongs to one account and is not the tool's usual one,
 * which may also hold usage from outside T3 Code.
 */
export function t3Sources(expand: (dir: string) => string, usual: string[], env: NodeJS.ProcessEnv): Source[] {
  const state = path.join(expand(env.T3CODE_HOME || path.join('~', '.t3')), 'userdata');
  const found: (Source & { shared?: boolean })[] = [];
  const add = (tool: 'claude' | 'codex', dir: string, account: string) => {
    const same = found.find(s => s.tool === tool && s.dir === dir);
    if (same) same.shared = true; else found.push({ tool, dir, account });
  };
  let settings: unknown;
  try { settings = JSON.parse(fs.readFileSync(path.join(state, 'settings.json'), 'utf8').replace(/^\uFEFF/, '')); } catch { /* T3 Code is not used here */ }
  const instances = isObject(settings) && isObject(settings.providerInstances) ? Object.values(settings.providerInstances) : [];
  for (const instance of instances) {
    if (!isObject(instance)) continue;
    const kind = ({ codex: ['codex', 'CODEX_HOME'], claudeAgent: ['claude', 'CLAUDE_CONFIG_DIR'] } as const)[instance.driver as 'codex'];
    if (!kind) continue;
    const variable = (Array.isArray(instance.environment) ? instance.environment : [])
      .findLast(v => isObject(v) && words(v.name).toUpperCase() === kind[1] && !v.sensitive);
    const dir = words(instance.config?.homePath) || words(variable?.value);
    if (dir) add(kind[0], expand(dir), words(instance.displayName));
  }
  return [
    ...found.map(({ shared, ...s }) => ({ ...s, account: (!shared && !usual.includes(s.dir) && s.account) || undefined })),
    // Short requests T3 Code makes itself, such as thread titles, in Codex's own log format.
    ...list(path.join(state, 'usage', 'codex-samples')).map(dir => ({ tool: 'codex' as const, dir })),
    ...list(path.join(state, 'providers', 'antigravity')).map(dir => ({ tool: 'antigravity' as const, dir })),
  ];
}
