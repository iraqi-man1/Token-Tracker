import { useState, type ReactNode } from 'react';
import { post, TOOL_NAMES, type Measure, type Row, type Status, type Summary, type Sums } from './api.ts';
import { date, full, money, percent, project, short } from './format.ts';

const value = (r: Sums, m: Measure) => (m === 'total' ? r.total : r.input + r.output);

/** The total as a ledger sum: a single rule before a subtotal, a double rule under the final one. */
export function Ledger({ data, title }: { data: Summary; title: string }) {
  const t = data.totals;
  const noCache = t.input + t.output;
  const line = (name: string, n: number, note?: string) => (
    <tr><th scope="row">{name}{note && <small>{note}</small>}</th><td className="share">{t.total ? percent(n / t.total) : ''}</td><td>{full(n)}</td></tr>
  );
  return (
    <section className="ledger" aria-label="Total tokens">
      <h2>{title}</h2>
      <table>
        <tbody>
          {line('Input', t.input)}
          {line('Output', t.output, t.reasoning ? `includes ${short(t.reasoning)} reasoning` : undefined)}
          <tr className="sub"><th scope="row">Without cache</th><td /><td>{full(noCache)}</td></tr>
          {line('Cache write', t.cacheWrite)}
          {line('Cache read', t.cacheRead)}
          <tr className="sum"><th scope="row">With cache</th><td colSpan={2}>{full(t.total)}</td></tr>
        </tbody>
      </table>
      <Change data={data} />
    </section>
  );
}

function Change({ data }: { data: Summary }) {
  if (!data.previous) return <p className="change">All recorded usage, so there is no earlier period to compare.</p>;
  const part = (m: Measure) => {
    const [now, before] = [value(data.totals, m), value(data.previous!, m)];
    if (!before) return now ? 'new' : 'no change';
    const c = now / before - 1;
    return Math.abs(c) < 0.0005 ? 'no change' : `${c > 0 ? '▲' : '▼'} ${Math.abs(c * 100).toLocaleString('en-US', { maximumFractionDigits: Math.abs(c) < 1 ? 1 : 0 })}%`;
  };
  return <p className="change"><b>{part('total')}</b> with cache, <b>{part('noCache')}</b> without, compared with the previous period up to the same point.</p>;
}

export function Split({ title, rows, measure, name, dot, empty, onPick }: {
  title: string; rows: Row[]; measure: Measure; name: (r: any) => ReactNode; dot?: boolean; empty?: string; onPick?: (r: any) => void;
}) {
  const sorted = [...rows].sort((a, b) => value(b, measure) - value(a, measure));
  const sum = sorted.reduce((s, r) => s + value(r, measure), 0);
  const max = Math.max(1, ...sorted.map(r => value(r, measure)));
  return (
    <section className="card split">
      <h2>{title}</h2>
      {!rows.length && <p className="quiet">{empty ?? 'Nothing in this period.'}</p>}
      <ul>{sorted.map(r => {
        const v = value(r, measure);
        const content = <><span className="name" title={r.name}>{name(r)}</span><b title={full(v)}>{short(v)}</b><small>{sum ? percent(v / sum) : ''}</small><i style={{ width: `${(v / max) * 100}%` }} className={dot ? r.name : ''} /></>;
        return <li key={r.name}>{onPick ? <button onClick={() => onPick(r)} title={`Filter by ${r.name}`}>{content}</button> : <div>{content}</div>}</li>;
      })}</ul>
    </section>
  );
}

