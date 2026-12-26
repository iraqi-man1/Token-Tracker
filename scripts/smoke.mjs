// Opens the desktop app with Playwright on a small made-up log and checks that it works end to end.
// Usage: node scripts/smoke.mjs [path to the packaged executable]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const { _electron } = createRequire(import.meta.url)('playwright');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tokentrack-smoke-'));
const logs = path.join(dir, 'claude', 'projects', 'p');
fs.mkdirSync(logs, { recursive: true });
fs.writeFileSync(path.join(logs, 'a.jsonl'), JSON.stringify({
  type: 'assistant', timestamp: new Date().toISOString(), requestId: 'r', sessionId: 's', cwd: '/work/app',
  message: { id: 'm', model: 'claude-sonnet-4-5', usage: { input_tokens: 5, cache_read_input_tokens: 1000, output_tokens: 229 } },
}) + '\n');
const env = { ...process.env, CLAUDE_CONFIG_DIR: path.join(dir, 'claude'), CODEX_HOME: path.join(dir, 'none'), TOKENTRACK_DATA_DIR: path.join(dir, 'data') };
const executablePath = process.argv[2] && path.resolve(process.argv[2]);
const args = [...(executablePath ? [] : [path.resolve('.')]), ...(process.platform === 'linux' ? ['--no-sandbox'] : [])];
const app = await _electron.launch({ executablePath, args, env });
try {
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.locator('.term.total dd', { hasText: '1,234' }).waitFor({ timeout: 30_000 });
  for (const [name, title] of [['Sessions', '1 session'], ['Cost', 'at API prices'], ['Settings', 'Settings']]) {
    await page.click(`nav >> text=${name}`);
    await page.locator('h1', { hasText: title }).waitFor({ state: 'attached', timeout: 10_000 });
  }
  assert.ok(await page.locator('text=Keep syncing in the background').isVisible());
  assert.ok(fs.existsSync(path.join(dir, 'data', 'tokentrack.db')));
  assert.deepEqual(errors, []);
  await page.click('nav >> text=Overview');
  await page.screenshot({ path: process.env.SMOKE_SCREENSHOT ?? path.join(dir, 'smoke.png') });
  console.log('Desktop app works:', await app.evaluate(({ app: a }) => `${a.getName()} ${a.getVersion()}, packaged: ${a.isPackaged}`));
} finally { await app.close(); }
