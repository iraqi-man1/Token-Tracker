const formatters = new Map<string, Intl.DateTimeFormat>();

export const localTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Wall-clock time in a time zone, daylight saving included. */
export function localParts(time: number, timeZone: string): { y: number; m: number; d: number; h: number; min: number } {
  let f = formatters.get(timeZone);
  if (!f) {
    formatters.set(timeZone, f = new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
    }));
  }
  const p: Record<string, number> = {};
  for (const { type, value } of f.formatToParts(time)) p[type] = Number(value);
  return { y: p.year!, m: p.month!, d: p.day!, h: p.hour!, min: p.minute! };
}

/** Calendar day (YYYY-MM-DD) in a time zone. */
export function localDay(time: string | number, timeZone: string): string {
  const p = localParts(typeof time === 'number' ? time : Date.parse(time), timeZone);
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}
