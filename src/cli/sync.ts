import path from 'node:path';
import { DATA_DIR, loadConfig } from '../config.ts';
import { adoptConfig, openDb } from '../server/db.ts';
import { sync } from '../server/sync.ts';

const db = openDb(path.join(DATA_DIR, 'tokentrack.db'));
adoptConfig(db);
const r = await sync(db, loadConfig());
console.log(`Synced: ${r.added.toLocaleString('en-US')} new events, ${r.updated.toLocaleString('en-US')} completed, ${r.filesRead} files read.`);
for (const w of r.warnings) console.log(`! ${w}`);
