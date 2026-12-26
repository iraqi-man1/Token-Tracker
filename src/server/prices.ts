import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../config.ts';
import { errorName } from '../lib/files.ts';

/** US dollars per million tokens. */
export interface Price { input: number; output: number; cacheRead?: number; cacheWrite?: number; cacheWrite1h?: number }
export interface Prices { models: Record<string, Price>; asOf: string; file: string; error?: string }

const HELP = 'Your own prices, in US dollars per million tokens. They replace the built-in ones. Example: "models": { "model-name": { "input": 1, "output": 5, "cacheRead": 0.1, "cacheWrite": 1.25, "cacheWrite1h": 2 } }';

/** Built-in prices with the user's editable file on top. Read on every use, so edits show at once. */
export function loadPrices(dataDir: string): Prices {
  const base = JSON.parse(fs.readFileSync(path.join(ROOT, 'prices.default.json'), 'utf8'));
  const file = path.join(dataDir, 'prices.json');
  const result: Prices = { models: base.models, asOf: base.asOf, file };
  try {
    if (!fs.existsSync(file)) {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ help: HELP, models: {} }, null, 2) + '\n');
    }
    const own = JSON.parse(fs.readFileSync(file, 'utf8')).models ?? {};
    for (const [name, p] of Object.entries<any>(own)) {
      if (typeof p?.input !== 'number' || typeof p?.output !== 'number') throw new TypeError();
      result.models = { ...result.models, [name]: p };
    }
  } catch (e) { result.error = `prices.json could not be used (${errorName(e)}). Built-in prices are shown for the affected models.`; }
  return result;
}

export function priceOf(prices: Prices, model: string): Price | undefined {
  const plain = model.replace(/\[.*\]$/, '');
  return prices.models[model] ?? prices.models[plain] ?? prices.models[plain.replace(/-(\d{8}|\d{4}-\d{2}-\d{2})$/, '')];
}

export interface Usage { input: number; cacheRead: number; cacheWrite: number; cacheWrite1h: number; output: number }

/** A missing cache price falls back to the normal input price, i.e. no discount is assumed. */
export function cost(u: Usage, p: Price): number {
  const write = p.cacheWrite ?? p.input;
  return (u.input * p.input + u.output * p.output + u.cacheRead * (p.cacheRead ?? p.input)
    + (u.cacheWrite - u.cacheWrite1h) * write + u.cacheWrite1h * (p.cacheWrite1h ?? write)) / 1e6;
}
