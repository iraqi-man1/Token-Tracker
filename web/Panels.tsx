import { Fragment, useState, type ReactNode } from 'react';
import { post, TOOL_NAMES, TOOLS, type Measure, type Query, type Row, type Status, type Summary, type Sums } from './api.ts';
import { account, date, full, money, percent, project, short } from './format.ts';

const value = (r: Sums, m: Measure) => (m === 'total' ? r.total : r.input + r.output);

const Warn = ({ children }: { children: ReactNode }) => (
  <p className="warn"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M9 2.2 16.3 15H1.7ZM9 7v4M9 12.6v.6" /></svg><span>{children}</span></p>
);
export { Warn };

const BEFORE: Record<string, string> = {
  '24h': 'the 24 hours before', today: 'yesterday by this time', week: 'last week by this time', month: 'last month by this time', year: 'last year by this date',
};

function change(data: Summary, view: string, measure: Measure): string {
  if (!data.previous) return 'Everything recorded so far.';
  const range = data.range.previous!;
  const days = Math.round((range.end - range.start) / 86_400_000);
  const before = BEFORE[view] ?? (days === 1 ? 'the day before' : `the ${days} days before`);
  const [now, then] = [value(data.totals, measure), value(data.previous, measure)];
  if (!then) return now ? `Nothing was recorded for ${before}.` : `Nothing recorded, and nothing for ${before}.`;
  const c = now / then - 1;
  if (Math.abs(c) < 0.0005) return `The same as ${before}.`;
  const times = c >= 1 ? `${(c + 1).toLocaleString('en-US', { maximumFractionDigits: 1 })} times as much as` : `${percent(Math.abs(c))} ${c > 0 ? 'more' : 'less'} than`;
  return `${times} ${before}.`;
}

/** The total, written out as the sum it is. Its two results choose what the rest of the page counts. */
export function Equation({ data, title, view, measure, onMeasure, onClear }: { data: Summary; title: string; view: string; measure: Measure; onMeasure: (m: Measure) => void; onClear?: () => void }) {
  const t = data.totals;
  const term = (name: string, n: number, note?: string) => <div className="term"><span>{name}</span><b>{full(n)}</b>{note && <small>{note}</small>}</div>;
  const result = (name: string, n: number, m: Measure) => (
    <button className={`term ${m}`} aria-pressed={measure === m} title={measure === m ? 'Counted on this page' : 'Count this on the whole page'} onClick={() => onMeasure(m)}><span>{name}</span><b>{full(n)}</b></button>
  );
  const op = (s: string) => <i className="op" aria-hidden="true">{s}</i>;
  return (
    <section className="sum">
      <header><h1>{title}</h1>{onClear && <button className="link" onClick={onClear}>Show everything</button>}<p>{change(data, view, measure)}</p></header>
      <div className="terms">
        {term('Input', t.input)}{op('+')}{term('Output', t.output, t.reasoning ? `${short(t.reasoning)} reasoning` : undefined)}{op('=')}
        {result('Without cache', t.input + t.output, 'noCache')}{op('+')}
        {term('Cache write', t.cacheWrite)}{op('+')}{term('Cache read', t.cacheRead)}{op('=')}
        {result('With cache', t.total, 'total')}
      </div>
    </section>
  );
}

