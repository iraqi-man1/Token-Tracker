import { useEffect, useMemo, useState } from 'react';
import type { Day, Measure } from './api.ts';
import { useWidth } from './Chart.tsx';
import { dayName, full, short } from './format.ts';

const DAY = 86_400_000;
const LEFT = 38;
const TOP = 20;

/**
 * The last 365 days, and the way to choose a period: press a day, or drag across several.
 * The chosen period is outlined, whichever way it was chosen.
 */
export function YearMap({ days, measure, weekStart, from, to, onSelect }: {
  days: Day[]; measure: Measure; weekStart: number; from: string; to: string; onSelect: (from: string, to: string) => void;
}) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [drag, setDrag] = useState<[number, number] | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  useEffect(() => { box.current!.scrollLeft = box.current!.scrollWidth; }, [days.length, width]);

  // Levels are quartiles of the active days, so one huge day does not flatten the rest.
  const cuts = useMemo(() => {
    const active = days.map(d => d[measure]).filter(Boolean).sort((a, b) => a - b);
    return [0.25, 0.5, 0.75].map(q => active[Math.floor(q * active.length)] ?? 0);
  }, [days, measure]);
  const offset = days[0] ? (new Date(days[0].day).getUTCDay() - weekStart + 7) % 7 : 0;
  const columns = Math.ceil((days.length + offset) / 7);
  const pitch = Math.min(26, Math.max(17, (width - LEFT) / Math.max(1, columns)));
  const size = pitch - 3;
  const at = (i: number) => ({ c: Math.floor((i + offset) / 7), r: (i + offset) % 7 });

  const fromProps: [number, number] = [days.findIndex(d => d.day >= from), days.findLastIndex(d => d.day <= to)];
  const [a, b] = drag ? [Math.min(...drag), Math.max(...drag)] : fromProps;
  const chosen = a >= 0 && b >= a;

  /** Outline around whole weeks with a step at each end. */
  const outline = () => {
    const [s, e] = [at(a), at(b)];
    const x = (c: number) => LEFT + c * pitch - 1.5;
    const y = (r: number) => TOP + r * pitch - 1.5;
    if (s.c === e.c) return `M${x(s.c)},${y(s.r)}H${x(s.c + 1)}V${y(e.r + 1)}H${x(s.c)}Z`;
    if (e.c === s.c + 1 && e.r < s.r) return `M${x(s.c)},${y(s.r)}H${x(s.c + 1)}V${y(7)}H${x(s.c)}ZM${x(e.c)},${y(0)}H${x(e.c + 1)}V${y(e.r + 1)}H${x(e.c)}Z`;
    return `M${x(s.c)},${y(s.r)}H${x(s.c + 1)}V${y(0)}H${x(e.c + 1)}V${y(e.r + 1)}H${x(e.c)}V${y(7)}H${x(s.c)}Z`;
  };

  const dayAt = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const c = Math.floor((e.clientX - r.left - LEFT) / pitch);
    const row = Math.floor((e.clientY - r.top - TOP) / pitch);
    const i = c * 7 + row - offset;
    return row >= 0 && row < 7 && i >= 0 && i < days.length ? i : null;
  };
  const finish = () => { if (drag) onSelect(days[a]!.day, days[b]!.day); setDrag(null); };
  const key = (e: React.KeyboardEvent) => {
    const step = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[e.key];
    const now = cursor ?? days.length - 1;
    if (step) {
      e.preventDefault();
      const next = Math.min(days.length - 1, Math.max(0, now + step));
      setCursor(next);
      setDrag(e.shiftKey ? [drag?.[0] ?? now, next] : null);
    } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (drag) finish(); else onSelect(days[now]!.day, days[now]!.day); }
  };

  const shown = cursor === null ? null : days[cursor];
  const selected = chosen ? days.slice(a, b + 1).reduce((s, d) => s + d[measure], 0) : 0;
  let lastLabel = -3;
  return (
    <section className="year" aria-label="The last 365 days">
      <div className="scroll" ref={box}>
        <svg width={LEFT + columns * pitch} height={TOP + 7 * pitch} tabIndex={0} role="group"
          aria-label="Choose a period. Arrow keys move by day and week, Shift with the arrows selects several days, Enter confirms."
          onPointerDown={e => { const i = dayAt(e); if (i === null || e.button) return; if (e.pointerType === 'mouse') { e.currentTarget.setPointerCapture(e.pointerId); setDrag([i, i]); } setCursor(i); }}
          onPointerMove={e => { const i = dayAt(e); setCursor(i); if (drag && i !== null) setDrag([drag[0], i]); }}
          onPointerUp={finish} onPointerCancel={() => setDrag(null)} onPointerLeave={() => { if (!drag) setCursor(null); }}
          onClick={e => { if (!drag && (e.nativeEvent as PointerEvent).pointerType !== 'mouse' && cursor !== null) onSelect(days[cursor]!.day, days[cursor]!.day); }}
          onKeyDown={key} onBlur={() => { setCursor(null); setDrag(null); }}>
          {[0, 2, 4].map(r => <text key={r} x={0} y={TOP + r * pitch + size / 2 + 4}>{dayName(new Date(Date.UTC(2023, 0, 1) + ((weekStart + r) % 7) * DAY).toISOString().slice(0, 10), { weekday: 'short' })}</text>)}
          {days.map((d, i) => {
            const { c } = at(i);
            if (!d.day.endsWith('-01') || c - lastLabel < 3) return null;
            lastLabel = c;
            return <text key={d.day} x={LEFT + c * pitch} y={11}>{dayName(d.day, d.day.slice(5, 7) === '01' ? { month: 'short', year: 'numeric' } : { month: 'short' })}</text>;
          })}
          {days.map((d, i) => {
            const { c, r } = at(i);
            const level = d[measure] ? 1 + cuts.filter(x => d[measure] >= x).length : 0;
            return <rect key={d.day} x={LEFT + c * pitch} y={TOP + r * pitch} width={size} height={size} rx={2} className={`l${level}${chosen && (i < a || i > b) ? ' out' : ''}${cursor === i ? ' at' : ''}`} />;
          })}
          {chosen && <path className="chosen" d={outline()} />}
        </svg>
      </div>
      <p className="read" aria-live="polite">
        {drag && a !== b ? <><b>{full(selected)}</b> from {dayName(days[a]!.day)} to {dayName(days[b]!.day)}</>
          : shown ? <><b>{full(shown[measure])}</b> on {dayName(shown.day)}</>
            : 'Press a day to open it, or drag across days to choose a period.'}
        <span className="scale">0{[0, 1, 2, 3, 4].map(l => <i key={l} className={`l${l}`} />)}{short(Math.max(0, ...days.map(d => d[measure])))}</span>
      </p>
    </section>
  );
}
