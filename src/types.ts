export type Tool = 'claude' | 'codex' | 'gemini' | 'antigravity';

/** One normalized usage event. Token fields never overlap, except the two marked informational. */
export interface UsageEvent {
  /** Globally unique and stable: re-importing the same usage always gives the same key. */
  key: string;
  /** UTC, ISO 8601. */
  timestamp: string;
  tool: Tool;
  /** A label you configured, an id found in the logs, or UNASSIGNED. Never guessed. */
  account: string;
  model: string;
  project: string;
  session: string;
  /** Uncached input. */
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
  /** Informational: already inside `output`. */
  reasoning: number;
  /** Informational: the part of `cacheWrite` with a one-hour lifetime (priced differently). */
  cacheWrite1h: number;
  /** input + cacheRead + cacheWrite + output */
  total: number;
}

export const UNASSIGNED = 'unassigned';
export const UNKNOWN = 'unknown';

/** A log folder to read, with the account it belongs to (if known). */
export interface Source {
  tool: Tool;
  dir: string;
  account?: string;
}

export interface FileReport {
  file: string;
  lines: number;
  badLines: number;
  /** Set when the file could not be read to the end. Events found before the error are kept. */
  error?: string;
  notes: Record<string, number>;
}

/** Tells a parser to leave out a file, e.g. because it has not changed since the last sync. */
export type Skip = (file: string) => boolean;

export interface ParseResult {
  events: UsageEvent[];
  reports: FileReport[];
  /** Human-readable limits, e.g. "exact counts unavailable". */
  warnings: string[];
}
