import { useEffect, useRef, useState } from 'react';
import { TOOLS, TOOL_NAMES, type Measure, type Summary } from './api.ts';
import { date, full, short, ticks } from './format.ts';

const HEIGHT = 300;
const PAD = { top: 12, right: 4, bottom: 26, left: 48 };

export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const o = new ResizeObserver(e => setWidth(Math.floor(e[0]!.contentRect.width)));
    o.observe(ref.current!);
    return () => o.disconnect();
  }, []);
  return [ref, width] as const;
}

export function Chart({ data, measure, tz }: { data: Summary; measure: Measure; tz: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const { series, range } = data;
  const { unit } = range;
  const shown = TOOLS.filter(t => data.byTool.some(r => r.name === t));
  const sum = (i: number) => shown.reduce((s, t) => s + (series[i]?.tools[t]?.[measure] ?? 0), 0);
  const max = Math.max(0, ...series.map((_, i) => sum(i)));
  const scale = ticks(max);
  const top = scale.at(-1)!;
  const inner = { w: Math.max(0, width - PAD.left - PAD.right), h: HEIGHT - PAD.top - PAD.bottom };
  const band = inner.w / Math.max(1, series.length);
  const bar = Math.max(1.5, Math.min(24, band * 0.7));
  const y = (v: number) => PAD.top + inner.h - (v / top) * inner.h;

  const label = (t: number) => date(t, tz, unit === 'hour' ? { hour: 'numeric' } : unit === 'day' ? { day: 'numeric', month: 'short' } : { month: 'short', ...(series.length > 12 ? { year: '2-digit' } : {}) });
  const longLabel = (t: number) => date(t, tz, unit === 'hour' ? { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' } : unit === 'day' ? { weekday: 'long', day: 'numeric', month: 'long' } : { month: 'long', year: 'numeric' });
  const every = Math.max(1, Math.ceil((unit === 'hour' ? 52 : 60) / Math.max(1, band)));

  const point = (e: React.PointerEvent) => {
    const x = e.clientX - ref.current!.getBoundingClientRect().left - PAD.left;
    const i = Math.floor(x / band);
    setActive(i >= 0 && i < series.length ? i : null);
  };
  const key = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (e.key === 'Escape') setActive(null);
    if (!step) return;
    e.preventDefault();
    setActive(a => Math.min(series.length - 1, Math.max(0, (a ?? (step > 0 ? -1 : series.length)) + step)));
  };
  const x = active === null ? 0 : PAD.left + (active + 0.5) * band;

  return (
    <figure className="chart">
      <figcaption>
        <h2 className="hidden">Tokens by {unit}</h2>
        {shown.length > 1 && <ul className="legend">{shown.map(t => <li key={t}><i className={`key ${t}`} />{TOOL_NAMES[t]}</li>)}</ul>}
      </figcaption>
      <div className="plot" ref={ref} tabIndex={0} role="group" aria-label={`Tokens by ${unit}. Use the left and right arrow keys to read values.`}
        onPointerMove={point} onPointerDown={point} onPointerLeave={() => setActive(null)} onKeyDown={key} onBlur={() => setActive(null)}>
        <svg width={width} height={HEIGHT} aria-hidden="true">
          {scale.map(v => (
            <g key={v}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} className={v ? 'grid' : 'base'} />
              <text x={PAD.left - 8} y={y(v) + 4} textAnchor="end">{top < 10_000 ? full(v) : short(v)}</text>
            </g>
          ))}
          {active !== null && <rect className="band" x={PAD.left + active * band} y={PAD.top} width={band} height={inner.h} />}
          <g className="bars" key={`${range.start}-${unit}`}>
            {series.map((b, i) => {
              let from = 0;
              const parts = shown.filter(t => b.tools[t]?.[measure]);
              const left = PAD.left + i * band + (band - bar) / 2;
              return parts.map((t, n) => {
                const v = b.tools[t]![measure];
                const [y1, y0] = [y(from + v), y(from)];
                from += v;
                const last = n === parts.length - 1;
                const h = Math.max(last ? 1 : 0, y0 - y1 - (n ? 2 : 0));
                const r = last ? Math.min(3, bar / 2, h) : 0;
                return <path key={`${b.t}${t}`} className={t} d={`M${left},${y1 + h}V${y1 + r}q0,${-r} ${r},${-r}h${bar - 2 * r}q${r},0 ${r},${r}V${y1 + h}Z`} />;
              });
            })}
          </g>
          {series.map((b, i) => i % every === 0 && PAD.left + (i + 0.5) * band < width - 18 && (
            <text key={b.t} x={PAD.left + (i + 0.5) * band} y={HEIGHT - 6} textAnchor="middle">{label(b.t)}</text>
          ))}
        </svg>
        {data.totals.total === 0 && <p className="none">No usage in this period. Choose another period or clear a filter.</p>}
        {active !== null && series[active] && (
          <div className="tip" role="status" style={{ left: Math.min(Math.max(x, 105), Math.max(105, width - 105)) }}>
            <span>{longLabel(series[active].t)}</span>
            <strong>{full(sum(active))}</strong>
            {shown.length > 1 && shown.map(t => <div key={t}><i className={`line ${t}`} /><b>{full(series[active]!.tools[t]?.[measure] ?? 0)}</b> {TOOL_NAMES[t]}</div>)}
          </div>
        )}
      </div>
      <details>
        <summary>Show as table</summary>
        <div className="scroll"><table>
          <thead><tr><th>{unit[0]!.toUpperCase() + unit.slice(1)}</th>{shown.map(t => <th key={t} className="n">{TOOL_NAMES[t]}</th>)}<th className="n">Total</th></tr></thead>
          <tbody>{series.map((b, i) => sum(i) > 0 && <tr key={b.t}><td>{longLabel(b.t)}</td>{shown.map(t => <td key={t} className="n">{full(b.tools[t]?.[measure] ?? 0)}</td>)}<td className="n">{full(sum(i))}</td></tr>)}</tbody>
        </table></div>
      </details>
    </figure>
  );
}
