import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { onTestFinished } from 'vitest';
import type { UsageEvent } from '../src/types.ts';

/** Writes a small synthetic log folder. Values that are not strings or buffers become JSON lines. */
export function logs(files: Record<string, string | Buffer | unknown[]>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tokentrack-'));
  onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Array.isArray(content) ? jsonl(content) : content);
  }
  return dir;
}
export const jsonl = (lines: unknown[]) => lines.map(l => (typeof l === 'string' ? l : JSON.stringify(l)) + '\n').join('');
export const sum = (events: UsageEvent[], field: 'total' | 'input' | 'output' | 'cacheRead' | 'cacheWrite') =>
  events.reduce((s, e) => s + e[field], 0);
