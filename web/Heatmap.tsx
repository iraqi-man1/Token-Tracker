import { useEffect, useState } from 'react';
import type { Day, Measure } from './api.ts';
import { useWidth } from './Chart.tsx';
import { dayName, full, short } from './format.ts';

const DAY = 86_400_000;
const GAP = 3;

export function Heatmap({ days, measure, weekStart, onPick }: { days: Day[]; measure: Measure; weekStart: number; onPick: (day: string) => void }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<{ day: Day; x: number; y: number } | null>(null);
  useEffect(() => { box.current!.scrollLeft = box.current!.scrollWidth; }, [days.length, width]);

  // Levels are quartiles of the active days, so one huge day does not flatten the rest.
  const active = days.map(d => d[measure]).filter(Boolean).sort((a, b) => a - b);
  const cuts = [0.25, 0.5, 0.75].map(q => active[Math.floor(q * active.length)] ?? 0);
  const level = (v: number) => (v ? 1 + cuts.filter(c => v >= c).length : 0);
  const first = days[0] ? (new Date(days[0].day).getUTCDay() - weekStart + 7) % 7 : 0;
  const columns = Math.ceil((days.length + first) / 7);
  const left = 34;
  const pitch = Math.min(23, Math.max(16, Math.floor((width - left) / columns)));
  const size = pitch - GAP;
  const best = days.reduce<Day | null>((a, d) => (d[measure] > (a?.[measure] ?? 0) ? d : a), null);
  let lastLabel = -4;

  return (
    <section className="card heat">
      <header>
        <h2>The last 365 days</h2>
        <p>{active.length ? <>{active.length} active {active.length === 1 ? 'day' : 'days'}. Busiest: {dayName(best!.day)}, <b>{short(best![measure])}</b>.</> : 'No usage recorded yet.'}</p>
      </header>
      <div className="scroll" ref={box} onPointerLeave={() => setTip(null)} onScroll={() => setTip(null)}>
        <svg width={left + columns * pitch} height={20 + 7 * pitch} role="group" aria-label="Daily activity. Select a day to open it.">
          {[1, 3, 5].map(r => <text key={r} x={0} y={20 + r * pitch + size / 2 + 4}>{new Intl.DateTimeFormat(undefined, { weekday: 'short', timeZone: 'UTC' }).format(Date.UTC(2023, 0, 1) + ((weekStart + r) % 7) * DAY)}</text>)}
          {days.map((d, i) => {
            const c = Math.floor((i + first) / 7);
            if (!d.day.endsWith('-01') || c - lastLabel < 3) return null;
            lastLabel = c;
            return <text key={d.day} x={left + c * pitch} y={11}>{new Intl.DateTimeFormat(undefined, { month: 'short', timeZone: 'UTC' }).format(Date.parse(d.day))}</text>;
          })}
          {days.map((d, i) => {
            const [x, y] = [left + Math.floor((i + first) / 7) * pitch, 20 + ((i + first) % 7) * pitch];
            const show = () => setTip({ day: d, x: x + size / 2 - box.current!.scrollLeft, y });
            return <rect key={d.day} x={x} y={y} width={size} height={size} rx={3} className={`l${level(d[measure])}`}
              role={d.total ? 'button' : undefined} tabIndex={d.total ? 0 : undefined} aria-label={d.total ? `${dayName(d.day)}: ${full(d[measure])} tokens` : undefined}
              onPointerEnter={show} onFocus={show} onBlur={() => setTip(null)}
              onClick={() => d.total && onPick(d.day)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(d.day); } }} />;
          })}
        </svg>
      </div>
      {tip && <div className="tip" style={{ left: Math.min(Math.max(tip.x, 90), (box.current?.clientWidth ?? 0) - 90), top: tip.y + 62 }}><span>{dayName(tip.day.day)}</span><strong>{full(tip.day[measure])}</strong></div>}
      <p className="scale">Less {[0, 1, 2, 3, 4].map(l => <i key={l} className={`l${l}`} />)} More</p>
    </section>
  );
}
