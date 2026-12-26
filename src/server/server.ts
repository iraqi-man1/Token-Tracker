import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { expand, loadConfig, ROOT, saveAccount, type Config } from '../config.ts';
import { errorName } from '../lib/files.ts';
import { resolveRange, VIEWS, type View } from '../lib/ranges.ts';
import { localTimeZone } from '../lib/time.ts';
import type { Tool } from '../types.ts';
import { getMeta, setMeta, type Db } from './db.ts';
import { loadPrices } from './prices.ts';
import { COLUMNS, csvCell, exportRows, FILTER_KEYS, heatmap, status, summary, type Filters } from './queries.ts';
import { Syncer } from './sync.ts';

export interface AppOptions { db: Db; dataDir: string; configFile?: string; now?: () => number; timeZone?: string; loadConfig?: () => Config;
  /** Set by the desktop app: called when "keep syncing in the background" changes. */
  onBackground?: (on: boolean) => void }

class BadRequest extends Error {}
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const DIST = path.join(ROOT, 'dist');
const LOCAL = /^(127\.0\.0\.1|localhost)(:\d+)?$/;

export function createApp(o: AppOptions) {
  const config = () => (o.loadConfig ?? (() => loadConfig(o.configFile)))();
  const syncer = new Syncer(o.db, config);
  const now = o.now ?? Date.now;
  const tz = o.timeZone ?? localTimeZone();
  const weekStart = () => Number(getMeta(o.db, 'week_start') ?? 1);

  const read = (q: URLSearchParams) => {
    const view = (q.get('view') ?? 'today') as View;
    if (!VIEWS.includes(view)) throw new BadRequest('Unknown view.');
    const filters: Filters = {};
    for (const k of FILTER_KEYS) filters[k] = q.get(k) || undefined;
    const earliest = (o.db.prepare('SELECT MIN(ts) t FROM events').get() as any).t ?? undefined;
    try {
      return { view, filters, range: resolveRange({ view, now: now(), tz, weekStart: weekStart(), from: q.get('from') ?? '', to: q.get('to') ?? '', earliest }) };
    } catch (e) { throw new BadRequest((e as Error).message); }
  };

  const body = async (req: http.IncomingMessage): Promise<any> => {
    if (!req.headers['content-type']?.startsWith('application/json')) throw new BadRequest('Expected JSON.');
    let text = '';
    for await (const c of req) { text += c; if (text.length > 10_000) throw new BadRequest('Request too large.'); }
    try { return JSON.parse(text || '{}'); } catch { throw new BadRequest('Expected JSON.'); }
  };

  const state = () => ({
    ...status(o.db), syncing: Boolean(syncer.running), lastSync: JSON.parse(getMeta(o.db, 'last_sync') ?? 'null'),
    lastSyncError, desktop: Boolean(o.onBackground), background: getMeta(o.db, 'background') === '1', weekStart: weekStart(), timeZone: tz, database: path.join(o.dataDir, 'tokentrack.db'),
  });
  let lastSyncError: string | null = null;
  const runSync = async () => {
    try { const r = await syncer.run(); lastSyncError = null; return r; } catch (e) {
      lastSyncError = e instanceof Error && e.message.startsWith('Cannot read tokentrack') ? e.message : `Sync failed (${errorName(e)}).`;
      return null;
    }
  };

  async function api(req: http.IncomingMessage, res: http.ServerResponse, url: URL) {
    const json = (v: unknown, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
    switch (`${req.method} ${url.pathname}`) {
      case 'GET /api/status': return json(state());
      case 'GET /api/summary': { const { range, filters } = read(url.searchParams); return json(summary(o.db, range, filters, tz, loadPrices(o.dataDir))); }
      case 'GET /api/heatmap': return json(heatmap(o.db, read(url.searchParams).filters, tz, now()));
      case 'GET /api/export': {
        const { view, range, filters } = read(url.searchParams);
        const csv = url.searchParams.get('format') !== 'json';
        res.writeHead(200, { 'content-type': csv ? 'text/csv; charset=utf-8' : 'application/json', 'content-disposition': `attachment; filename="tokentrack-${view}.${csv ? 'csv' : 'json'}"` });
        let first = true;
        res.write(csv ? COLUMNS.join(',') + '\r\n' : '[');
        for (const row of exportRows(o.db, range, filters)) {
          res.write(csv ? COLUMNS.map(c => csvCell(row[c])).join(',') + '\r\n' : (first ? '\n' : ',\n') + JSON.stringify(row));
          first = false;
        }
        return res.end(csv ? '' : '\n]\n');
      }
      case 'POST /api/sync': await body(req); await runSync(); return json(state());
      case 'POST /api/settings': {
        const { weekStart: w, background } = await body(req);
        if (typeof background === 'boolean' && o.onBackground) { setMeta(o.db, 'background', background ? '1' : '0'); o.onBackground(background); }
        else {
          if (!Number.isInteger(w) || w < 0 || w > 6) throw new BadRequest('Choose a day from 0 (Sunday) to 6 (Saturday).');
          setMeta(o.db, 'week_start', String(w));
        }
        return json(state());
      }
      case 'POST /api/accounts': {
        const b = await body(req);
        if (typeof b.account !== 'string' || b.account.length > 60) throw new BadRequest('Account names can have up to 60 characters.');
        if (typeof b.label === 'string' && /^codex-[0-9a-f]{8}$/.test(b.label)) saveAccount({ label: b.label, account: b.account }, o.configFile);
        else {
          if (!['claude', 'codex', 'gemini', 'antigravity'].includes(b.tool) || typeof b.dir !== 'string' || !b.dir.trim()) throw new BadRequest('Choose a tool and a folder.');
          let isDir = false;
          try { isDir = fs.statSync(expand(b.dir.trim(), os.homedir())).isDirectory(); } catch { /* handled below */ }
          const configured = config().sources.some(s => s.tool === b.tool && s.dir === b.dir);
          if (!isDir && !configured) throw new BadRequest('That folder does not exist on this computer.');
          saveAccount({ tool: b.tool as Tool, dir: b.dir, account: b.account }, o.configFile);
        }
        if (syncer.running) await syncer.running.catch(() => {});
        await runSync();
        return json(state());
      }
    }
    return json({ error: 'Not found.' }, 404);
  }

  function file(res: http.ServerResponse, pathname: string) {
    const wanted = path.join(DIST, pathname === '/' ? 'index.html' : pathname);
    if (!wanted.startsWith(DIST + path.sep)) { res.writeHead(404); return res.end(); }
    try {
      const data = fs.readFileSync(wanted);
      res.writeHead(200, { 'content-type': TYPES[path.extname(wanted)] ?? 'application/octet-stream', 'cache-control': pathname.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-cache' });
      res.end(data);
    } catch { res.writeHead(404); res.end('Not found'); }
  }

  const server = http.createServer(async (req, res) => {
    // Only this computer's own pages may talk to the server, even if another site guesses the port.
    const origin = req.headers.origin;
    if (!LOCAL.test(req.headers.host ?? '') || (origin && origin !== `http://${req.headers.host}`)) { res.writeHead(403); return res.end('Forbidden'); }
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('content-security-policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'");
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname.startsWith('/api/')) await api(req, res, url);
      else file(res, decodeURIComponent(url.pathname));
    } catch (e) {
      const bad = e instanceof BadRequest;
      const message = bad || (e instanceof Error && e.message.startsWith('Cannot read tokentrack')) ? (e as Error).message : `Something failed (${errorName(e)}).`;
      if (!res.headersSent) res.writeHead(bad ? 400 : 500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: message }));
    }
  });
  return { server, runSync };
}
