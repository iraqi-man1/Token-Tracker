import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import type { ParseResult, Skip, Source, UsageEvent } from '../types.ts';
import { dedupe, makeEvent } from '../lib/events.ts';
import { errorName, listFiles, newReport, note } from '../lib/files.ts';

/*
 * Antigravity keeps each conversation in a SQLite database with protobuf blobs. Google does not
 * document the format. Field numbers and model ids follow T3 Code's reader (MIT, T3 Tools Inc.,
 * apps/server/src/provider/Drivers/antigravityUsageReader.ts) and were checked against ccusage.
 */
type Value = number | Uint8Array;
type Message = Map<number, Value[]>;

/** Decodes one protobuf message. Throws on anything malformed, so a changed format is reported, not misread. */
export function decode(bytes: Uint8Array): Message {
  const out: Message = new Map();
  let at = 0;
  const varint = () => {
    let value = 0;
    for (let scale = 1; ; scale *= 128) {
      const byte = bytes[at++];
      if (byte === undefined || scale > 2 ** 63) throw new TypeError('protobuf');
      value += (byte & 127) * scale;
      if (byte < 128) return value;
    }
  };
  while (at < bytes.length) {
    const tag = varint();
    const field = Math.floor(tag / 8);
    const wire = tag % 8;
    if (!field) throw new TypeError('protobuf');
    let value: Value;
    if (wire === 0) value = varint();
    else {
      const size = wire === 2 ? varint() : wire === 1 ? 8 : wire === 5 ? 4 : NaN;
      if (!(size <= bytes.length - at)) throw new TypeError('protobuf');
      value = bytes.subarray(at, at += size);
      if (wire !== 2) continue;
    }
    const all = out.get(field);
    if (all) all.push(value); else out.set(field, [value]);
  }
  return out;
}
const num = (m: Message, f: number) => { const v = m.get(f)?.[0]; return typeof v === 'number' ? v : 0; };
const raw = (m: Message, f: number) => { const v = m.get(f)?.[0]; return v instanceof Uint8Array ? v : undefined; };
const sub = (m: Message, f: number): Message => { const b = raw(m, f); return b ? decode(b) : new Map(); };
const str = (m: Message, f: number) => { const b = raw(m, f); return b ? new TextDecoder('utf-8', { fatal: true }).decode(b).trim() : ''; };
const time = (m: Message) => { const s = num(m, 1); return s > 0 ? new Date(s * 1000 + Math.floor(num(m, 2) / 1e6)).toISOString() : undefined; };

const MODELS: Record<number, string> = {
  246: 'gemini-2.5-pro', 312: 'gemini-2.5-flash', 313: 'gemini-2.5-flash-thinking', 329: 'gemini-2.5-flash-thinking', 330: 'gemini-2.5-flash-lite',
  281: 'claude-sonnet-4', 282: 'claude-sonnet-4', 290: 'claude-opus-4', 291: 'claude-opus-4', 333: 'claude-sonnet-4-5', 334: 'claude-sonnet-4-5',
  340: 'claude-haiku-4-5', 341: 'claude-haiku-4-5', 342: 'gpt-oss-120b-medium', 1026: 'claude-opus-4-6', 1035: 'claude-sonnet-4-6', 1402: 'claude-opus-5-5',
  1016: 'gemini-3.1-pro', 1036: 'gemini-3.1-pro', 1037: 'gemini-3.1-pro', 1018: 'gemini-3-flash-preview', 1047: 'gemini-3-flash-preview', 1084: 'gemini-3-flash-preview',
  1020: 'gemini-3.5-flash-medium', 1021: 'gemini-3.1-flash-image', 1050: 'gemini-3.1-flash-lite', 1071: 'gemini-3.6-flash-high', 1072: 'gemini-3.6-flash-medium',
  1073: 'gemini-3.6-flash-low', 1132: 'gemini-3.5-flash-high', 1133: 'gemini-3.5-flash-high', 1187: 'gemini-3.5-flash-extra-low', 1196: 'gemini-3.6-flash', 1266: 'gemini-3.6-flash',
  1298: 'gemini-3.7-flash-high', 1299: 'gemini-3.7-flash-medium', 1300: 'gemini-3.7-flash-low', 1301: 'gemini-3.7-flash-tiered',
  1318: 'gemini-3.8-flash-high', 1319: 'gemini-3.8-flash-medium', 1320: 'gemini-3.8-flash-low', 1322: 'gemini-3.8-flash-tiered',
  1417: 'gemini-4-argon', 1418: 'gemini-4-argon', 1419: 'gemini-4-argon', 1427: 'gemini-4-carbon', 1437: 'gemini-4-carbon',
  1525: 'gemini-4-hydrogen', 1526: 'gemini-4-hydrogen', 1527: 'gemini-4-hydrogen', 1532: 'gemini-4-neon', 1533: 'gemini-4-neon',
};
/** "Gemini 3 Pro (High)" becomes "gemini-3-pro-high"; placeholders such as MODEL_X are not names. */
function modelName(text: string): string | undefined {
  const name = text.toLowerCase().replace(/\s*\(([^)]*)\)\s*$/, '-$1').replace(/\s+/g, '-');
  if (!name || /^model[_-]/.test(name)) return;
  return name.startsWith('claude-') ? name.replace(/^claude-(\d+(?:\.\d+)?)-(sonnet|opus|haiku)/, 'claude-$2-$1').replaceAll('.', '-') : name;
}

