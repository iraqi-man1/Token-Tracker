export const full = (n: number) => n.toLocaleString('en-US');
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
export const short = (n: number) => compact.format(n);
export const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
export const percent = (n: number) => `${n > 0 && n < 0.001 ? '<0.1' : (n * 100).toFixed(1)}%`;

export const date = (t: number, tz: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(undefined, { timeZone: tz, ...o }).format(t);
export const dayName = (day: string, o: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) =>
  new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', ...o }).format(Date.parse(day));
/** YYYY-MM-DD in a time zone. */
export const dayOf = (t: number, tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(t);

/** The last two folders are enough to recognize a project; the full path is in the tooltip. */
export const project = (p: string) => (p === 'unknown' ? 'Unknown' : p.split(/[\\/]/).filter(Boolean).slice(-2).join('/') || p);
export const account = (a: string) => (a === 'unassigned' ? 'Unassigned' : a.replace(/^codex-([0-9a-f]{4})[0-9a-f]{4}$/, 'Codex $1'));

export function ago(iso: string, now: number): string {
  const m = Math.floor((now - Date.parse(iso)) / 60_000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago`;
}

/** Clean axis ticks from zero: steps of 1, 2 or 5 times a power of ten. */
export function ticks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].map(m => m * pow).find(s => s >= raw)!);
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}
