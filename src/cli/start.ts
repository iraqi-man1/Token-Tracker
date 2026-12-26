import { spawn } from 'node:child_process';
import path from 'node:path';
import { DATA_DIR } from '../config.ts';
import { adoptConfig, openDb } from '../server/db.ts';
import { createApp } from '../server/server.ts';

const port = Number(process.env.TOKENTRACK_PORT || 4317);
const url = `http://127.0.0.1:${port}`;
const EVERY = 5 * 60_000;

function openBrowser() {
  if (process.argv.includes('--no-open')) return;
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  spawn(cmd as string, args as string[], { stdio: 'ignore', detached: true, windowsHide: true }).on('error', () => {}).unref();
}

const db = openDb(path.join(DATA_DIR, 'tokentrack.db'));
adoptConfig(db);
const { server, runSync } = createApp({ db, dataDir: DATA_DIR });

server.on('error', async (e: NodeJS.ErrnoException) => {
  if (e.code === 'EADDRINUSE') {
    const mine = await fetch(`${url}/api/status`).then(r => r.json()).then((s: any) => 'lastSync' in s, () => false);
    if (mine) { console.log(`TokenTrack is already running: ${url}`); openBrowser(); process.exit(0); }
    console.error(`Port ${port} is used by another program. Set TOKENTRACK_PORT to a free port and start again.`);
  } else console.error(`Could not start the server (${e.code}).`);
  process.exit(1);
});
server.listen(port, '127.0.0.1', () => {
  console.log(`TokenTrack is running: ${url}\nPress Ctrl+C to stop.`);
  openBrowser();
  void runSync().then(r => { if (r) console.log(`Synced: ${r.added.toLocaleString('en-US')} new events.`); });
  setInterval(runSync, EVERY);
});
