/* Opens web pages and PDFs for research. Only public addresses: a search result must never lead to something on this
   computer or in the user's own network, also not through a redirect or a name that points there. */
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';
import zlib from 'node:zlib';
import { Worker } from 'node:worker_threads';

/** For the tests: every page is asked for at this address instead. */
export const PAGES = { via: null };

const AGENT = 'Mozilla/5.0 (compatible; SapphireDesktop/2; personal research, opened for one user)';
const MOST = { html: 3e6, text: 3e6, pdf: 15e6 };

const inside = new net.BlockList();
for (const [ip, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) inside.addSubnet(ip, n);
/** Only ordinary internet addresses count as public. For IPv6 those all start with 2 or 3; the ones that wrap an IPv4 address don't count. */
export const isPublic = (ip) => (net.isIPv4(ip) ? !inside.check(ip) : net.isIPv6(ip) && /^[23][0-9a-f]{3}:/i.test(ip) && !/^(2001:0{0,4}:|2001:db8:|2002:)/i.test(ip));

/** Every address a name points to has to be public, and the connection uses exactly what was checked. */
function lookup(name, options, done) {
  dns.lookup(name, { ...options, all: true }, (error, list) => {
    if (error) return done(error);
    if (!list.length || list.some((x) => !isPublic(x.address))) return done(new Error('not a public address'));
    return options.all ? done(null, list) : done(null, list[0].address, list[0].family);
  });
}
export function mayOpen(address) {
  let u;
  try { u = new URL(address); } catch { return false; }
  const host = u.hostname.replace(/^\[|\]$/g, '');
  return /^https?:$/.test(u.protocol) && !u.port && !u.username && !u.password && (net.isIP(host) ? isPublic(host) : host.includes('.') && !/\.(local|localhost|internal|lan|home|arpa)\.?$/i.test(host));
}

const kindOf = (type, url) => (/pdf/i.test(type) || (/octet-stream/i.test(type) && /\.pdf$/i.test(new URL(url).pathname)) ? 'pdf' : /html|xml/i.test(type) || !type ? 'html' : /^text\/(plain|markdown)/i.test(type) ? 'text' : null);

function get(url, signal) {
  return new Promise((resolve, reject) => {
    if (!PAGES.via && !mayOpen(url)) { reject(new Error('not a public address')); return; }
    const to = PAGES.via ? `${PAGES.via}${encodeURIComponent(url)}` : url;
    const req = (to.startsWith('https:') ? https : http).get(to, {
      signal, ...(PAGES.via ? {} : { lookup }),
      headers: { 'User-Agent': AGENT, Accept: 'text/html,application/xhtml+xml,application/pdf,text/plain;q=0.8', 'Accept-Language': 'en,*;q=0.5', 'Accept-Encoding': 'gzip, deflate, br' },
    }, (res) => {
      const { statusCode: status, headers } = res;
      if (status >= 300 && status < 400 && headers.location) { res.resume(); resolve({ to: new URL(headers.location, url).href }); return; }
      const type = headers['content-type'] || '';
      const kind = status === 200 && kindOf(type, url);
      if (!kind) { res.destroy(); reject(new Error(`page ${status} ${type}`)); return; }
      const open = { gzip: zlib.createGunzip, 'x-gzip': zlib.createGunzip, deflate: zlib.createInflate, br: zlib.createBrotliDecompress }[String(headers['content-encoding'] || '').toLowerCase()]?.();
      const body = open ? res.pipe(open) : res;
      const parts = [];
      let size = 0;
      const stop = (e) => { res.destroy(); open?.destroy(); reject(e); };
      res.on('error', stop);
      body.on('error', stop);
      body.on('data', (c) => { parts.push(c); if ((size += c.length) > MOST[kind]) stop(new Error('too big')); });
      body.on('end', () => resolve({ kind, type, body: Buffer.concat(parts) }));
    });
    req.on('error', reject);
  });
}

function toText({ type, body }) {
  const name = /charset=["']?([\w-]+)/i.exec(type)?.[1] || /<meta[^>]{0,200}charset=["']?([\w-]+)/i.exec(body.subarray(0, 4000).toString('latin1'))?.[1] || 'utf-8';
  let as;
  try { as = new TextDecoder(name); } catch { as = new TextDecoder(); }
  return as.decode(body);
}

/* ---------- the thread that reads ---------- */

let thread = null;
let nextId = 1;
let turn = Promise.resolve();
let quiet = null;
function endThread() { thread?.terminate(); thread = null; }
/** One page at a time, so when one takes too long only that one is lost. */
function read(kind, body, ms) {
  const job = turn.then(() => new Promise((resolve, reject) => {
    clearTimeout(quiet);
    if (!thread) { thread = new Worker(new URL('./reader.js', import.meta.url), { resourceLimits: { maxOldGenerationSizeMb: 400 } }); }
    const id = nextId++;
    const by = thread;
    const end = (go) => { clearTimeout(timer); by.off('message', heard).off('error', broke).off('exit', left).unref(); quiet = setTimeout(endThread, 60e3); quiet.unref(); go(); };
    const heard = (m) => { if (m.id === id) end(() => (m.error ? reject(new Error(m.error)) : resolve(m.page))); };
    const broke = (e) => { thread = null; end(() => reject(e)); };
    const left = () => broke(new Error('the reader stopped'));
    const timer = setTimeout(() => { endThread(); end(() => reject(new Error('took too long to read'))); }, ms);
    by.on('message', heard).on('error', broke).on('exit', left);
    by.postMessage({ id, kind, body });
  }));
  turn = job.catch(() => {});
  return job;
}

async function readOne(address, signal) {
  let url = address;
  for (let hop = 0; hop < 6; hop++) {
    const got = await get(url, signal);
    if (got.to) { url = got.to; continue; }
    const page = await read(got.kind, got.kind === 'pdf' ? new Uint8Array(got.body) : toText(got), got.kind === 'pdf' ? 9e3 : 4e3);
    if (page.text.length < 200) throw new Error('no text on it'); // a page that is put together by scripts, or a wall
    return page;
  }
  throw new Error('too many redirects');
}

/** Opens pages side by side and gives back what could be read within `ms`, by address. */
export async function readPages(addresses, { ms, signal }) {
  const out = new Map();
  const late = AbortSignal.any([signal, AbortSignal.timeout(ms)].filter(Boolean));
  const over = new Promise((r) => { if (late.aborted) r(); else late.addEventListener('abort', r, { once: true }); });
  await Promise.race([over, Promise.all(addresses.map((a) => readOne(a, late).then((p) => { out.set(a, p); }, () => {})))]);
  return new Map(out);
}
