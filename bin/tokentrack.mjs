#!/usr/bin/env node
// Starts TokenTrack on any OS: checks Node, installs and builds what is missing, then runs a command.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 15)) {
  console.error(`TokenTrack needs Node.js 22.15 or newer; this is ${process.versions.node}. Get the LTS version from https://nodejs.org`);
  process.exit(1);
}
// Node still labels its built-in SQLite "experimental" on some versions; hide only that notice.
const warn = process.emitWarning;
process.emitWarning = (w, ...a) => { if (!String(w).includes('SQLite')) warn.call(process, w, ...a); };

const command = process.argv[2] ?? 'start';
const commands = { start: 'start.ts', sync: 'sync.ts', totals: 'totals.ts', schedule: 'schedule.ts' };
if (!commands[command]) { console.error(`Unknown command "${command}". Use: ${Object.keys(commands).join(', ')}`); process.exit(1); }

const run = (what, file, args) => {
  console.log(what);
  const r = spawnSync(file, args, { cwd: root, stdio: ['ignore', 'ignore', 'inherit'], shell: process.platform === 'win32' && file === 'npm' });
  if (r.status !== 0) { console.error('That step failed; see the message above.'); process.exit(1); }
};
const at = (...p) => path.join(root, ...p);
const time = p => { try { return fs.statSync(p).mtimeMs; } catch { return 0; } };
if (time(at('package-lock.json')) > time(at('node_modules', '.package-lock.json'))) {
  run('Installing dependencies (first start or after an update)...', 'npm', ['install', '--omit=dev', '--no-audit', '--no-fund']);
  const now = new Date(); // npm leaves this file untouched when nothing changed
  try { fs.utimesSync(at('node_modules', '.package-lock.json'), now, now); } catch { /* checked again next time */ }
}
if (command === 'start') {
  const newest = Math.max(...['index.html', 'vite.config.ts', ...fs.readdirSync(at('web'), { recursive: true }).map(f => path.join('web', f))].map(f => time(at(f))));
  if (newest > time(at('dist', 'index.html'))) run('Building the dashboard...', process.execPath, [at('node_modules', 'vite', 'bin', 'vite.js'), 'build']);
}
const { register } = await import(pathToFileURL(at('node_modules', 'tsx', 'dist', 'esm', 'api', 'index.mjs')).href);
register();
await import(pathToFileURL(at('src', 'cli', commands[command])).href);
