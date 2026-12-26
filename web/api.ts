export const TOOLS = ['claude', 'codex', 'gemini', 'antigravity'] as const;
export const TOOL_NAMES: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini CLI', antigravity: 'Antigravity' };
export const VIEWS = [['24h', 'Last 24 hours'], ['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['year', 'This year'], ['all', 'All time'], ['custom', 'Custom']] as const;

export interface Sums { events: number; input: number; cacheRead: number; cacheWrite: number; output: number; reasoning: number; total: number }
export interface Row extends Sums { name: string }
export interface Bucket { t: number; tools: Record<string, { total: number; noCache: number }> }
export interface Summary {
  range: { start: number; end: number; unit: 'hour' | 'day' | 'month'; previous: { start: number; end: number } | null };
  matrix: { account: string; tool: string; model: string; total: number; noCache: number }[]; totals: Sums; previous: Sums | null; series: Bucket[];
  byTool: Row[]; byModel: (Row & { cost: number | null })[]; projects: Row[];
  sessions: (Row & { tool: string; project: string; first: number; last: number })[];
  cost: { total: number; unpriced: { name: string; total: number }[]; asOf: string; file: string; error: string | null };
}
export interface Day { day: string; total: number; noCache: number }
export interface Status {
  earliest: { tool: string; ts: number }[]; options: Record<Filter, string[]>;
  problems: { path: string; error: string | null; badLines: number }[];
  sources: { tool: string; dir: string; account: string | null; total: number; last: number | null }[];
  logAccounts: { label: string; name: string | null; total: number }[];
  syncing: boolean; lastSync: { at: string; added: number; warnings: string[] } | null; lastSyncError: string | null;
  desktop: boolean; background: boolean; weekStart: number; timeZone: string; database: string;
}
export type Filter = 'account' | 'tool' | 'model' | 'project';
export type Query = Partial<Record<Filter | 'view' | 'from' | 'to', string>>;
export type Measure = 'total' | 'noCache';

export const params = (q: Query) => new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][]).toString();

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let r: Response;
  try { r = await fetch(path, init); } catch { throw new Error('TokenTrack is not running. Start it again with "npm start".'); }
  const data = await r.json();
  if (!r.ok) throw new Error(data.error ?? 'The request failed.');
  return data;
}
export const get = <T>(path: string, signal?: AbortSignal) => call<T>(path, { signal });
export const post = <T>(path: string, body: object = {}) =>
  call<T>(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
