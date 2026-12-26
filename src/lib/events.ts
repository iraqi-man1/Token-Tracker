import { UNASSIGNED, UNKNOWN, type UsageEvent } from '../types.ts';

export const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
export const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

export function utc(v: unknown): string | undefined {
  if (typeof v !== 'string' && typeof v !== 'number') return;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

type Fields = Omit<UsageEvent, 'total' | 'account' | 'model' | 'project' | 'session' | 'cacheWrite1h'>
  & Partial<Pick<UsageEvent, 'account' | 'model' | 'project' | 'session' | 'cacheWrite1h'>>;

/** Builds an event with its total, or undefined when no tokens were used. */
export function makeEvent(f: Fields): UsageEvent | undefined {
  const total = f.input + f.cacheRead + f.cacheWrite + f.output;
  if (total === 0) return;
  return {
    ...f, total,
    account: f.account ?? UNASSIGNED, model: f.model ?? UNKNOWN, project: f.project ?? UNKNOWN,
    session: f.session ?? UNKNOWN, cacheWrite1h: f.cacheWrite1h ?? 0,
  };
}

/**
 * Combines two copies of the same event. The result does not depend on the order, so files can be
 * imported in any sequence: usage comes from the most complete copy (counts only grow while a
 * reply streams), and who/where/when comes from the earliest copy, i.e. the original.
 */
export function mergeEvents(a: UsageEvent, b: UsageEvent): UsageEvent {
  const rank = (e: UsageEvent) => [e.output, e.total, e.reasoning, e.cacheWrite1h, e.input, e.cacheRead];
  const [ra, rb] = [rank(a), rank(b)];
  const i = ra.findIndex((v, n) => v !== rb[n]);
  const usage = i === -1 || ra[i]! > rb[i]! ? a : b;
  const id = (e: UsageEvent) => [e.timestamp, e.session, e.project, e.model, e.account].join('\0');
  const [origin, other] = id(a) <= id(b) ? [a, b] : [b, a];
  const known = (k: 'model' | 'project' | 'session' | 'account') =>
    (origin[k] === UNKNOWN || origin[k] === UNASSIGNED ? other[k] : origin[k]);
  return {
    ...usage, timestamp: origin.timestamp,
    model: known('model'), project: known('project'), session: known('session'), account: known('account'),
  };
}

export function dedupe(events: Iterable<UsageEvent>): UsageEvent[] {
  const byKey = new Map<string, UsageEvent>();
  for (const e of events) {
    const seen = byKey.get(e.key);
    byKey.set(e.key, seen ? mergeEvents(seen, e) : e);
  }
  return [...byKey.values()].sort((a, b) => (a.timestamp < b.timestamp ? -1 : a.timestamp > b.timestamp ? 1 : a.key < b.key ? -1 : 1));
}
