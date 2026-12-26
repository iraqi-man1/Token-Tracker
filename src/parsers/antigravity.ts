import fs from 'node:fs';
import path from 'node:path';
import type { ParseResult, Source } from '../types.ts';
import { errorName, listFiles, newReport } from '../lib/files.ts';

/**
 * Antigravity keeps conversations in SQLite databases with an undocumented binary encoding.
 * Until that encoding is confirmed on real files, this only reports that data exists:
 * no token numbers are produced or estimated.
 */
export async function parseAntigravity(source: Source): Promise<ParseResult> {
  const result: ParseResult = { events: [], reports: [], warnings: [] };
  let folders: string[] = [];
  try {
    folders = fs.readdirSync(source.dir, { withFileTypes: true })
      .filter(e => e.isDirectory() && e.name.startsWith('antigravity')).map(e => path.join(source.dir, e.name));
  } catch (e) {
    if (errorName(e) !== 'ENOENT') result.reports.push({ ...newReport(source.dir), error: errorName(e) });
  }
  const databases = folders.flatMap(f => listFiles(f, result.reports)).filter(f => /\.db$/i.test(f)).length;
  if (folders.length) {
    result.warnings.push(`Antigravity: found ${databases} database(s), but the format is unconfirmed. Exact token counts unavailable; none are shown.`);
  }
  return result;
}
