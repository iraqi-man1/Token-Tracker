import { describe, expect, it } from 'vitest';
import { buckets, dayStart, resolveRange } from '../src/lib/ranges.ts';

const iso = (t: number) => new Date(t).toISOString();
const range = (view: any, now: string, tz: string, more = {}) => resolveRange({ view, now: Date.parse(now), tz, weekStart: 1, ...more });

describe('ranges', () => {
  it('finds local midnight, also when clocks change or skip midnight', () => {
    expect(iso(dayStart(2026, 3, 8, 'America/New_York'))).toBe('2026-03-08T05:00:00.000Z');
    expect(iso(dayStart(2026, 3, 9, 'America/New_York'))).toBe('2026-03-09T04:00:00.000Z');
    expect(iso(dayStart(2026, 1, 1, 'Asia/Kolkata'))).toBe('2025-12-31T18:30:00.000Z');
    expect(iso(dayStart(2024, 4, 26, 'Africa/Cairo'))).toBe('2024-04-25T22:00:00.000Z'); // 00:00 does not exist
  });
  it('has 23, 24 or 25 hours in a day', () => {
    const hours = (now: string) => buckets(range('today', now, 'America/New_York'), 'America/New_York').length;
    expect([hours('2026-03-08T17:00:00Z'), hours('2026-03-10T17:00:00Z'), hours('2026-11-01T17:00:00Z')]).toEqual([23, 24, 25]);
  });
  it('starts weeks on the chosen day and crosses years', () => {
    expect(iso(range('week', '2026-01-01T12:00:00Z', 'UTC').start)).toBe('2025-12-29T00:00:00.000Z');
    expect(iso(range('week', '2026-01-01T12:00:00Z', 'UTC', { weekStart: 6 }).start)).toBe('2025-12-27T00:00:00.000Z');
    expect(buckets(range('week', '2026-01-01T12:00:00Z', 'UTC'), 'UTC')).toHaveLength(7);
    expect(buckets(range('year', '2026-06-01T12:00:00Z', 'UTC'), 'UTC')).toHaveLength(12);
  });
  it('never lets a longer month overlap its previous period', () => {
    const r = range('month', '2026-03-31T12:00:00Z', 'UTC');
    expect(r.previous!.end).toBe(r.start);
  });
  it('compares a custom range with the same number of days before it, and rejects bad dates', () => {
    const r = range('custom', '2026-03-31T12:00:00Z', 'UTC', { from: '2026-03-10', to: '2026-03-12' });
    expect([iso(r.previous!.start), iso(r.end)]).toEqual(['2026-03-07T00:00:00.000Z', '2026-03-13T00:00:00.000Z']);
    expect(() => range('custom', '2026-03-31T12:00:00Z', 'UTC', { from: '2026-02-30', to: '2026-03-01' })).toThrow(/start date/);
    expect(() => range('custom', '2026-03-31T12:00:00Z', 'UTC', { from: '2026-03-02', to: '2026-03-01' })).toThrow(/start date/);
  });
});
