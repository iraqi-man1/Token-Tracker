import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { Readable } from 'node:stream';
import type { FileReport } from '../types.ts';

export type Json = Record<string, any>;

export const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
export const newReport = (file: string): FileReport => ({ file, lines: 0, badLines: 0, notes: {} });
export const note = (r: FileReport, what: string, n = 1) => { r.notes[what] = (r.notes[what] ?? 0) + n; };
// Only the code or class: messages can quote file content.
export const errorName = (e: unknown): string => (e as NodeJS.ErrnoException)?.code ?? (e as Error)?.name ?? 'error';

/** Lists files under a folder, sorted. A missing folder is empty; an unreadable one is reported. */
export function listFiles(dir: string, reports: FileReport[]): string[] {
  const out: string[] = [];
  const visit = (d: string) => {
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (e) {
      if (errorName(e) !== 'ENOENT') reports.push({ ...newReport(d), error: errorName(e) });
      return;
    }
    for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) visit(p);
      else if (e.isFile()) out.push(p);
    }
  };
  visit(dir);
  return out;
}

/** Streams the JSON objects of a .jsonl or .jsonl.zst file. Bad lines are counted, never thrown. */
export async function* readJsonl(file: string, report: FileReport): AsyncGenerator<Json> {
  const parse = (line: string, last: boolean): Json | undefined => {
    const text = line.trim();
    if (!text) return;
    report.lines++;
    try {
      const v: unknown = JSON.parse(text);
      if (isObject(v)) return v;
      report.badLines++;
    } catch {
      // The tool may still be writing the last line; the next sync reads it complete.
      if (last) note(report, 'incomplete last line'); else report.badLines++;
    }
    return;
  };
  try {
    let input: Readable = fs.createReadStream(file);
    if (file.endsWith('.zst')) {
      const raw = input;
      const unzip = zlib.createZstdDecompress();
      raw.on('error', e => unzip.destroy(e));
      input = raw.pipe(unzip);
    }
    input.setEncoding('utf8');
    let parts: string[] = [];
    let first = true;
    for await (const chunk of input as AsyncIterable<string>) {
      let start = 0;
      let end: number;
      while ((end = chunk.indexOf('\n', start)) !== -1) {
        parts.push(chunk.slice(start, end));
        let line = parts.join('');
        parts = [];
        if (first) { line = line.replace(/^\uFEFF/, ''); first = false; }
        const v = parse(line, false);
        if (v) yield v;
        start = end + 1;
      }
      parts.push(chunk.slice(start));
    }
    const v = parse(parts.join(''), true);
    if (v) yield v;
  } catch (e) {
    report.error = errorName(e);
  }
}
