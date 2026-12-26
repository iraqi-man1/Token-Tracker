import { useCallback, useEffect, useState } from 'react';
import { get, params, post, TOOL_NAMES, VIEWS, type Day, type Filter, type Measure, type Query, type Status, type Summary } from './api.ts';
import { Chart } from './Chart.tsx';
import { account, ago, dayName, dayOf, project } from './format.ts';
import { Accounts, Compare, Cost, DataInfo, Equation, Preferences, Projects, Sessions, Warn } from './Panels.tsx';
import { YearMap } from './YearMap.tsx';

const PAGES = [['overview', 'Overview'], ['sessions', 'Sessions'], ['cost', 'Cost'], ['settings', 'Settings']] as const;
type Page = typeof PAGES[number][0];

const initial = () => {
  const { page = 'overview', ...query } = Object.fromEntries(new URLSearchParams(location.hash.slice(1)));
  return { page: (PAGES.some(p => p[0] === page) ? page : 'overview') as Page, query: { view: 'month', ...query } as Query };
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
  const period = query.view === 'custom'
    ? query.from && query.to ? (query.from === query.to ? dayName(query.from) : `${dayName(query.from)} to ${dayName(query.to)}`) : 'Custom range'
    : VIEWS.find(v => v[0] === query.view)?.[1] ?? '';
  const select = (key: Filter, all: string, name: (v: string) => string) => (
    <select aria-label={`Filter by ${key}`} value={query[key] ?? ''} onChange={e => change({ [key]: e.target.value })}>
      <option value="">{all}</option>
      {query[key] && !status?.options[key].includes(query[key]!) && <option value={query[key]}>{name(query[key]!)}</option>}
      {status?.options[key].map(v => <option key={v} value={v}>{name(v)}</option>)}
    </select>
  );
  const tz = status?.timeZone ?? 'UTC';
  const chosen = data ? [dayOf(data.range.start, tz), dayOf(data.range.end - 1, tz)] as const : null;
  const filtered = query.account || query.tool || query.model || query.project;
  const subject = [query.account && account(query.account), query.tool && TOOL_NAMES[query.tool], query.model, query.project && project(query.project)].filter(Boolean).join(', ');

  return (
    <div className="app">
      <header className="bar">
        <span className="brand">TokenTrack</span>
        <nav aria-label="Pages">{PAGES.map(([p, name]) => <button key={p} aria-current={page === p ? 'page' : undefined} onClick={() => { setPage(p); scrollTo(0, 0); }}>{name}</button>)}</nav>
        <p role="status">{busy ? 'Reading your logs' : status?.lastSync ? <span title={new Date(status.lastSync.at).toLocaleString()}>Synced {ago(status.lastSync.at, Math.max(now, Date.parse(status.lastSync.at)))}</span> : ''}</p>
        <button className="sync" onClick={syncNow} disabled={busy}>Sync now</button>
      </header>

      {page !== 'settings' && <div className={`choose ${loading ? 'loading' : ''}`}>
        <div className="periods" role="group" aria-label="Period">{VIEWS.map(([v, name]) => (
          <button key={v} aria-pressed={query.view === v} onClick={() => change(v === 'custom' ? { view: v, from: query.from || chosen?.[0], to: query.to || chosen?.[1] } : { view: v, from: '', to: '' })}>{name}</button>
        ))}
        {query.view === 'custom' && <span className="dates">
          <input type="date" aria-label="From" value={query.from ?? ''} onChange={e => change({ from: e.target.value })} /> to <input type="date" aria-label="To" value={query.to ?? ''} onChange={e => change({ to: e.target.value })} />
        </span>}</div>
        <YearMap days={days} measure={measure} weekStart={status?.weekStart ?? 1} from={chosen?.[0] ?? '9'} to={chosen?.[1] ?? ''} onSelect={(from, to) => change({ view: 'custom', from, to })} />
        <div className="filters">
          {select('account', 'All accounts', account)}
          {select('tool', 'All tools', t => TOOL_NAMES[t] ?? t)}
          {select('model', 'All models', m => m)}
          {select('project', 'All projects', project)}
          {filtered && <button className="link" onClick={() => change({ account: '', tool: '', model: '', project: '' })}>Clear filters</button>}
          <div className="measure" role="group" aria-label="What charts and tables count">
            <button aria-pressed={measure === 'total'} onClick={() => setMeasure('total')}>Count cache</button>
            <button aria-pressed={measure === 'noCache'} onClick={() => setMeasure('noCache')}>Leave cache out</button>
          </div>
        </div>
      </div>}

      {(error || status?.lastSyncError) && <div className="alert" role="alert"><Warn>{error || status?.lastSyncError}</Warn></div>}
      {status?.lastSync && !status.earliest.length && <div className="alert"><Warn>No usage found yet. If your logs are in another folder, add it in Settings.</Warn></div>}

      {data && status ? <main className={`${page} ${loading ? 'loading' : ''}`}>
        {page === 'overview' && <>
          <Equation data={data} title={subject ? `${period}: ${subject}` : period} view={query.view ?? ''} measure={measure} />
          <Chart data={data} measure={measure} tz={tz} />
          <Compare data={data} measure={measure} query={query} onPick={change} />
          <Projects rows={data.projects} measure={measure} picked={query.project} onPick={p => change({ project: p })} />
          <Sessions data={data} tz={tz} limit={8} more={() => { setPage('sessions'); scrollTo(0, 0); }} />
          <p className="export">Export {period.toLowerCase()} as <a href={`/api/export?format=csv&${params(query)}`} download>CSV</a> or <a href={`/api/export?format=json&${params(query)}`} download>JSON</a></p>
        </>}
        {page === 'sessions' && <Sessions data={data} tz={tz} />}
        {page === 'cost' && <Cost data={data} />}
        {page === 'settings' && <>
          <h1 className="hidden">Settings</h1>
          <Accounts status={status} onStatus={setStatus} />
          <Preferences status={status} save={b => { post<Status>('/api/settings', b).then(setStatus, fail); }} />
          <DataInfo status={status} />
        </>}
      </main> : !error && <p className="first" role="status">Reading your logs. The first time can take a minute.</p>}
    </div>
  );
}
