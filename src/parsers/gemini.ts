import fs from 'node:fs';
import path from 'node:path';
import type { ParseResult, Skip, Source, UsageEvent } from '../types.ts';
import { count, dedupe, makeEvent, text, utc } from '../lib/events.ts';
import { errorName, isObject, listFiles, newReport, note, readJsonl, type Json } from '../lib/files.ts';

/** <config>/tmp/<project>/.project_root holds the project path in recent versions. */
function projectOf(file: string, tmp: string): string {
  const folder = path.relative(tmp, file).split(path.sep)[0]!;
  try { return fs.readFileSync(path.join(tmp, folder, '.project_root'), 'utf8').trim() || folder; } catch { return folder; }
}

/**
 * Gemini CLI: tmp/<project>/chats/**, legacy .json and current .jsonl.
 * A message is rewritten when its token counts arrive, and resuming a .json chat copies it to
 * .jsonl, so the key is the message id. Rewound messages stay counted: their tokens were spent.
 */
export async function parseGemini(source: Source, skip?: Skip): Promise<ParseResult> {
  const result: ParseResult = { events: [], reports: [], warnings: [] };
  const found: UsageEvent[] = [];
  const tmp = path.join(source.dir, 'tmp');
  for (const file of listFiles(tmp, result.reports)) {
    if (path.relative(tmp, file).split(path.sep)[1] !== 'chats' || !/\.jsonl?$/.test(file) || skip?.(file)) continue;
    const report = newReport(file);
    result.reports.push(report);
    const project = projectOf(file, tmp);
    let session = path.basename(file).replace(/\.jsonl?$/, '');

    const addMessage = (m: unknown) => {
      if (!isObject(m) || m.type !== 'gemini' || !isObject(m.tokens)) return;
      const id = text(m.id);
      const timestamp = utc(m.timestamp);
      if (!id || !timestamp) { note(report, 'usage without an id or valid time'); return; }
      const t = m.tokens;
      const [prompt, reply, thoughts, tool] = [count(t.input), count(t.output), count(t.thoughts), count(t.tool)];
      // Tool-use prompt tokens are extra input, unless the recorded total shows they are in `input`.
      const extra = count(t.total) === prompt + reply + thoughts ? 0 : tool;
      const cacheRead = Math.min(count(t.cached), prompt);
      const event = makeEvent({
        key: `gemini:${id}`, timestamp, tool: 'gemini', account: source.account, model: text(m.model), project, session,
        input: prompt - cacheRead + extra, cacheRead, cacheWrite: 0,
        output: reply + thoughts, reasoning: thoughts, // unlike Codex, thoughts are not inside output
      });
      if (event) found.push(event);
    };
    const addRecord = (o: Json) => {
      session = text(o.sessionId) ?? session;
      addMessage(o);
      for (const list of [o.messages, o.$set?.messages]) if (Array.isArray(list)) list.forEach(addMessage);
    };

    if (file.endsWith('.jsonl')) for await (const o of readJsonl(file, report)) addRecord(o);
    else {
      try {
        const o: unknown = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
        if (isObject(o)) addRecord(o);
      } catch (e) { report.error = errorName(e); }
    }
  }
  result.events = dedupe(found);
  return result;
}
