import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { IMAGE_DIR } from './config.js';
import { all, get, run, countUse } from './db.js';
import { PROVIDERS, keyFor, openrouterImages } from './providers.js';
import { HttpError } from './errors.js';
import { toEnglish } from './english.js';

/* Read from each service's own lists and prices in December 2026. No service gives Google's Nano Banana
   away through an API: Google wants billing on the key, and it is only free in Google's own app.
   `edits` is how many pictures a model can start from. */
const QUEST = 'Uses your free Quest balance';
export const IMAGE_MODELS = [
  { id: 'auto', name: 'Best free', provider: null, free: true, note: 'The best free one you have' },
  { id: 'free', name: 'Quick and free', provider: null, free: true, note: 'No account, up to 768 px, one every 45 seconds' },
  { id: 'horde:Z-Image-Turbo', name: 'Z-Image Turbo', provider: null, free: true, volunteers: true, steps: 8, cfg: 1 },
  { id: 'horde:Flux.1-Schnell fp8 (Compact)', name: 'FLUX.1 Schnell', provider: null, free: true, volunteers: true, steps: 4, cfg: 1 },
  { id: 'horde:AlbedoBase XL (SDXL)', name: 'AlbedoBase XL', provider: null, free: true, volunteers: true, steps: 20, cfg: 6 },
  { id: 'horde:Juggernaut XL', name: 'Juggernaut XL', provider: null, free: true, volunteers: true, steps: 20, cfg: 6 },
  { id: 'cloudflare:@cf/black-forest-labs/flux-2-klein-4b', name: 'FLUX.2 Klein', provider: 'cloudflare', free: true, note: 'About 95 a day, also changes photos', form: true, edits: 4 },
  { id: 'cloudflare:@cf/black-forest-labs/flux-2-klein-9b', name: 'FLUX.2 Klein 9B', provider: 'cloudflare', free: true, note: 'Better, about 7 a day, also changes photos', form: true, edits: 4 },
  { id: 'cloudflare:@cf/black-forest-labs/flux-1-schnell', name: 'FLUX.1 Schnell (Cloudflare)', provider: 'cloudflare', free: true, note: 'Square only, about 170 a day' },
  { id: 'pollinations:tongyi-mai/z-image-turbo', name: 'Z-Image Turbo (Pollinations)', provider: 'pollinations', free: true, note: QUEST },
  { id: 'pollinations:microsoft/mai-image-2.7-flash', name: 'MAI Image 2.7 Flash', provider: 'pollinations', free: true, note: QUEST },
  { id: 'pollinations:microsoft/mai-image-2.7', name: 'MAI Image 2.7', provider: 'pollinations', free: true, note: QUEST },
  { id: 'pollinations:black-forest-labs/flux.1.1-pro', name: 'FLUX 1.1 Pro', provider: 'pollinations', free: true, note: QUEST },
  { id: 'pollinations:openmoss/moss-image', name: 'MOSS Image', provider: 'pollinations', free: true, note: QUEST },
  { id: 'pollinations:black-forest-labs/flux.1-schnell', name: 'FLUX.1 Schnell (Pollinations)', provider: 'pollinations', free: true, note: QUEST },
  { id: 'google:gemini-nano-banana-3', name: 'Nano Banana 3', provider: 'google', note: 'About $0.034 each', edits: 14 },
  { id: 'google:gemini-nano-banana-2.1', name: 'Nano Banana 2.1', provider: 'google', note: 'About $0.034 each', edits: 14 },
  { id: 'zai:glm-image', name: 'GLM-Image', provider: 'zai', note: '$0.015 per image' },
  { id: 'openai:gpt-image-2.6-flare', name: 'GPT Image 2.6 Flare', provider: 'openai', note: 'Uses your OpenAI credit' },
  { id: 'openai:gpt-image-2.6-sunburst', name: 'GPT Image 2.6 Sunburst', provider: 'openai', note: 'Uses your OpenAI credit' },
];

