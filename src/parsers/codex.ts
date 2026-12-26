import { createHash } from 'node:crypto';
import path from 'node:path';
import type { ParseResult, Skip, Source, UsageEvent } from '../types.ts';
import { count, dedupe, makeEvent, text, utc } from '../lib/events.ts';
import { isObject, listFiles, newReport, note, readJsonl, type Json } from '../lib/files.ts';

interface Tokens { input: number; cached: number; cacheWrite: number; output: number; reasoning: number }

/** input_tokens contains cached and cache-write tokens; output_tokens contains reasoning. */
const read = (u: Json): Tokens => ({
  input: count(u.input_tokens), cached: count(u.cached_input_tokens), cacheWrite: count(u.cache_write_input_tokens),
  output: count(u.output_tokens), reasoning: count(u.reasoning_output_tokens),
});
const FIELDS = ['input', 'cached', 'cacheWrite', 'output', 'reasoning'] as const;
const print = (t?: Tokens) => (t ? FIELDS.map(f => t[f]).join(',') : '-');
const minus = (a: Tokens, b: Tokens) => Object.fromEntries(FIELDS.map(f => [f, a[f] - b[f]])) as unknown as Tokens;

function toEvent(t: Tokens, common: Pick<UsageEvent, 'key' | 'timestamp'> & Partial<UsageEvent>) {
  const cacheRead = Math.min(t.cached, t.input);
  const cacheWrite = Math.min(t.cacheWrite, t.input - cacheRead);
  return makeEvent({
    ...common, tool: 'codex', input: t.input - cacheRead - cacheWrite, cacheRead, cacheWrite,
    output: t.output, reasoning: Math.min(t.reasoning, t.output),
  });
}

/** A short one-way label, so the raw account id is never stored or shown. */
export const codexAccountLabel = (id: string) => `codex-${createHash('sha256').update(id).digest('hex').slice(0, 8)}`;

