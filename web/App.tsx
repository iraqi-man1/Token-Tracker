import { useCallback, useEffect, useState } from 'react';
import { get, params, post, TOOL_NAMES, VIEWS, type Day, type Filter, type Measure, type Query, type Status, type Summary } from './api.ts';
import { Chart } from './Chart.tsx';
import { account, ago, dayName, project } from './format.ts';
import { Heatmap } from './Heatmap.tsx';
import { About, Accounts, Cost, Ledger, Sessions, Split } from './Panels.tsx';

const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };
const initial = (): Query => ({ view: 'today', ...Object.fromEntries(new URLSearchParams(location.hash.slice(1))) });

export function App() {
  const [query, setQuery] = useState<Query>(initial);
  const [measure, setMeasure] = useState<Measure>('total');
  const [status, setStatus] = useState<Status | null>(null);
  const [data, setData] = useState<Summary | null>(null);
  const [days, setDays] = useState<Day[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [now, setNow] = useState(Date.now);

  const change = (q: Query) => setQuery(old => ({ ...old, ...q }));
  const fail = (e: unknown) => { if ((e as Error).name !== 'AbortError') setError((e as Error).message); };

  useEffect(() => {
    const check = () => { setNow(Date.now()); get<Status>('/api/status').then(s => { setStatus(s); setError(e => (e.startsWith('TokenTrack is not running') ? '' : e)); }, fail); };
    check();
    const fast = setInterval(check, status?.syncing || !status?.lastSync ? 1500 : 30_000);
    return () => clearInterval(fast);
  }, [status?.syncing, !status?.lastSync]);

  const synced = status?.lastSync?.at;
  const minute = Math.floor(now / 60_000);
  useEffect(() => { history.replaceState(null, '', `#${params(query)}`); }, [query]);
  useEffect(() => {
    if (query.view === 'custom' && !(query.from && query.to)) return;
    const c = new AbortController();
    setLoading(true);
    Promise.all([get<Summary>(`/api/summary?${params(query)}`, c.signal), get<Day[]>(`/api/heatmap?${params({ ...query, view: 'today' })}`, c.signal)])
      .then(([s, h]) => { setData(s); setDays(h); setError(''); setLoading(false); }, e => { fail(e); if (!c.signal.aborted) setLoading(false); });
    return () => c.abort();
  }, [query, synced, minute, status?.weekStart, JSON.stringify(status?.options.account)]);

  const syncNow = useCallback(async () => {
    setSyncing(true);
    try { setStatus(await post<Status>('/api/sync')); setNow(Date.now()); } catch (e) { fail(e); }
    setSyncing(false);
  }, []);

  const busy = syncing || status?.syncing;
  const accounts = status?.options.account ?? [];
  const title = query.view === 'custom'
    ? query.from && query.to ? (query.from === query.to ? dayName(query.from) : `${dayName(query.from)} to ${dayName(query.to)}`) : 'Custom range'
    : VIEWS.find(v => v[0] === query.view)?.[1] ?? '';
  const select = (key: Filter, all: string, name: (v: string) => string) => (
    <select aria-label={`Filter by ${key}`} value={query[key] ?? ''} onChange={e => change({ [key]: e.target.value })}>
      <option value="">{all}</option>
      {query[key] && !status?.options[key].includes(query[key]!) && <option value={query[key]}>{name(query[key]!)}</option>}
      {status?.options[key].map(v => <option key={v} value={v}>{name(v)}</option>)}
    </select>
  );

  return (
    <div className="page">
      <header className="top">
        <span className="brand">TokenTrack</span>
        <p role="status">{busy ? 'Reading your logs…' : status?.lastSync ? <>Synced <span title={new Date(status.lastSync.at).toLocaleString()}>{ago(status.lastSync.at, Math.max(now, Date.parse(status.lastSync.at)))}</span></> : ''}</p>
        <button className="primary" onClick={syncNow} disabled={busy}>Sync now</button>
      </header>

      <nav aria-label="Period" className="tabs">{VIEWS.map(([v, name]) => (
        <button key={v} aria-pressed={query.view === v} onClick={() => change(v === 'custom' ? { view: v, from: query.from ?? today(), to: query.to ?? today() } : { view: v, from: '', to: '' })}>{name}</button>
      ))}</nav>
      {query.view === 'custom' && <div className="dates">
        <label>From <input type="date" value={query.from ?? ''} onChange={e => change({ from: e.target.value })} /></label>
        <label>To <input type="date" value={query.to ?? ''} onChange={e => change({ to: e.target.value })} /></label>
      </div>}

      <div className="filters">
        {select('account', 'All accounts', account)}
        {select('tool', 'All tools', t => TOOL_NAMES[t] ?? t)}
        {select('model', 'All models', m => m)}
        {select('project', 'All projects', project)}
        {(query.account || query.tool || query.model || query.project) && <button onClick={() => change({ account: '', tool: '', model: '', project: '' })}>Clear filters</button>}
        <span className="grow" />
        <div className="toggle" role="group" aria-label="Count in charts">
          <button aria-pressed={measure === 'total'} onClick={() => setMeasure('total')}>With cache</button>
          <button aria-pressed={measure === 'noCache'} onClick={() => setMeasure('noCache')}>Without cache</button>
        </div>
      </div>

      {(error || status?.lastSyncError) && <p className="alert" role="alert">⚠ {error || status?.lastSyncError}</p>}
      {status?.lastSync && !status.earliest.length && <p className="alert">No usage found yet. If your logs are in another folder, add it under Accounts below.</p>}

      {data && status && <main className={loading ? 'loading' : ''}>
        <div className="hero"><Ledger data={data} title={title} /><Chart data={data} measure={measure} tz={status.timeZone} /></div>
        <Heatmap days={days} measure={measure} weekStart={status.weekStart} onPick={d => { change({ view: 'custom', from: d, to: d }); scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }} />
        <div className="splits">
          <Split title="By account" rows={data.byAccount} measure={measure} name={r => account(r.name)} onPick={accounts.length > 1 ? r => change({ account: r.name }) : undefined} />
          <Split title="By tool" rows={data.byTool} measure={measure} dot name={r => TOOL_NAMES[r.name] ?? r.name} onPick={r => change({ tool: r.name })} />
          <Split title="By model" rows={data.byModel} measure={measure} name={r => r.name} onPick={r => change({ model: r.name })} />
          <Split title="Top projects" rows={data.projects} measure={measure} name={r => project(r.name)} onPick={r => change({ project: r.name })} />
        </div>
        <Sessions data={data} tz={status.timeZone} />
        <Cost data={data} />
        <Accounts status={status} onStatus={setStatus} />
        <p className="export">Export this view: <a href={`/api/export?format=csv&${params(query)}`}>CSV</a> <a href={`/api/export?format=json&${params(query)}`}>JSON</a></p>
        <About status={status} onWeekStart={d => post<Status>('/api/settings', { weekStart: d }).then(setStatus, fail)} />
      </main>}
    </div>
  );
}
