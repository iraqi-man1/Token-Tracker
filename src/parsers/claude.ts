import path from 'node:path';
import type { ParseResult, Skip, Source, UsageEvent } from '../types.ts';
import { count, dedupe, makeEvent, text, utc } from '../lib/events.ts';
import { isObject, listFiles, newReport, note, readJsonl, type Json } from '../lib/files.ts';

function toEvent(key: string, usage: Json, common: Pick<UsageEvent, 'timestamp'> & Partial<UsageEvent>) {
  const split = isObject(usage.cache_creation) ? usage.cache_creation : {};
  const oneHour = count(split.ephemeral_1h_input_tokens);
  const cacheWrite = typeof usage.cache_creation_input_tokens === 'number'
    ? count(usage.cache_creation_input_tokens)
    : oneHour + count(split.ephemeral_5m_input_tokens);
  return makeEvent({
    ...common, key, tool: 'claude',
    input: count(usage.input_tokens), cacheRead: count(usage.cache_read_input_tokens), cacheWrite,
    cacheWrite1h: Math.min(oneHour, cacheWrite), output: count(usage.output_tokens),
    reasoning: count(usage.output_tokens_details?.thinking_tokens),
  });
}

/**
 * Claude Code: <config>/projects/**\/*.jsonl, subagent files included.
 * One message is written as several lines and copied into resumed sessions, so the key is
 * message id + request id. Cache reads and writes are separate from input_tokens.
 */
export async function parseClaude(source: Source, skip?: Skip): Promise<ParseResult> {
  const result: ParseResult = { events: [], reports: [], warnings: [] };
  const found: UsageEvent[] = [];
  for (const file of listFiles(path.join(source.dir, 'projects'), result.reports)) {
    if (!file.endsWith('.jsonl') || skip?.(file)) continue;
    const report = newReport(file);
    result.reports.push(report);
    let project: string | undefined;
    for await (const line of readJsonl(file, report)) {
      project ??= text(line.cwd); // the folder the session started in
      // Older versions also echoed subagent replies inside "progress" lines.
      const record = line.type === 'progress' && isObject(line.data?.message) ? line.data.message : line;
      const message = record.message;
      if (record.type !== 'assistant' || !isObject(message) || !isObject(message.usage)) continue;
      const timestamp = utc(record.timestamp ?? line.timestamp);
      if (!timestamp) { note(report, 'usage without a valid time'); continue; }
      const id = text(message.id);
      const request = text(record.requestId) ?? '';
      const fallback = text(record.uuid);
      if (!id && !fallback) { note(report, 'usage without an id'); continue; }
      const key = id ? `claude:${id}:${request}` : `claude:uuid:${fallback}`;
      const common = {
        timestamp, account: source.account, model: text(message.model), project,
        session: text(record.sessionId) ?? text(line.sessionId) ?? path.basename(file, '.jsonl'),
      };
      const event = toEvent(key, message.usage, common);
      if (event) found.push(event);
      // The API leaves compaction and advisor steps out of the top-level numbers.
      const steps: unknown[] = Array.isArray(message.usage.iterations) ? message.usage.iterations : [];
      steps.forEach((step, i) => {
        if (!isObject(step) || (step.type !== 'compaction' && step.type !== 'advisor_message')) return;
        const extra = toEvent(`${key}#${i}`, step, { ...common, model: text(step.model) ?? common.model });
        if (extra) found.push(extra);
      });
    }
  }
  result.events = dedupe(found);
  return result;
}