export function Sessions({ data, tz }: { data: Summary; tz: string }) {
  if (!data.sessions.length) return <section className="card"><p className="quiet">No sessions in this period. Choose another period or clear a filter.</p></section>;
  return (
    <section className="card">
      <h2>{data.sessions.length === 50 ? 'The 50 largest sessions' : `${data.sessions.length} ${data.sessions.length === 1 ? 'session' : 'sessions'}`}</h2>
      <div className="scroll"><table>
        <thead><tr><th>Last active</th><th>Tool</th><th>Project</th><th>Session</th><th className="n">Without cache</th><th className="n">With cache</th></tr></thead>
        <tbody>{data.sessions.map(s => (
          <tr key={s.name}><td>{date(s.last, tz, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</td><td><i className={`key ${s.tool}`} />{TOOL_NAMES[s.tool]}</td>
            <td title={s.project}>{project(s.project)}</td><td className="mono" title={s.name}>{s.name.slice(0, 8)}</td><td className="n">{full(s.input + s.output)}</td><td className="n">{full(s.total)}</td></tr>
        ))}</tbody>
      </table></div>
    </section>
  );
}

export function Cost({ data }: { data: Summary }) {
  const { cost, byModel } = data;
  return (
    <section className="card cost">
      <h2>What this would cost on the API</h2>
      <p className="badge">Estimate, not your subscription bill</p>
      <p className="big">{money(cost.total)}{cost.unpriced.length > 0 && <small> plus models without a price</small>}</p>
      <p className="quiet">Standard list prices as of {cost.asOf}, applied to the tokens in this view. Long-context, fast-mode, batch and web-search charges are not included. To change prices, edit <code>{cost.file}</code>.</p>
      {cost.error && <p className="warn">⚠ {cost.error}</p>}
      <div className="scroll"><table><thead><tr><th>Model</th><th className="n">Tokens</th><th className="n">Estimate</th></tr></thead>
        <tbody>{byModel.map(m => <tr key={m.name}><td className="mono">{m.name}</td><td className="n">{full(m.total)}</td><td className="n">{m.cost === null ? 'No price' : money(m.cost)}</td></tr>)}</tbody></table></div>
    </section>
  );
}

function NameField({ id, label, initial, save }: { id: string; label: string; initial: string; save: (name: string) => Promise<void> }) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  return (
    <form onSubmit={async e => { e.preventDefault(); setBusy(true); await save(name); setBusy(false); }}>
      <label htmlFor={id}>{label}</label>
      <input id={id} value={name} maxLength={60} placeholder="Account name" onChange={e => setName(e.target.value)} />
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
    <section className="card accounts">
      <h2>Accounts</h2>
      <p className="quiet">Claude Code and Gemini CLI do not record which account was used, so each account needs its own folder. Give two entries the same name to combine them.</p>
      {status.sources.filter(s => s.tool !== 'antigravity' && (s.total > 0 || s.account)).map(s => (
        <NameField key={s.tool + s.dir + s.account} id={s.tool + s.dir} label={`${TOOL_NAMES[s.tool]}: ${s.dir}`} initial={s.account ?? ''}
          save={async n => { await send({ tool: s.tool, dir: s.dir, account: n }, 'Name saved.'); }} />
      ))}
      {status.logAccounts.map(a => (
        <NameField key={a.label + a.name} id={a.label} label={`Codex account found in the logs: ${a.label}`} initial={a.name ?? ''}
          save={async n => { await send({ label: a.label, account: n }, 'Name saved.'); }} />
      ))}
      <h3>Add a folder</h3>
      <form onSubmit={async e => { e.preventDefault(); if (await send(form, 'Folder added and read.')) setForm({ ...form, dir: '', account: '' }); }}>
        <select aria-label="Tool" value={form.tool} onChange={e => setForm({ ...form, tool: e.target.value })}>{['claude', 'codex', 'gemini'].map(t => <option key={t} value={t}>{TOOL_NAMES[t]}</option>)}</select>
        <input aria-label="Folder" required value={form.dir} placeholder="~/.claude-work" onChange={e => setForm({ ...form, dir: e.target.value })} />
        <input aria-label="Account name" required maxLength={60} value={form.account} placeholder="Account name" onChange={e => setForm({ ...form, account: e.target.value })} />
        <button>Add folder</button>
      </form>
      {message && <p role="status">{message}</p>}
    </section>
  );
}

export function Preferences({ status, save }: { status: Status; save: (body: object) => void }) {
  return (
    <section className="card">
      <h2>Preferences</h2>
      <label className="row">Week starts on <select value={status.weekStart} onChange={e => save({ weekStart: Number(e.target.value) })}>
        {[1, 2, 3, 4, 5, 6, 0].map(d => <option key={d} value={d}>{new Intl.DateTimeFormat(undefined, { weekday: 'long', timeZone: 'UTC' }).format(Date.UTC(2023, 0, 1 + d))}</option>)}
      </select></label>
      {status.desktop && <label className="row check"><input type="checkbox" checked={status.background} onChange={e => save({ background: e.target.checked })} />
        <span>Keep syncing in the background<small>TokenTrack starts with your computer and stays in the tray when you close the window.</small></span></label>}
      <p className="quiet">Times are in {status.timeZone.replaceAll('_', ' ')}.</p>
    </section>
  );
}

export function DataInfo({ status }: { status: Status }) {
  return (
    <section className="card">
      <h2>Your data</h2>
      <p className="quiet">Stored only on this computer, in <code>{status.database}</code></p>
      <h3>Earliest data</h3>
      {status.earliest.length ? <ul>{status.earliest.map(e => <li key={e.tool}><i className={`key ${e.tool}`} />{TOOL_NAMES[e.tool]} <b>{date(e.ts, status.timeZone, { day: 'numeric', month: 'short', year: 'numeric' })}</b></li>)}</ul> : <p className="quiet">Nothing imported yet.</p>}
      <p className="quiet">Usage before these dates may be missing, because the tools delete old logs. Cloud sessions and app chats are never in local logs.</p>
      <h3>Unreadable files</h3>
      {status.problems.length ? (
        <details><summary>{full(status.problems.length)} {status.problems.length === 1 ? 'file' : 'files'} with problems</summary>
          <ul className="files">{status.problems.map(p => <li key={p.path}><code>{p.path}</code> {p.error ? `could not be read (${p.error})` : `${p.badLines} malformed ${p.badLines === 1 ? 'line' : 'lines'} skipped`}</li>)}</ul></details>
      ) : <p className="quiet">None. Every log was read in full.</p>}
      {status.lastSync?.warnings.map(w => <p key={w} className="warn">⚠ {w}</p>)}
    </section>
  );
}
