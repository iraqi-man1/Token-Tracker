import { execFileSync } from 'node:child_process';
import { collect } from '../collect.ts';
import { loadConfig } from '../config.ts';
import { localDay, localTimeZone } from '../lib/time.ts';
import type { Tool, UsageEvent } from '../types.ts';

const timeZone = localTimeZone();
const n = (v: number) => v.toLocaleString('en-US');

function group(events: UsageEvent[], by: (e: UsageEvent) => string) {
  const rows = new Map<string, Record<string, number>>();
  for (const e of events) {
    const r = rows.get(by(e)) ?? { events: 0, input: 0, cacheRead: 0, cacheWrite: 0, output: 0, noCache: 0, total: 0 };
    r.events!++; r.input! += e.input; r.cacheRead! += e.cacheRead; r.cacheWrite! += e.cacheWrite; r.output! += e.output;
    r.noCache! += e.input + e.output; r.total! += e.total;
    rows.set(by(e), r);
  }
  return rows;
}
function print(title: string, rows: ReturnType<typeof group>) {
  console.log(`\n${title}`);
  if (!rows.size) return console.log('  (none)');
  console.table(Object.fromEntries([...rows].map(([k, r]) => [k, {
    events: n(r.events!), input: n(r.input!), 'cache read': n(r.cacheRead!), 'cache write': n(r.cacheWrite!),
    output: n(r.output!), 'without cache': n(r.noCache!), 'with cache': n(r.total!),
  }])));
}

/** Second opinion only. Runs ccusage with its telemetry off and prints the days that differ. */
function compare(events: UsageEvent[], tool: Tool) {
  const win = process.platform === 'win32';
  const args = ['--yes', 'ccusage@latest', tool, 'daily', '--json', '--offline', '--timezone', timeZone];
  let theirs: Map<string, number>;
  try {
    const out = execFileSync(win ? 'npx.cmd' : 'npx', args, {
      encoding: 'utf8', shell: win, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'],
      env: { ...process.env, CCUSAGE_TELEMETRY_DISABLED: '1' },
    });
    const daily: any[] = JSON.parse(out.slice(out.search(/[[{]/))).daily ?? [];
    theirs = new Map(daily.map(d => [String(d.date ?? d.period), d.totalTokens]));
  } catch { return console.log(`\nccusage ${tool}: could not be run or read, so no comparison.`); }
  const ours = new Map([...group(events, e => localDay(e.timestamp, timeZone))].map(([d, r]) => [d, r.total!]));
  const days = [...new Set([...ours.keys(), ...theirs.keys()])].sort();
  const diff = days.filter(d => ours.get(d) !== theirs.get(d));
  console.log(`\nccusage ${tool}: ${days.length - diff.length} of ${days.length} days match exactly.`);
  if (diff.length) console.table(Object.fromEntries(diff.map(d => {
    const [a, b] = [ours.get(d) ?? 0, theirs.get(d) ?? 0];
    return [d, { TokenTrack: n(a), ccusage: n(b), difference: n(a - b) }];
  })));
}

const { events, reports, warnings } = await collect(loadConfig());
console.log(`TokenTrack totals. Time zone: ${timeZone}. No project names or message text are printed.`);
const byTool = group(events, e => e.tool);
print('By tool', byTool);
print('By account', group(events, e => `${e.tool} / ${e.account}`));
print('By model', group(events, e => `${e.tool} / ${e.model}`));
print('All combined', group(events, () => 'all'));
const all = process.argv.includes('--all-days');
const days = [...group([...events].reverse(), e => `${localDay(e.timestamp, timeZone)} ${e.tool}`)];
print(all ? 'Daily' : 'Daily, latest 30 rows (use --all-days for everything)', new Map(all ? days : days.slice(0, 30)));

console.log('\nEarliest data');
for (const tool of byTool.keys()) console.log(`  ${tool}: ${localDay(events.find(e => e.tool === tool)!.timestamp, timeZone)} (earlier usage may be missing: the tool may have deleted old logs)`);
const failed = reports.filter(r => r.error);
const notes: Record<string, number> = {};
for (const r of reports) for (const [k, v] of Object.entries(r.notes)) notes[k] = (notes[k] ?? 0) + v;
console.log(`\nFiles read: ${reports.length - failed.length}, unreadable: ${failed.length}, malformed lines: ${reports.reduce((s, r) => s + r.badLines, 0)}`);
if (failed.length) {
  const show = process.argv.includes('--show-files');
  for (const r of failed) console.log(`  unreadable: ${show ? r.file : '(name hidden)'} (${r.error})`);
  if (!show) console.log('  Use --show-files to see the names. They can contain project names.');
}
if (Object.keys(notes).length) console.log('Notes', notes);
for (const w of warnings) console.log(`! ${w}`);
if (process.argv.includes('--compare')) {
  for (const tool of ['claude', 'codex', 'gemini', 'antigravity'] as const) if (byTool.has(tool)) compare(events.filter(e => e.tool === tool), tool);
}