/** Tools and models down the side, accounts across the top. The names are the filters. */
export function Compare({ data, measure, query, onPick, onName }: { data: Summary; measure: Measure; query: Query; onPick: (q: Query) => void; onName: () => void }) {
  const cells = data.matrix.map(m => ({ ...m, v: m[measure] }));
  const sum = (test: (c: typeof cells[number]) => boolean) => cells.reduce((s, c) => s + (test(c) ? c.v : 0), 0);
  const accounts = [...new Set(cells.map(c => c.account))].sort((a, b) => sum(c => c.account === b) - sum(c => c.account === a));
  const tools = TOOLS.filter(t => cells.some(c => c.tool === t));
  if (!cells.length) return null;

  const cell = (v: number) => (v ? <span title={full(v)}>{short(v)}</span> : <span className="hidden">0</span>);
  const row = (test: (c: typeof cells[number]) => boolean) => <>
    <td className="all">{cell(sum(test))}</td>
    {accounts.length > 1 && accounts.map(a => <td key={a} className={query.account === a ? 'on' : ''}>{cell(sum(c => c.account === a && test(c)))}</td>)}
  </>;
  const pick = (on: boolean, choice: Query, off: Query, label: ReactNode) => <button aria-pressed={on} onClick={() => onPick(on ? off : choice)}>{label}</button>;
  const none = { tool: '', model: '' };
  return (
    <section className="compare">
      <h2 className="hidden">Accounts and tools</h2>
      <div className="scroll"><table>
        <thead><tr><td /><th scope="col" className="all">All accounts</th>
          {accounts.length > 1 && accounts.map(a => <th key={a} scope="col">{pick(query.account === a, { account: a }, { account: '' }, account(a))}</th>)}</tr></thead>
        <tbody>
          <tr className="every"><th scope="row">All tools</th>{row(() => true)}</tr>
          {tools.map(t => (
            <Fragment key={t}>
              <tr className="tool"><th scope="row">{pick(query.tool === t && !query.model, { tool: t, model: '' }, none, <><i className={`key ${t}`} />{TOOL_NAMES[t]}</>)}</th>{row(c => c.tool === t)}</tr>
              {[...new Set(cells.filter(c => c.tool === t).map(c => c.model))].sort((a, b) => sum(c => c.tool === t && c.model === b) - sum(c => c.tool === t && c.model === a)).map(m => (
                <tr key={m} className="model"><th scope="row">{pick(query.tool === t && query.model === m, { tool: t, model: m }, none, m)}</th>{row(c => c.tool === t && c.model === m)}</tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table></div>
      {accounts.some(a => a === 'unassigned' || /^codex-[0-9a-f]{8}$/.test(a)) && <button className="link" onClick={onName}>Name your accounts</button>}
    </section>
  );
}

const FEW = 6;
const More = ({ all, count, onClick }: { all: boolean; count: number; onClick: () => void }) =>
  (count > FEW ? <button className="link" aria-expanded={all} onClick={onClick}>{all ? 'Show fewer' : `Show all ${count}`}</button> : null);

export function Projects({ rows, measure, picked, onPick }: { rows: Row[]; measure: Measure; picked?: string; onPick: (name: string) => void }) {
  const [all, setAll] = useState(false);
  if (!rows.length) return null;
  const sorted = [...rows].sort((a, b) => value(b, measure) - value(a, measure));
  return (
    <section className="projects">
      <h2>Projects</h2>
      <ol>{sorted.filter((r, i) => all || i < FEW || r.name === picked).map(r => (
        <li key={r.name}><button aria-pressed={picked === r.name} title={r.name} onClick={() => onPick(picked === r.name ? '' : r.name)}>
          <span>{project(r.name)}</span><b title={full(value(r, measure))}>{short(value(r, measure))}</b>
        </button></li>
      ))}</ol>
      <More all={all} count={rows.length} onClick={() => setAll(!all)} />
    </section>
  );
}

export function Sessions({ data, tz, measure }: { data: Summary; tz: string; measure: Measure }) {
  const [all, setAll] = useState(false);
  if (!data.sessions.length) return null;
  return (
    <section className={`sessions ${all ? 'open' : ''}`}>
      <h2>Largest sessions</h2>
      <div className="scroll"><table>
        <thead className={all ? '' : 'hidden'}><tr><th>Project</th><th>Last active</th>{all && <th>Session</th>}{all && <th className="n">Without cache</th>}<th className="n">{all || measure === 'total' ? 'With cache' : 'Without cache'}</th></tr></thead>
        <tbody>{data.sessions.slice(0, all ? undefined : FEW).map(s => (
          <tr key={s.name}><td title={`${TOOL_NAMES[s.tool]}: ${s.project}`}><i className={`key ${s.tool}`} />{project(s.project)}</td>
            <td className="when">{date(s.last, tz, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</td>
            {all && <td><code title={s.name}>{s.name.slice(0, 8)}</code></td>}{all && <td className="n">{full(s.input + s.output)}</td>}
            <td className="n">{all ? full(s.total) : short(value(s, measure))}</td></tr>
        ))}</tbody>
      </table></div>
      <More all={all} count={data.sessions.length} onClick={() => setAll(!all)} />
    </section>
  );
}

export function Cost({ data }: { data: Summary }) {
  const { cost, byModel } = data;
  if (!byModel.length) return null;
  return (
    <details className="cost">
      <summary><b>{money(cost.total)}</b> at API prices. An estimate, not your subscription bill.</summary>
      <div className="scroll"><table><tbody>{byModel.map(m => <tr key={m.name}><td>{m.name}</td><td className="n">{m.cost === null ? 'No price' : money(m.cost)}</td></tr>)}</tbody></table></div>
      {cost.error && <Warn>{cost.error}</Warn>}
      <p className="quiet">Standard list prices as of {cost.asOf}, without long-context, fast-mode, batch or web-search charges. To use your own prices, edit <code>{cost.file}</code>.</p>
    </details>
  );
}

function NameField({ id, label, detail, initial, save }: { id: string; label: string; detail: string; initial: string; save: (name: string) => Promise<void> }) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  return (
    <form className="name" onSubmit={async e => { e.preventDefault(); setBusy(true); await save(name); setBusy(false); }}>
      <label htmlFor={id}>{label}<small>{detail}</small></label>
      <input id={id} value={name} maxLength={60} placeholder="No name yet" onChange={e => setName(e.target.value)} />
      <button disabled={busy || name.trim() === initial}>Save name</button>
    </form>
  );
}

export function Accounts({ status, onStatus }: { status: Status; onStatus: (s: Status) => void }) {
  const [message, setMessage] = useState('');
  const [form, setForm] = useState({ tool: 'claude', dir: '', account: '' });
  const send = async (body: object, done: string) => {
    try { onStatus(await post<Status>('/api/accounts', body)); setMessage(done); return true; } catch (e) { setMessage((e as Error).message); return false; }
  };
  return (
    <section className="accounts">
      <h2>Accounts</h2>
      <div>
        <p className="quiet">Claude Code, Gemini CLI and Antigravity do not record which account was used, so each account needs its own folder. Accounts set up in T3 Code are found automatically. Give two entries the same name to count them as one account.</p>
        {status.sources.filter(s => s.total > 0 || s.account).map(s => (
          <NameField key={s.tool + s.dir + s.account} id={s.tool + s.dir} label={TOOL_NAMES[s.tool]!} detail={s.dir} initial={s.account ?? ''}
            save={async n => { await send({ tool: s.tool, dir: s.dir, account: n }, 'Name saved.'); }} />
        ))}
        {status.logAccounts.map(a => (
          <NameField key={a.label + a.name} id={a.label} label={`Codex account ${a.label.slice(6, 10)}`} detail={`Found in the logs, ${short(a.total)} tokens`} initial={a.name ?? ''}
            save={async n => { await send({ label: a.label, account: n }, 'Name saved.'); }} />
        ))}
        <h3>Add another account's folder</h3>
        <form className="add" onSubmit={async e => { e.preventDefault(); if (await send(form, 'Folder added and read.')) setForm({ ...form, dir: '', account: '' }); }}>
          <select aria-label="Tool" value={form.tool} onChange={e => setForm({ ...form, tool: e.target.value })}>{['claude', 'codex', 'gemini'].map(t => <option key={t} value={t}>{TOOL_NAMES[t]}</option>)}</select>
          <input aria-label="Folder" required value={form.dir} placeholder="~/.claude-work" onChange={e => setForm({ ...form, dir: e.target.value })} />
          <input aria-label="Account name" required maxLength={60} value={form.account} placeholder="Account name" onChange={e => setForm({ ...form, account: e.target.value })} />
          <button>Add folder</button>
        </form>
        <p role="status">{message}</p>
      </div>
    </section>
  );
}

export function Preferences({ status, save }: { status: Status; save: (body: object) => void }) {
  return (
    <section>
      <h2>Preferences</h2>
      <div>
        <label className="row">Week starts on <select value={status.weekStart} onChange={e => save({ weekStart: Number(e.target.value) })}>
          {[1, 2, 3, 4, 5, 6, 0].map(d => <option key={d} value={d}>{new Intl.DateTimeFormat(undefined, { weekday: 'long', timeZone: 'UTC' }).format(Date.UTC(2023, 0, 1 + d))}</option>)}
        </select></label>
        {status.desktop && <label className="row check"><input type="checkbox" checked={status.background} onChange={e => save({ background: e.target.checked })} />
          <span>Keep syncing in the background<small>TokenTrack starts with your computer and stays in the tray when you close the window.</small></span></label>}
        <p className="quiet">Times are in {status.timeZone.replaceAll('_', ' ')}.</p>
      </div>
    </section>
  );
}

export function DataInfo({ status }: { status: Status }) {
  return (
    <section>
      <h2>Your data</h2>
      <div>
        <p>Stored only on this computer, in <code>{status.database}</code></p>
        <h3>Earliest data</h3>
        {status.earliest.length ? <dl className="earliest">{status.earliest.map(e => <Fragment key={e.tool}><dt><i className={`key ${e.tool}`} />{TOOL_NAMES[e.tool]}</dt><dd>{date(e.ts, status.timeZone, { day: 'numeric', month: 'long', year: 'numeric' })}</dd></Fragment>)}</dl> : <p className="quiet">Nothing imported yet.</p>}
        <p className="quiet">Usage before these dates may be missing, because the tools delete old logs. Cloud sessions and app chats are never in local logs.</p>
        <h3>Folders being read</h3>
        <dl className="earliest">{status.sources.filter(s => s.last || s.tool !== 'antigravity').map(s => <Fragment key={s.tool + s.dir}><dt>{TOOL_NAMES[s.tool]}</dt><dd><code>{s.dir}</code><small>{s.last ? `Last used ${date(s.last, status.timeZone, { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' })}` : 'No usage found here'}</small></dd></Fragment>)}</dl>
        <h3>Unreadable files</h3>
        {status.problems.length ? (
          <details><summary>{full(status.problems.length)} {status.problems.length === 1 ? 'file' : 'files'} with problems</summary>
            <ul className="files">{status.problems.map(p => <li key={p.path}><code>{p.path}</code> {p.error ? `could not be read (${p.error})` : `${p.badLines} malformed ${p.badLines === 1 ? 'line' : 'lines'} skipped`}</li>)}</ul></details>
        ) : <p className="quiet">None. Every log was read in full.</p>}
        {status.lastSync?.warnings.map(w => <Warn key={w}>{w}</Warn>)}
      </div>
    </section>
  );
}
