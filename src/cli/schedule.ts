import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT } from '../config.ts';
import { crontab, LABEL, macPlist, TASK, windowsArgs } from '../lib/schedule.ts';

const mode = process.argv[3];
if (mode !== 'on' && mode !== 'off') { console.error('Use: npm run schedule -- on   or   npm run schedule -- off'); process.exit(1); }
const on = mode === 'on';
const [node, script] = [process.execPath, path.join(ROOT, 'bin', 'tokentrack.mjs')];
const run = (cmd: string, args: string[], input?: string) =>
  execFileSync(cmd, args, { encoding: 'utf8', input, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
try {
  if (process.platform === 'win32') run('schtasks', on ? windowsArgs(node, script) : ['/Delete', '/F', '/TN', TASK]);
  else if (process.platform === 'darwin') {
    const plist = path.join(os.homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`);
    try { run('launchctl', ['unload', plist]); } catch { /* it was not loaded */ }
    if (on) { fs.mkdirSync(path.dirname(plist), { recursive: true }); fs.writeFileSync(plist, macPlist(node, script)); run('launchctl', ['load', plist]); } else fs.rmSync(plist, { force: true });
  } else {
    let current = '';
    try { current = run('crontab', ['-l']); } catch (e: any) { if (e.code === 'ENOENT') throw e; /* otherwise: no crontab yet */ }
    run('crontab', ['-'], crontab(current, on, node, script));
  }
  console.log(on ? 'Daily sync is on: every day at 12:30, while the computer is awake.' : 'Daily sync is off.');
} catch (e: any) {
  if (e.code === 'ENOENT') console.error('This computer has no built-in scheduler that TokenTrack can use (cron is missing).');
  else console.error(`The daily sync could not be turned ${mode} (exit ${e.status}). ${String(e.stderr ?? '').trim()}`);
  process.exit(1);
}
