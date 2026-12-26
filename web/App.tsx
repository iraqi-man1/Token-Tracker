import { useCallback, useEffect, useState } from 'react';
import { get, params, post, TOOL_NAMES, VIEWS, type Day, type Filter, type Measure, type Query, type Status, type Summary } from './api.ts';
import { Chart } from './Chart.tsx';
import { account, ago, dayName, project, short } from './format.ts';
import { Heatmap } from './Heatmap.tsx';
import { Accounts, Cost, DataInfo, Ledger, Preferences, Sessions, Split } from './Panels.tsx';

const PAGES = [['overview', 'Overview'], ['sessions', 'Sessions'], ['cost', 'Cost'], ['settings', 'Settings']] as const;
type Page = typeof PAGES[number][0];

const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };
const initial = () => {
  const { page = 'overview', ...query } = Object.fromEntries(new URLSearchParams(location.hash.slice(1)));
  return { page: (PAGES.some(p => p[0] === page) ? page : 'overview') as Page, query: { view: 'today', ...query } as Query };
};

export function App() {
  const [page, setPage] = useState<Page>(() => initial().page);
  const [query, setQuery] = useState<Query>(() => initial().query);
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
    const timer = setInterval(check, status?.syncing || !status?.lastSync ? 1500 : 30_000);
    return () => clearInterval(timer);
  }, [status?.syncing, !status?.lastSync]);

  const synced = status?.lastSync?.at;
  const minute = Math.floor(now / 60_000);
  useEffect(() => { history.replaceState(null, '', `#${new URLSearchParams({ page })}&${params(query)}`); }, [page, query]);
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
  const period = query.view === 'custom'
    ? query.from && query.to ? (query.from === query.to ? dayName(query.from) : `${dayName(query.from)} to ${dayName(query.to)}`) : 'Custom range'
    : VIEWS.find(v => v[0] === query.view)?.[1] ?? '';
  const select = (key: Filter, all: string, name: (v: string) => string) => (
    <select className={key} aria-label={`Filter by ${key}`} value={query[key] ?? ''} onChange={e => change({ [key]: e.target.value })}>
      <option value="">{all}</option>
      {query[key] && !status?.options[key].includes(query[key]!) && <option value={query[key]}>{name(query[key]!)}</option>}
      {status?.options[key].map(v => <option key={v} value={v}>{name(v)}</option>)}
    </select>
  );
  const accountTotal = (a?: string) => data?.accountTotals.filter(r => !a || r.name === a).reduce((s, r) => s + (measure === 'total' ? r.total : r.input + r.output), 0) ?? 0;

  return (
    <div className="app">
      <aside>
        <p className="brand"><img src="/icon.svg" alt="" width="28" height="28" />TokenTrack</p>
        <nav aria-label="Pages">{PAGES.map(([p, name]) => <button key={p} aria-current={page === p ? 'page' : undefined} onClick={() => { setPage(p); scrollTo(0, 0); }}>{name}</button>)}</nav>
        {accounts.length > 0 && <div className="who" role="group" aria-labelledby="who">
          <h2 id="who">Accounts</h2>
          {['', ...accounts].map(a => (
            <button key={a} aria-pressed={(query.account ?? '') === a} onClick={() => { change({ account: a }); if (page === 'settings') setPage('overview'); }}>
              <span title={a}>{a ? account(a) : 'All combined'}</span><b>{short(accountTotal(a))}</b>
            </button>
          ))}
        </div>}
        <div className="sync">
          <button className="primary" onClick={syncNow} disabled={busy}>Sync now</button>
          <p role="status">{busy ? 'Reading your logs…' : status?.lastSync ? <span title={new Date(status.lastSync.at).toLocaleString()}>Synced {ago(status.lastSync.at, Math.max(now, Date.parse(status.lastSync.at)))}</span> : ''}</p>
        </div>
      </aside>

      <div className="content">
        <h1>{PAGES.find(p => p[0] === page)![1]}{query.account && page !== 'settings' ? <small> {account(query.account)}</small> : ''}</h1>
        {page !== 'settings' && <>
          <div aria-label="Period" role="group" className="tabs">{VIEWS.map(([v, name]) => (
            <button key={v} aria-pressed={query.view === v} onClick={() => change(v === 'custom' ? { view: v, from: query.from || today(), to: query.to || today() } : { view: v, from: '', to: '' })}>{name}</button>
          ))}</div>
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
            {page === 'overview' && <div className="toggle" role="group" aria-label="Count in charts">
              <button aria-pressed={measure === 'total'} onClick={() => setMeasure('total')}>With cache</button>
              <button aria-pressed={measure === 'noCache'} onClick={() => setMeasure('noCache')}>Without cache</button>
            </div>}
          </div>
        </>}

        {(error || status?.lastSyncError) && <p className="alert" role="alert">⚠ {error || status?.lastSyncError}</p>}
        {status?.lastSync && !status.earliest.length && <p className="alert">No usage found yet. If your logs are in another folder, add it in Settings.</p>}

        {data && status && <main className={`${page} ${loading ? 'loading' : ''}`}>
          {page === 'overview' && <>
            <Ledger data={data} title={period} />
            <Chart data={data} measure={measure} tz={status.timeZone} />
            <Heatmap days={days} measure={measure} weekStart={status.weekStart} onPick={d => { change({ view: 'custom', from: d, to: d }); scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }} />
            <Split title="By tool" rows={data.byTool} measure={measure} dot name={r => TOOL_NAMES[r.name] ?? r.name} onPick={r => change({ tool: r.name })} />
            <Split title="By account" rows={data.byAccount} measure={measure} name={r => account(r.name)} onPick={r => change({ account: r.name })} />
            <Split title="By model" rows={data.byModel} measure={measure} name={r => r.name} onPick={r => change({ model: r.name })} />
            <Split title="Top projects" rows={data.projects} measure={measure} name={r => project(r.name)} onPick={r => change({ project: r.name })} />
            <p className="export">Export this view: <a href={`/api/export?format=csv&${params(query)}`} download>CSV</a> <a href={`/api/export?format=json&${params(query)}`} download>JSON</a></p>
          </>}
          {page === 'sessions' && <Sessions data={data} tz={status.timeZone} />}
          {page === 'cost' && <Cost data={data} />}
          {page === 'settings' && <>
            <Accounts status={status} onStatus={setStatus} />
            <Preferences status={status} save={b => { post<Status>('/api/settings', b).then(setStatus, fail); }} />
            <DataInfo status={status} />
          </>}
        </main>}
      </div>
    </div>
  );
}