const UUID = /([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.jsonl(?:\.zst)?$/i;
/** Copied history is written in one burst when a fork starts; no real reply arrives this fast. */
const BURST_MS = 1500;

interface Snapshot { total?: Tokens; last?: Tokens }
const snapshot = (line: Json): Snapshot | undefined => {
  if (line.type !== 'event_msg' || line.payload?.type !== 'token_count' || !isObject(line.payload.info)) return;
  const { total_token_usage: total, last_token_usage: last } = line.payload.info;
  return { total: isObject(total) ? read(total) : undefined, last: isObject(last) ? read(last) : undefined };
};

const parentsOf = (meta: Json): string[] =>
  [meta.forked_from_id, meta.parent_thread_id, meta.source?.subagent?.thread_spawn?.parent_thread_id]
    .flatMap(v => text(v) ?? []);

/**
 * Codex: sessions/**\/rollout-*.jsonl and archived_sessions, also zstd-compressed.
 *
 * Newer versions write a token_usage_record per response, with a unique response id: exact.
 * Otherwise usage is the increase of the cumulative total between token_count events. The total is
 * preferred over last_token_usage because compaction raises the total but leaves "last" stale.
 */
export async function parseCodex(source: Source, accountNames: Record<string, string> = {}, skip?: Skip): Promise<ParseResult> {
  const result: ParseResult = { events: [], reports: [], warnings: [] };
  const files = path.basename(path.dirname(source.dir)) === 'codex-samples' // written by T3 Code
    ? listFiles(source.dir, result.reports).filter(f => f.endsWith('.jsonl'))
    : ['sessions', 'archived_sessions'].flatMap(d => listFiles(path.join(source.dir, d), result.reports))
      .filter(f => /^rollout-.*\.jsonl(\.zst)?$/.test(path.basename(f)));
  const byThread = new Map<string, string[]>();
  for (const f of files) {
    const id = UUID.exec(f)?.[1]?.toLowerCase();
    if (id) byThread.set(id, [...(byThread.get(id) ?? []), f]);
  }

  /** Every cumulative snapshot of a parent thread, to recognize copies of it in a fork. */
  const cache = new Map<string, Promise<Set<string>>>();
  const snapshotsOf = (id: string, self: string) => {
    const cacheKey = `${id}|${byThread.get(id)?.includes(self) ? self : ''}`;
    let p = cache.get(cacheKey);
    if (!p) cache.set(cacheKey, p = (async () => {
      const set = new Set<string>();
      for (const f of byThread.get(id) ?? []) {
        if (f === self) continue;
        for await (const line of readJsonl(f, newReport(f))) {
          const s = snapshot(line);
          if (s) set.add(`${print(s.total)}|${print(s.last)}`);
        }
      }
      return set;
    })());
    return p;
  };

  const found: UsageEvent[] = [];
  for (const file of files) {
    if (skip?.(file)) continue;
    const report = newReport(file);
    result.reports.push(report);
    let thread = UUID.exec(file)?.[1]?.toLowerCase() ?? path.basename(file).replace(/\.jsonl(\.zst)?$/, '');
    let started = false;
    let project: string | undefined;
    let account = source.account;
    let model: string | undefined;
    let startMs = NaN;
    let inheritsByReference = false;
    const parents = new Set<string>();
    let inPrefix = true; // still inside history copied from the parent?
    let previous: Tokens | undefined;
    let recordsPending = false; // response records not yet matched by a rise of the total
    let epoch = 0; // the total can restart within a file

    const add = (t: Tokens, key: string, timestamp: string, session: string, m?: string) => {
      const e = toEvent(t, { key, timestamp, account, model: m ?? model, project, session });
      if (e) found.push(e);
    };

    for await (const line of readJsonl(file, report)) {
      const p = line.payload;
      if (!isObject(p)) continue;

      if (line.type === 'session_meta') {
        const id = text(p.id)?.toLowerCase();
        if (!started) {
          started = true;
          thread = id ?? thread;
          project = text(p.cwd);
          startMs = Date.parse(line.timestamp ?? p.timestamp);
          inheritsByReference = isObject(p.history_base);
          const creator = text(p.creator_account_id);
          if (creator) { const label = codexAccountLabel(creator); account = accountNames[label] ?? account ?? label; }
        } else if (id && id !== thread) parents.add(id); // a copied header names the parent
        for (const parent of parentsOf(p)) if (parent.toLowerCase() !== thread) parents.add(parent.toLowerCase());
        continue;
      }
      if (line.type === 'turn_context') { model = text(p.model) ?? model; continue; }

      const timestamp = utc(line.timestamp);

      // Exact per-response usage. Copies in forks keep the response id, so they collapse on the key.
      const review = line.type === 'event_msg' && p.type === 'raw_response_completed' && isObject(p.guardian);
      if (line.type === 'token_usage_record' || review) {
        const usage = review ? p.token_usage : p.usage;
        const id = text(p.response_id);
        if (!isObject(usage) || !id) continue;
        if (!timestamp) { note(report, 'usage without a valid time'); continue; }
        // An automatic review is billed separately and is not part of this thread's total.
        if (!review) recordsPending = true;
        add(read(usage), `codex:response:${id}`, timestamp, text(p.thread_id) ?? thread, text(review ? p.guardian.model : p.model));
        continue;
      }

      const s = snapshot(line);
      if (!s || (!s.total && !s.last)) continue;
      const { total, last } = s;

      if (inPrefix && parents.size) {
        let known = false;
        let copied = false;
        for (const parent of parents) {
          const set = await snapshotsOf(parent, file);
          known ||= set.size > 0;
          copied ||= set.has(`${print(total)}|${print(last)}`);
        }
        // Without the parent's file, fall back on timing or on the reference to inherited history.
        if (!known) copied = Date.parse(line.timestamp) - startMs < BURST_MS || (inheritsByReference && !recordsPending);
        if (copied) {
          note(report, known ? 'copied history skipped' : 'copied history skipped (parent log missing)');
          previous = total ?? previous;
          recordsPending = false;
          continue;
        }
      }
      inPrefix = false;

      let used: Tokens;
      if (total && previous) {
        if (print(total) === print(previous)) continue; // repeated event
        const delta = minus(total, previous);
        if (FIELDS.some(f => delta[f] < 0)) { epoch++; used = last ?? total; note(report, 'total restarted'); } else used = delta;
      } else {
        used = last ?? total!; // the first total may include inherited usage
        if (total && last && print(total) !== print(last)) note(report, 'first total differs from its turn');
      }
      previous = total ?? previous;
      if (!used.input && !used.output) continue; // a context-size estimate, not usage

      if (recordsPending) { recordsPending = false; continue; } // already counted exactly
      if (!timestamp) { note(report, 'usage without a valid time'); continue; }
      add(used, `codex:total:${thread}:${epoch}:${total ? print(total) : `${timestamp}:${print(last)}`}`, timestamp, thread);
    }
  }
  result.events = dedupe(found);
  return result;
}
