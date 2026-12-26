import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { t3Sources } from './t3.ts';
import type { Source, Tool } from './types.ts';

export interface Config {
  sources: Source[];
  /** Friendly names for Codex accounts found in the logs: { "codex-1a2b3c4d": "Work" }. */
  codexAccounts: Record<string, string>;
}

/** The TokenTrack folder, whatever folder the command was started from. */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** Lives outside the project, so deleting or re-downloading TokenTrack keeps your history. */
export const DATA_DIR = path.resolve(process.env.TOKENTRACK_DATA_DIR || path.join(os.homedir(), '.tokentrack'));
export const CONFIG_FILE = path.join(DATA_DIR, 'tokentrack.config.json');
/** Where the config was kept before the desktop app; copied once by adoptConfig. */
export const OLD_CONFIG_FILE = path.join(ROOT, 'tokentrack.config.json');

const TOOLS: Tool[] = ['claude', 'codex', 'gemini', 'antigravity'];
export const expand = (p: string, home: string) => path.resolve(p.replace(/^~(?=$|[\\/])/, home));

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
    { tool: 'antigravity', dir: path.join(home, '.config') },
  ];
}

/** Default folders, the account folders set up in T3 Code, and those in tokentrack.config.json. An entry for a default folder names its account. */
export function loadConfig(file = fs.existsSync(CONFIG_FILE) ? CONFIG_FILE : OLD_CONFIG_FILE, env = process.env, home = os.homedir()): Config {
  let raw: any = {};
  try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e: any) {
    if (e.code !== 'ENOENT') throw new Error(`Cannot read ${path.basename(file)}: it must be valid JSON.`);
  }
  const id = (s: Source) => `${s.tool}|${process.platform === 'win32' ? s.dir.toLowerCase() : s.dir}`;
  const defaults = defaultSources(env, home);
  const all = new Map(defaults.map(s => [id(s), s]));
  for (const s of t3Sources(d => expand(d, home), defaults.map(d => d.dir), env)) if (!all.has(id(s)) || s.account) all.set(id(s), s);
  for (const s of raw.sources ?? []) {
    if (!TOOLS.includes(s?.tool) || typeof s.dir !== 'string' || !s.dir) {
      throw new Error(`${path.basename(file)}: each source needs "tool" (${TOOLS.join(', ')}) and "dir".`);
    }
    const source: Source = { tool: s.tool, dir: expand(s.dir, home), account: s.account || undefined };
    all.set(id(source), source);
  }
  return { sources: [...all.values()], codexAccounts: raw.codexAccounts ?? {} };
}

const readRaw = (file: string): any => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e: any) {
    if (e.code === 'ENOENT') return {};
    throw new Error(`Cannot read ${path.basename(file)}: it must be valid JSON.`);
  }
};

export type AccountChange = { tool: Tool; dir: string; account: string } | { label: string; account: string };

/** Names an account (or adds its folder) in tokentrack.config.json, keeping everything else in it. */
export function saveAccount(change: AccountChange, file = CONFIG_FILE, home = os.homedir()): void {
  const raw = readRaw(file);
  const account = change.account.trim();
  if ('label' in change) {
    raw.codexAccounts = { ...raw.codexAccounts };
    if (account) raw.codexAccounts[change.label] = account; else delete raw.codexAccounts[change.label];
  } else {
    const dir = expand(change.dir.trim(), home);
    raw.sources ??= [];
    const same = (s: any) => s.tool === change.tool && typeof s.dir === 'string' && expand(s.dir, home) === dir;
    const found = raw.sources.find(same);
    if (found) found.account = account; else raw.sources.push({ tool: change.tool, dir, account });
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(raw, null, 2) + '\n');
  fs.renameSync(temp, file);
}
