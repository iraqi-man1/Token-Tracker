import type { Config } from './config.ts';
import { dedupe } from './lib/events.ts';
import { errorName, newReport } from './lib/files.ts';
import { parseAntigravity } from './parsers/antigravity.ts';
import { parseClaude } from './parsers/claude.ts';
import { parseCodex } from './parsers/codex.ts';
import { parseGemini } from './parsers/gemini.ts';
import type { ParseResult, Skip, Source, UsageEvent } from './types.ts';

export function parseSource(source: Source, codexAccounts: Record<string, string> = {}, skip?: Skip): Promise<ParseResult> {
  switch (source.tool) {
    case 'claude': return parseClaude(source, skip);
    case 'codex': return parseCodex(source, codexAccounts, skip);
    case 'gemini': return parseGemini(source, skip);
    case 'antigravity': return parseAntigravity(source, skip);
  }
}

/** Runs every parser. One failing parser is reported and does not stop the others. */
export async function collect(config: Config): Promise<ParseResult> {
  const result: ParseResult = { events: [], reports: [], warnings: [] };
  const batches: UsageEvent[][] = [];
  for (const source of config.sources) {
    try {
      const r = await parseSource(source, config.codexAccounts);
      batches.push(r.events);
      result.reports = result.reports.concat(r.reports);
      result.warnings.push(...r.warnings);
    } catch (e) {
      result.reports.push({ ...newReport(source.dir), error: errorName(e) });
      result.warnings.push(`${source.tool}: this parser failed (${errorName(e)}); the other tools are unaffected.`);
    }
  }
  result.events = dedupe(batches.flat());
  return result;
}
