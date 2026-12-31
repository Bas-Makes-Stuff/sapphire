import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { DATA_DIR, ROOT, getSetup, saveSetup } from './config.js';

/* Automatic updates.
   Sapphire asks GitHub for its newest release and downloads the installer in the background. It only runs that
   installer if it is exactly the file GitHub published: same size, same SHA-256 checksum.
   Windows installs it when Sapphire closes, or at once when the user asks. A Mac app without a paid Apple
   certificate can't replace itself this way, so there Sapphire offers the download instead. */

const PACK = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
export const VERSION = PACK.version;
export const UPDATES = { feed: PACK.updates };
const DIR = path.join(DATA_DIR, 'updates');
const MOST = 600e6;
const TRIES = 2; // an update that keeps failing is not tried at every close
const UNSURE = "The new version couldn't be verified, so it wasn't used.";

let job; // how this app installs: { install(file, restart), auto(), platform, arch }
let now = { state: 'idle' };
let ready; // { file, sum, version }
let running;

export const newer = (a, b) => {
  const [x, y] = [a, b].map((v) => (/^(\d+)\.(\d+)\.(\d+)$/.exec(v) || []).slice(1).map(Number));
  if (!x.length || !y.length) return false;
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
};

/** The checksum of a big file, without holding up the windows meanwhile. */
const sumLater = async (file) => { try { const hash = crypto.createHash('sha256'); await pipeline(fs.createReadStream(file), hash); return hash.digest('hex'); } catch { return null; } };
const sumOf = (file) => { try { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); } catch { return null; } };
const intact = () => Boolean(ready) && sumOf(ready.file) === ready.sum;

/** The file for this computer in a release, or an error if it can't be trusted. */
function fileIn(release, { platform, arch }) {
  const name = platform === 'win32' ? 'Sapphire-Setup.exe' : platform === 'darwin' ? `Sapphire-Mac-${arch}.dmg` : null;
  const a = release.assets?.find((x) => x.name === name);
  if (!a) throw new Error('The new version has no file for this computer.');
  const sum = /^sha256:([0-9a-f]{64})$/.exec(a.digest || '')?.[1];
  const url = new URL(a.browser_download_url);
  if (!sum || !(a.size > 0 && a.size < MOST) || !['https://github.com', new URL(UPDATES.feed).origin].includes(url.origin)) throw new Error(UNSURE);
  return { url: url.href, sum, size: a.size };
}

async function download(a, version) {
  fs.mkdirSync(DIR, { recursive: true });
  const file = path.join(DIR, `Sapphire-Setup-${version}.exe`);
  for (const f of fs.readdirSync(DIR)) if (path.join(DIR, f) !== file) fs.rmSync(path.join(DIR, f), { force: true });
  if (await sumLater(file) === a.sum) return file; // already here from last time
  const part = `${file}.part`;
  try {
    now = { state: 'loading', version, percent: 0 };
    const res = await fetch(a.url, { headers: { 'User-Agent': 'Sapphire' }, signal: AbortSignal.timeout(30 * 6e4) });
    if (!res.ok) throw new Error('The download failed. Try again later.');
    const hash = crypto.createHash('sha256');
    let got = 0;
    await pipeline(Readable.fromWeb(res.body), new Transform({
      transform(c, _, done) {
        got += c.length;
        if (got > a.size) { done(new Error(UNSURE)); return; }
        hash.update(c);
        now = { state: 'loading', version, percent: Math.floor((got / a.size) * 100) };
        done(null, c);
      },
    }), fs.createWriteStream(part));
    if (got !== a.size || hash.digest('hex') !== a.sum) throw new Error(UNSURE);
    fs.renameSync(part, file);
    return file;
  } finally { fs.rmSync(part, { force: true }); }
}

async function look() {
  if (!ready) now = { state: 'checking' };
  try {
    const res = await fetch(UPDATES.feed, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Sapphire' }, signal: AbortSignal.timeout(2e4) });
    if (!res.ok && res.status !== 404) throw new Error("GitHub didn't answer. Try again later.");
    const release = res.ok ? await res.json() : {}; // 404: nothing released yet
    const version = String(release.tag_name || '').replace(/^v/, '');
    if (!newer(version, VERSION)) { ready = null; now = { state: 'idle', checked: Date.now() }; return; }
    if (ready?.version === version) return;
    const a = fileIn(release, job);
    if (job.platform !== 'win32') { now = { state: 'manual', version, url: a.url }; return; }
    ready = null; // the older download makes room for the newer one
    ready = { file: await download(a, version), sum: a.sum, version };
    now = { state: 'ready', version };
  } catch (e) {
    // An update that was already downloaded stays usable when a later check fails.
    now = ready ? { state: 'ready', version: ready.version } : { state: 'error', error: e.name === 'TimeoutError' || e instanceof TypeError ? "Couldn't reach GitHub. Try again later." : e.message };
  }
}

export const check = () => { if (!job) return Promise.resolve(); running ||= look().finally(() => { running = null; }); return running; };
export const status = () => (job ? { ...now, current: VERSION } : { state: 'off', current: VERSION });

/** Installs now and opens Sapphire again. */
export function installNow() {
  if (!job) return false;
  if (!intact()) { ready = null; now = { state: 'idle' }; return false; }
  job.install(ready.file, true);
  return true;
}

/** Called when Sapphire closes: installs quietly, so the next start is the new version. */
export function installOnClose() {
  if (!job || !ready || !job.auto()) return false;
  const tried = getSetup().updateTried;
  const n = tried?.version === ready.version ? tried.n : 0;
  if (n >= TRIES || !intact()) return false;
  saveSetup({ updateTried: { version: ready.version, n: n + 1 } });
  job.install(ready.file, false);
  return true;
}

/** Turned on by the installed app only. Looks shortly after the start and then every six hours. */
export function startUpdates(how, { timers = true } = {}) {
  job = { platform: process.platform, arch: process.arch, auto: () => true, ...how };
  now = { state: 'idle' };
  ready = null;
  if (!timers) return;
  const go = () => { if (job.auto()) check(); };
  setTimeout(go, 15e3).unref();
  setInterval(go, 6 * 36e5).unref();
}