interface Entry { usages: Message[]; model?: string; modelId: number; timestamp?: string }
function entry(blob: unknown, step: boolean): Entry {
  if (!(blob instanceof Uint8Array)) throw new TypeError('blob');
  const root = decode(blob);
  if (!step && !raw(root, 1)) throw new TypeError('blob');
  const data = step ? root : sub(root, 1);
  const about = step ? sub(data, 24) : data;
  const main = raw(data, step ? 9 : 4);
  const usages = main ? [decode(main)] : [];
  for (const retry of data.get(step ? 28 : 17) ?? []) {
    const used = retry instanceof Uint8Array ? raw(decode(retry), 2) : undefined;
    if (used) usages.push(decode(used));
  }
  return {
    usages, model: modelName(str(about, step ? 12 : 19)) ?? modelName(str(about, step ? 8 : 21)),
    modelId: num(about, step ? 1 : 3) || (usages[0] ? num(usages[0], 1) : 0),
    timestamp: step ? time(sub(data, 8)) ?? time(sub(data, 1)) : time(sub(sub(data, 9), 4)),
  };
}

function readDatabase(file: string, account: string | undefined, skipped: (why: string) => void): UsageEvent[] | undefined {
  // Without a live write-ahead log, "immutable" makes SQLite create no files next to your data.
  let live = false;
  try { live = fs.statSync(`${file}-wal`).size > 0; } catch { /* no log */ }
  const url = pathToFileURL(file);
  if (!live) url.search = '?immutable=1';
  const db = new DatabaseSync(url, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout = 500; BEGIN');
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(r => r.name));
    if (!tables.has('gen_metadata') && !tables.has('steps')) return;
    const rows = (sql: string) => db.prepare(sql).all() as { idx: number; data: unknown }[];
    const generations = tables.has('gen_metadata') ? rows('SELECT idx, data FROM gen_metadata ORDER BY idx').map(r => ({ idx: r.idx, ...entry(r.data, false) })) : [];
    const steps = tables.has('steps') ? rows('SELECT idx, metadata data FROM steps WHERE metadata IS NOT NULL ORDER BY idx').map(r => ({ idx: r.idx, ...entry(r.data, true) })) : [];
    let started: string | undefined;
    if (tables.has('trajectory_metadata_blob')) for (const r of rows('SELECT 0 idx, data FROM trajectory_metadata_blob')) started ??= r.data instanceof Uint8Array ? time(sub(decode(r.data), 2)) : undefined;

    const names = new Map<number, string>();
    for (const e of [...generations, ...steps]) if (e.model && e.modelId) names.set(e.modelId, e.model);
    const session = path.basename(file, '.db');
    const events: UsageEvent[] = [];
    const add = (list: typeof steps, source: string, unnamed: boolean) => {
      let found = false;
      list.forEach((e, index) => e.usages.forEach((u, n) => {
        // A step and its generation describe the same response and share its id.
        const id = [11, 12, 7].map(f => [f, str(u, f)] as const).find(([, v]) => v);
        if (!id && !unnamed) return;
        found ||= !id;
        const timestamp = e.timestamp ?? started;
        if (!timestamp) return skipped('usage without a valid time');
        const modelId = num(u, 1) || e.modelId;
        const output = Math.max(num(u, 3), num(u, 9) + num(u, 10));
        const event = makeEvent({
          key: id ? `antigravity:${id[0]}:${id[1]}` : `antigravity:${session}:${source}:${index}:${n}`,
          timestamp, tool: 'antigravity', account, session,
          model: (modelId === e.modelId ? e.model : undefined) ?? names.get(modelId) ?? MODELS[modelId] ?? (modelId ? `antigravity-model-${modelId}` : undefined),
          input: num(u, 2), cacheRead: num(u, 5), cacheWrite: num(u, 4), output, reasoning: Math.min(output, num(u, 9)),
        });
        if (event) events.push(event);
      }));
      return found;
    };
    const stepsUnnamed = add(steps, 'step', true);
    // Without ids the two cannot be matched, so only one of them is counted.
    add(generations, 'generation', !stepsUnnamed);
    return events;
  } finally { db.close(); }
}

/** Antigravity: antigravity*\/**\/*.db under ~/.gemini, and the profiles T3 Code creates. */
export async function parseAntigravity(source: Source, skip?: Skip): Promise<ParseResult> {
  const result: ParseResult = { events: [], reports: [], warnings: [] };
  const found: UsageEvent[] = [];
  let folders: string[] = [];
  try {
    folders = fs.readdirSync(source.dir, { withFileTypes: true })
      .filter(e => e.isDirectory() && e.name.startsWith('antigravity')).map(e => path.join(source.dir, e.name));
  } catch (e) {
    if (errorName(e) !== 'ENOENT') result.reports.push({ ...newReport(source.dir), error: errorName(e) });
  }
  for (const folder of folders) {
    const conversations = path.join(folder, 'conversations');
    const files = listFiles(fs.existsSync(conversations) ? conversations : folder, result.reports);
    for (const file of files.filter(f => f.endsWith('.db'))) {
      // New rows sit in the write-ahead log first, so a change to either file counts.
      const parts = [file, `${file}-wal`].filter(f => files.includes(f));
      if (skip && parts.map(f => skip(f)).every(Boolean)) continue;
      const report = newReport(file);
      try {
        const events = readDatabase(file, source.account, why => note(report, why));
        if (events) found.push(...events);
      } catch (e) { report.error = errorName(e); }
      result.reports.push(report, ...parts.slice(1).map(f => ({ ...newReport(f), error: report.error })));
      await new Promise(r => setImmediate(r));
    }
  }
  result.events = dedupe(found);
  return result;
}
