// Starts Sapphire with the stand-in services, for one test file.
import { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.SAPPHIRE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'sapphire-test-'));
process.env.OLLAMA_URL = 'http://127.0.0.1:9';
const { startMock } = await import('./mock.js');
const { start } = await import('../server/index.js');
export const { db } = await import('../server/db.js');

export let app;
export const setup = {}; // what the desktop app would bring along, filled in before the first test
let mock;
before(async () => { mock = await startMock(); app = await start(0, setup); });
after(() => { for (const s of [mock, app.server]) { s.closeAllConnections(); s.close(); } });

export async function client() {
  const cookie = (await fetch(app.open, { redirect: 'manual' })).headers.get('set-cookie').split(';')[0];
  return async (method, url, body) => {
    const res = await fetch(app.url + url, { method, headers: { Origin: app.url, ...(body ? { 'Content-Type': 'application/json' } : {}), cookie }, body: body && JSON.stringify(body) });
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, json, text, headers: res.headers };
  };
}
/** A fresh install with the AIs that need no account. */
export async function fresh(prefs = { open: 'all' }) {
  db.exec('DELETE FROM users');
  const c = await client();
  assert.equal((await c('POST', '/api/user', { name: 'Test', prefs })).status, 200);
  return c;
}
export const events = (t) => t.split('\n\n').filter(Boolean).map((x) => JSON.parse(x.slice(6)));
export const ask = async (c, body) => events((await c('POST', '/api/ask', { mode: 'chat', model: 'auto', web: false, ...body })).text);
export const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
