import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Source, Tool } from './types.ts';

export interface Config {
  sources: Source[];
  /** Friendly names for Codex accounts found in the logs: { "codex-1a2b3c4d": "Work" }. */
  codexAccounts: Record<string, string>;
}

const TOOLS: Tool[] = ['claude', 'codex', 'gemini', 'antigravity'];
const expand = (p: string, home: string) => path.resolve(p.replace(/^~(?=$|[\\/])/, home));

export function defaultSources(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): Source[] {
  const claude = env.CLAUDE_CONFIG_DIR
    ? env.CLAUDE_CONFIG_DIR.split(',').map(s => s.trim()).filter(Boolean)
    : [path.join(home, '.claude'), path.join(home, '.config', 'claude')];
  const gemini = path.join(home, '.gemini');
  return [
    ...claude.map(dir => ({ tool: 'claude' as const, dir: expand(dir, home) })),
    { tool: 'codex', dir: expand(env.CODEX_HOME || path.join(home, '.codex'), home) },
    { tool: 'gemini', dir: gemini },
    { tool: 'antigravity', dir: gemini },
  ];
}

/** Default folders plus those in tokentrack.config.json. An entry for a default folder names its account. */
export function loadConfig(file = path.resolve('tokentrack.config.json'), env = process.env, home = os.homedir()): Config {
  let raw: any = {};
  try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e: any) {
    if (e.code !== 'ENOENT') throw new Error(`Cannot read ${path.basename(file)}: it must be valid JSON.`);
  }
  const id = (s: Source) => `${s.tool}|${process.platform === 'win32' ? s.dir.toLowerCase() : s.dir}`;
  const all = new Map(defaultSources(env, home).map(s => [id(s), s]));
  for (const s of raw.sources ?? []) {
    if (!TOOLS.includes(s?.tool) || typeof s.dir !== 'string' || !s.dir) {
      throw new Error(`${path.basename(file)}: each source needs "tool" (${TOOLS.join(', ')}) and "dir".`);
    }
    const source: Source = { tool: s.tool, dir: expand(s.dir, home), account: s.account || undefined };
    all.set(id(source), source);
  }
  return { sources: [...all.values()], codexAccounts: raw.codexAccounts ?? {} };
}
