import { localDay, localParts } from './time.ts';

export const VIEWS = ['24h', 'today', 'week', 'month', 'year', 'all', 'custom'] as const;
export type View = typeof VIEWS[number];
export type Unit = 'hour' | 'day' | 'month';
export interface Range { start: number; end: number; previous?: { start: number; end: number }; unit: Unit; axisEnd: number }

const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

/** First instant of a calendar day in a time zone. Day and month may overflow, as in Date.UTC. */
export function dayStart(y: number, m: number, d: number, tz: string): number {
  const wall = Date.UTC(y, m - 1, d);
  let t = wall;
  for (let i = 0; i < 2; i++) { const p = localParts(t, tz); t -= Date.UTC(p.y, p.m - 1, p.d, p.h, p.min) - wall; }
  // Where clocks skip midnight, the day starts at 01:00.
  while (localDay(t, tz) < new Date(wall).toISOString().slice(0, 10)) t += HOUR / 2;
  return t;
}

export interface RangeInput { view: View; now: number; tz: string; weekStart: number; from?: string; to?: string; earliest?: number }

/**
 * Turns a view into exact UTC bounds. For a period still in progress, "previous" covers the same
 * elapsed time, so a Tuesday morning is compared with last week up to Tuesday morning.
 */
export function resolveRange({ view, now, tz, weekStart, from, to, earliest }: RangeInput): Range {
  const { y, m, d } = localParts(now, tz);
  const end = now + 1;
  const calendar = (start: number, next: number, prev: number, unit: Unit): Range =>
    ({ start, end, unit, axisEnd: next, previous: { start: prev, end: Math.min(prev + (end - start), start) } });
  switch (view) {
    case '24h': return { start: end - DAY, end, unit: 'hour', axisEnd: end, previous: { start: end - 2 * DAY, end: end - DAY } };
    case 'today': return calendar(dayStart(y, m, d, tz), dayStart(y, m, d + 1, tz), dayStart(y, m, d - 1, tz), 'hour');
    case 'week': {
      const back = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() - weekStart + 7) % 7;
      return calendar(dayStart(y, m, d - back, tz), dayStart(y, m, d - back + 7, tz), dayStart(y, m, d - back - 7, tz), 'day');
    }
    case 'month': return calendar(dayStart(y, m, 1, tz), dayStart(y, m + 1, 1, tz), dayStart(y, m - 1, 1, tz), 'day');
    case 'year': return calendar(dayStart(y, 1, 1, tz), dayStart(y + 1, 1, 1, tz), dayStart(y - 1, 1, 1, tz), 'month');
    case 'all': {
      const start = earliest === undefined ? dayStart(y, m, d, tz) : dayStart(...dayOf(earliest, tz), tz);
      return { start, end, axisEnd: end, unit: end - start > 92 * DAY ? 'month' : 'day' };
    }
    case 'custom': {
      const [a, b] = [parseDay(from), parseDay(to)];
      if (!a || !b || Date.UTC(a[0], a[1] - 1, a[2]) > Date.UTC(b[0], b[1] - 1, b[2])) throw new RangeError('Choose a start date that is not after the end date.');
      const start = dayStart(...a, tz);
      const stop = dayStart(b[0], b[1], b[2] + 1, tz);
      const days = Math.round((Date.UTC(b[0], b[1] - 1, b[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / DAY) + 1;
      return { start, end: stop, axisEnd: stop, unit: days <= 2 ? 'hour' : days <= 92 ? 'day' : 'month', previous: { start: dayStart(a[0], a[1], a[2] - days, tz), end: start } };
    }
  }
}

const dayOf = (t: number, tz: string): [number, number, number] => { const p = localParts(t, tz); return [p.y, p.m, p.d]; };
function parseDay(v?: string): [number, number, number] | undefined {
  const g = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v ?? '');
  if (!g) return;
  const r: [number, number, number] = [+g[1]!, +g[2]!, +g[3]!];
  return new Date(Date.UTC(r[0], r[1] - 1, r[2])).toISOString().startsWith(v!) ? r : undefined;
}

/** Start of the bucket holding t. Clock hours are kept apart when an hour repeats in autumn. */
export function bucketStart(t: number, unit: Unit, tz: string): number {
  const p = localParts(t, tz);
  if (unit === 'hour') return Math.floor(t / 60_000) * 60_000 - p.min * 60_000;
  return dayStart(p.y, p.m, unit === 'day' ? p.d : 1, tz);
}

/** Every bucket start in a range, empty ones included. */
export function buckets(r: Range, tz: string): number[] {
  const out: number[] = [];
  let t = bucketStart(r.start, r.unit, tz);
  while (t < r.axisEnd) {
    out.push(t);
    if (r.unit === 'hour') t += HOUR;
    else { const p = localParts(t, tz); t = r.unit === 'day' ? dayStart(p.y, p.m, p.d + 1, tz) : dayStart(p.y, p.m + 1, 1, tz); }
  }
  return out;
}