const SHAPES = {
  square: { ratio: '1:1', free: [768, 768], big: [1024, 1024], zai: '1280x1280', openai: '1024x1024' },
  wide: { ratio: '3:2', free: [768, 512], big: [1216, 832], zai: '1568x1056', openai: '1536x1024' },
  tall: { ratio: '2:3', free: [512, 768], big: [832, 1216], zai: '1056x1568', openai: '1024x1536' },
};
/** Addresses and waiting times, so tests can use their own. */
export const FREE = { quick: 'https://image.pollinations.ai', horde: 'https://aihorde.net/api/v2', gap: 45e3, look: 4e3, most: 9.5 * 60e3 };
let freeReadyAt = 0;

function freeTurn() {
  const wait = Math.ceil((freeReadyAt - Date.now()) / 1000);
  if (wait > 0) throw Object.assign(new HttpError(429, `The free image service allows one picture every 45 seconds. Ready in ${wait} seconds.`), { wait });
}

async function fetchBytes(url, options = {}) {
  let res;
  try { res = await fetch(url, { ...options, signal: AbortSignal.any([AbortSignal.timeout(150e3), ...(options.signal ? [options.signal] : [])]) }); } catch (e) {
    if (options.signal?.aborted) throw e;
    throw new HttpError(504, 'The image service took too long. Try again.');
  }
  if (!res.ok) {
    const msg = await res.text().then((t) => { try { const j = JSON.parse(t); return j.error?.message || j.errors?.[0]?.message || j.message || ''; } catch { return ''; } });
    // The keyless service reports its 45 second limit as 402 with Retry-After.
    const wait = Number(res.headers.get('retry-after')) || 0;
    if (options.keyless && (res.status === 402 || res.status === 429)) throw Object.assign(new HttpError(429, `The free image service allows one picture every 45 seconds. Ready in ${wait || 45} seconds.`), { wait: wait || 45 });
    if (options.google && (res.status === 402 || (res.status === 429 && /limit: 0|free.?tier|billing/i.test(msg)) || (res.status === 403 && /billing/i.test(msg)))) throw Object.assign(new HttpError(402, 'Google only makes Nano Banana pictures with a key that has billing turned on, and this key has none.'), { need: 'google-billing' });
    if (res.status === 429) throw new HttpError(429, 'The image limit was reached. Wait a bit and try again.');
    if (res.status === 401 || res.status === 403) throw new HttpError(400, "The image service didn't accept the key.");
    if (res.status === 402) throw new HttpError(402, 'That account has no image credit left.');
    throw new HttpError(502, String(msg || `The image service answered with error ${res.status}.`).slice(0, 240));
  }
  return res;
}
const bytesOf = async (res) => Buffer.from(await res.arrayBuffer());
const jsonPost = (body, headers = {}) => ({ method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

function sniff(b) {
  if (b[0] === 0xff && b[1] === 0xd8) return ['image/jpeg', 'jpg'];
  if (b.subarray(0, 4).toString('latin1') === '\x89PNG') return ['image/png', 'png'];
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return ['image/webp', 'webp'];
  throw new HttpError(502, "The image service didn't return a picture.");
}

/** AI Horde: volunteers make the picture. Asks how it is going until it is done, and takes the request back when stopped. */
async function horde(x, name, prompt, [width, height], signal, progress) {
  const headers = { apikey: '0000000000', 'Client-Agent': 'Sapphire:1:unknown' };
  const { id } = await (await fetchBytes(`${FREE.horde}/generate/async`, { signal, ...jsonPost({
    prompt, params: { width, height, steps: x.steps, cfg_scale: x.cfg, sampler_name: 'k_euler', n: 1 }, models: [name], nsfw: false, censor_nsfw: true, r2: true, allow_downgrade: true,
  }, headers) })).json();
  const at = Date.now();
  let done = false;
  try {
    for (;;) {
      await new Promise((resolve, reject) => { const t = setTimeout(resolve, FREE.look); signal?.addEventListener('abort', () => { clearTimeout(t); reject(signal.reason); }, { once: true }); });
      const c = await (await fetchBytes(`${FREE.horde}/generate/check/${encodeURIComponent(id)}`, { signal, headers })).json();
      if (c.done) break;
      if (c.faulted || c.is_possible === false) throw new HttpError(503, `No volunteer can make a picture with ${x.name} right now. Pick another one.`);
      if (Date.now() - at > FREE.most) throw new HttpError(504, `The queue for ${x.name} is too long right now. Pick another one or try later.`);
      const left = Math.ceil((c.wait_time || 0) / 60);
      progress?.(c.processing ? 'Painting' : left > 1 ? `In line, about ${left} minutes` : 'In line, almost there');
    }
    const s = await (await fetchBytes(`${FREE.horde}/generate/status/${encodeURIComponent(id)}`, { signal, headers })).json();
    done = true;
    const g = s.generations?.[0];
    if (!g || g.censored) throw new HttpError(502, 'The volunteers\' filter blocked this picture. Describe it differently.');
    return /^https?:\/\//.test(g.img) ? bytesOf(await fetchBytes(g.img, { signal })) : Buffer.from(g.img, 'base64');
  } finally {
    if (!done) fetch(`${FREE.horde}/generate/status/${encodeURIComponent(id)}`, { method: 'DELETE', headers, signal: AbortSignal.timeout(8e3) }).catch(() => {});
  }
}

/** Finds the picture in Google's answer, which is a list of steps with parts inside. */
function pictureIn(j) {
  if (!j || typeof j !== 'object') return null;
  if (j.type === 'image' && typeof j.data === 'string') return j.data;
  for (const v of Object.values(j)) { const hit = pictureIn(v); if (hit) return hit; }
  return null;
}

/** Can this user make pictures with this model now? */
export const pictureReady = (userId, x) => !x.provider || Boolean(keyFor(userId, x.provider));
/** Free ones worth using without being asked, best first. The last one always works. */
const BEST_FREE = ['cloudflare:@cf/black-forest-labs/flux-2-klein-4b', 'pollinations:tongyi-mai/z-image-turbo', 'free'];
/** The picture AIs to try, in order. `edit` leaves only the ones that can start from a picture. */
export async function waysFor(userId, chosen, { edit = false, paid = true } = {}) {
  const first = chosen && chosen !== 'auto' ? await findPicture(chosen) : null;
  const list = [...(first && (first.free || paid) ? [first] : []), ...BEST_FREE.map((id) => IMAGE_MODELS.find((x) => x.id === id))];
  return [...new Set(list)].filter((x) => pictureReady(userId, x) && (!edit || x.edits));
}
const NO_EDITOR = () => Object.assign(new HttpError(409, 'Changing a picture takes Nano Banana 3, or the free FLUX.2 through a Cloudflare account.'), { need: 'cloudflare' });
/** Makes pictures smaller. The desktop app has this, tests and other places send them as they are. */
export const TOOLS = { shrink: null };
const smaller = (b, most) => { try { return TOOLS.shrink?.(b, most) || b; } catch { return b; } };
const fromDataUrl = (u) => Buffer.from(String(u).slice(String(u).indexOf(',') + 1), 'base64');
export const findPicture = async (id) => IMAGE_MODELS.find((q) => q.id === id) || (String(id).startsWith('openrouter:') ? (await openrouterImages()).find((q) => q.id === id) : undefined);

/** `prompt` is what the user sees back. The picture AI gets `english`, which is made here when it isn't given. */
/** `refs` are pictures to start from, as bytes. */
export async function makeImage(userId, { prompt, model = 'auto', shape = 'square' }, signal, { english, progress, temporary = false, refs = [] } = {}) {
  const own = String(prompt || '').trim();
  prompt = own;
  if (!prompt) throw new HttpError(400, 'Describe the picture first.');
  if (prompt.length > 1500) throw new HttpError(400, 'Keep the description under 1,500 characters.');
  const edit = refs.length > 0;
  if (model === 'auto') model = (await waysFor(userId, 'auto', { edit }))[0]?.id;
  if (!model) throw NO_EDITOR();
  const x = await findPicture(model);
  const s = Object.hasOwn(SHAPES, shape) && SHAPES[shape];
  if (!x || !s) throw new HttpError(400, 'Pick an image model and shape.');
  const key = x.provider && keyFor(userId, x.provider);
  if (x.provider && !key) throw new HttpError(400, `Connect ${PROVIDERS[x.provider].name} in Settings to use ${x.name}.`);
  if (edit && !x.edits) throw NO_EDITOR();
  if (model === 'free') freeTurn(); // before a translation is spent on it
  prompt = english || await toEnglish(userId, own, signal, progress);
  const name = model.slice(model.indexOf(':') + 1);
  let bytes;
  if (model === 'free') {
    freeTurn();
    freeReadyAt = Date.now() + FREE.gap;
    const q = new URLSearchParams({ width: s.free[0], height: s.free[1], seed: crypto.randomInt(1, 2 ** 31 - 1), safe: 'true' });
    try { bytes = await bytesOf(await fetchBytes(`${FREE.quick}/prompt/${encodeURIComponent(prompt)}?${q}`, { signal, keyless: true })); } catch (e) {
      if (e.wait) freeReadyAt = Date.now() + e.wait * 1000; else if (e.status && e.status !== 429) freeReadyAt = 0;
      throw e;
    }
  } else if (model.startsWith('horde:')) bytes = await horde(x, name, prompt, s.big, signal, progress);
  else if (x.provider === 'pollinations') {
    const q = new URLSearchParams({ width: s.big[0], height: s.big[1], seed: crypto.randomInt(1, 2 ** 31 - 1), model: name });
    bytes = await bytesOf(await fetchBytes(`${PROVIDERS.pollinations.base}/image/${encodeURIComponent(prompt)}?${q}`, { signal, headers: { Authorization: `Bearer ${key}` } }));
  } else if (x.provider === 'cloudflare') {
    const [account, token] = key.split(/:(.*)/s);
    const auth = { Authorization: `Bearer ${token}` };
    let options = jsonPost({ prompt, steps: 4 }, auth);
    if (x.form) {
      const body = new FormData();
      for (const [k, v] of Object.entries({ prompt, width: s.big[0], height: s.big[1] })) body.set(k, String(v));
      // It takes pictures up to 512 by 512.
      refs.slice(0, x.edits).map((b) => smaller(b, 510)).forEach((b, i) => body.set(`input_image_${i}`, new Blob([b], { type: sniff(b)[0] }), `input.${sniff(b)[1]}`));
      options = { method: 'POST', headers: auth, body };
    }
    const j = await (await fetchBytes(`${PROVIDERS.cloudflare.base}/accounts/${account}/ai/run/${name}`, { signal, ...options })).json();
    const data = j.result?.image || j.image;
    if (!data) throw new HttpError(502, 'No picture came back. The request may have been declined.');
    bytes = Buffer.from(data, 'base64');
  } else if (x.provider === 'google') {
    const j = await (await fetchBytes(PROVIDERS.google.base.replace(/\/openai$/, '/interactions'), { signal, google: true, ...jsonPost({
      model: name, input: [{ type: 'text', text: prompt }, ...refs.slice(0, x.edits).map((b) => ({ type: 'image', mime_type: sniff(b)[0], data: smaller(b, 2048).toString('base64') }))],
      // A changed picture keeps the shape it had.
      response_format: { type: 'image', mime_type: 'image/jpeg', ...(edit ? {} : { aspect_ratio: s.ratio }) },
    }, { 'x-goog-api-key': key, 'Api-Revision': '2026-05-20' }) })).json();
    const data = pictureIn(j);
    if (!data) throw new HttpError(502, 'No picture came back. The request may have been declined.');
    bytes = Buffer.from(data, 'base64');
  } else {
    const body = { model: name, prompt, ...(x.provider === 'openrouter' ? (!edit && x.ratios.includes(s.ratio) ? { aspect_ratio: s.ratio } : {}) : { size: s[x.provider] }), ...(edit ? { input_references: refs.slice(0, x.edits).map((b) => ({ type: 'image_url', image_url: { url: `data:${sniff(b)[0]};base64,${b.toString('base64')}` } })) } : {}) };
    const j = await (await fetchBytes(`${PROVIDERS[x.provider].base}/images${x.provider === 'openrouter' ? '' : '/generations'}`, { signal, ...jsonPost(body, { Authorization: `Bearer ${key}` }) })).json();
    const d = j.data?.[0];
    if (d?.b64_json) bytes = Buffer.from(d.b64_json, 'base64');
    else if (/^https:\/\//.test(d?.url || '')) bytes = await bytesOf(await fetchBytes(d.url, { signal }));
    else throw new HttpError(502, 'No picture came back. The request may have been declined.');
  }
  countUse(userId, x.provider || (model === 'free' ? 'pollinations' : 'horde'));
  return keep(userId, bytes, own, x.name, temporary);
}
function keep(userId, bytes, prompt, by, temporary) {
  const [mime, ext] = sniff(bytes);
  const file = `${crypto.randomUUID()}.${ext}`;
  fs.writeFileSync(path.join(IMAGE_DIR, file), bytes);
  const r = run('INSERT INTO images(user_id,prompt,model,width,height,file,mime,created,temporary) VALUES(?,?,?,?,?,?,?,?,?)', userId, prompt, by, 0, 0, file, mime, Date.now(), temporary ? 1 : 0);
  return publicImage(get('SELECT * FROM images WHERE id=?', Number(r.lastInsertRowid)));
}
/** Adds a picture made somewhere else, for example free in Google's own app. */
export const addPicture = (userId, data, prompt) => {
  if (!/^data:image\/(png|jpeg|webp);base64,/.test(String(data))) throw new HttpError(400, 'Only PNG, JPEG and WebP pictures can be added.');
  return keep(userId, fromDataUrl(data), String(prompt || '').trim().slice(0, 1500) || 'Your own picture', 'Added by you', false);
};
/** Pictures to start from: saved ones by number, others as data. */
export const refsFrom = (userId, list) => (Array.isArray(list) ? list : []).slice(0, 4).map((r) => (Number.isSafeInteger(r) ? imageFile(userId, r).bytes : fromDataUrl(r)));

const publicImage = (r) => ({ id: r.id, prompt: r.prompt, model: r.model, created: r.created, url: `/api/images/${r.id}/file`, ext: r.file.split('.').pop() });
export const listImages = (userId) => all('SELECT * FROM images WHERE user_id=? AND temporary=0 ORDER BY id DESC LIMIT 300', userId).map(publicImage);
export function imageFile(userId, id) {
  const r = get('SELECT * FROM images WHERE id=? AND user_id=?', id, userId);
  if (!r) throw new HttpError(404, 'Picture not found.');
  return { mime: r.mime, bytes: fs.readFileSync(path.join(IMAGE_DIR, r.file)) };
}
export function deleteImage(userId, id) {
  const r = get('SELECT * FROM images WHERE id=? AND user_id=?', id, userId);
  if (!r) return;
  run('DELETE FROM images WHERE id=?', id);
  fs.rmSync(path.join(IMAGE_DIR, r.file), { force: true });
}
// Pictures from temporary chats never outlive the time Sapphire was open.
for (const r of all('SELECT id, user_id FROM images WHERE temporary=1')) deleteImage(r.user_id, r.id);
