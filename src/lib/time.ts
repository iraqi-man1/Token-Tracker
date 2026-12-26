const formatters = new Map<string, Intl.DateTimeFormat>();

export const localTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Calendar day (YYYY-MM-DD) of a UTC timestamp in a time zone, daylight saving included. */
export function localDay(timestamp: string, timeZone: string): string {
  let f = formatters.get(timeZone);
  if (!f) formatters.set(timeZone, f = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }));
  const p = Object.fromEntries(f.formatToParts(new Date(timestamp)).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
