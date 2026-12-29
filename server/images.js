import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { IMAGE_DIR } from './config.js';
import { all, get, run, countUse } from './db.js';
import { PROVIDERS, keyFor, openrouterImages } from './providers.js';
import { HttpError } from './errors.js';

export const IMAGE_MODELS = [
  { id: 'free', name: 'Free images', provider: null, free: true, note: 'No key needed. One every 45 seconds, up to 768 px.' },
  { id: 'pollinations:black-forest-labs/flux.1-schnell', name: 'FLUX.1 Schnell', provider: 'pollinations', free: true, note: "Uses your key's free allowance." },
  { id: 'zai:glm-image', name: 'GLM-Image', provider: 'zai', note: '$0.015 per image' },
  { id: 'google:gemini-3.1-flash-image', name: 'Gemini 3.1 Flash Image', provider: 'google', note: 'Paid, uses your Google credit' },
  { id: 'openai:gpt-image-2.6-flare', name: 'GPT Image 2.6 Flare', provider: 'openai', note: 'Paid, uses your OpenAI credit' },
  { id: 'openai:gpt-image-2.6-sunburst', name: 'GPT Image 2.6 Sunburst', provider: 'openai', note: 'Paid, uses your OpenAI credit' },
];

const SHAPES = {
  square: { ratio: '1:1', free: [768, 768], big: [1024, 1024], zai: '1280x1280', openai: '1024x1024' },
  wide: { ratio: '3:2', free: [768, 512], big: [1216, 832], zai: '1568x1056', openai: '1536x1024' },
  tall: { ratio: '2:3', free: [512, 768], big: [832, 1216], zai: '1056x1568', openai: '1024x1536' },
};
const FREE_WAIT = 45e3;
let freeReadyAt = 0;

async function fetchBytes(url, options = {}) {
  let res;
  try { res = await fetch(url, { ...options, signal: AbortSignal.any([AbortSignal.timeout(150e3), ...(options.signal ? [options.signal] : [])]) }); } catch (e) {
    if (options.signal?.aborted) throw e;
    throw new HttpError(504, 'The image service took too long. Try again.');
  }
  if (!res.ok) {
    const msg = await res.text().then((t) => { try { const j = JSON.parse(t); return j.error?.message || j.message || ''; } catch { return ''; } });
    // The keyless service reports its 45 second limit as 402 with Retry-After.
    const wait = Number(res.headers.get('retry-after')) || 0;
    if (options.keyless && (res.status === 402 || res.status === 429)) throw Object.assign(new HttpError(429, `The free image service allows one picture every 45 seconds. Ready in ${wait || 45} seconds.`), { wait: wait || 45 });
    if (res.status === 429) throw new HttpError(429, 'The image limit was reached. Wait a bit and try again.');
    if (res.status === 401 || res.status === 403) throw new HttpError(400, "The image service didn't accept the key.");
    if (res.status === 402) throw new HttpError(402, 'That account has no image credit left.');
    throw new HttpError(502, String(msg || `The image service answered with error ${res.status}.`).slice(0, 240));
  }
  return res;
}

function sniff(b) {
  if (b[0] === 0xff && b[1] === 0xd8) return ['image/jpeg', 'jpg'];
  if (b.subarray(0, 4).toString('latin1') === '\x89PNG') return ['image/png', 'png'];
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return ['image/webp', 'webp'];
  throw new HttpError(502, "The image service didn't return a picture.");
}

export async function makeImage(userId, { prompt, model = 'free', shape = 'square' }, signal) {
  prompt = String(prompt || '').trim();
  if (!prompt) throw new HttpError(400, 'Describe the picture first.');
  if (prompt.length > 1500) throw new HttpError(400, 'Keep the description under 1,500 characters.');
  const x = IMAGE_MODELS.find((q) => q.id === model) || (String(model).startsWith('openrouter:') && (await openrouterImages()).find((q) => q.id === model));
  const s = SHAPES[shape];
  if (!x || !s) throw new HttpError(400, 'Pick an image model and shape.');
  const key = x.provider && keyFor(userId, x.provider);
  if (x.provider && !key) throw new HttpError(400, `Connect ${PROVIDERS[x.provider].name} in Settings to use ${x.name}.`);
  const name = model.slice(model.indexOf(':') + 1);
  let bytes;
  if (model === 'free' || x.provider === 'pollinations') {
    const [w, h] = model === 'free' ? s.free : s.big;
    const q = new URLSearchParams({ width: w, height: h, seed: crypto.randomInt(1, 2 ** 31 - 1) });
    if (model === 'free') {
      const wait = freeReadyAt - Date.now();
      if (wait > 0) throw new HttpError(429, `The free image service allows one picture every 45 seconds. Ready in ${Math.ceil(wait / 1000)} seconds.`);
      freeReadyAt = Date.now() + FREE_WAIT;
      try {
        bytes = Buffer.from(await (await fetchBytes(`https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?${q}&safe=true`, { signal, keyless: true })).arrayBuffer());
      } catch (e) { if (e.wait) freeReadyAt = Date.now() + e.wait * 1000; else if (e.status && e.status !== 429) freeReadyAt = 0; throw e; }
    } else {
      q.set('model', name);
      bytes = Buffer.from(await (await fetchBytes(`${PROVIDERS.pollinations.base}/image/${encodeURIComponent(prompt)}?${q}`, { signal, headers: { Authorization: `Bearer ${key}` } })).arrayBuffer());
    }
  } else {
    const body = { model: name, prompt, ...(x.provider === 'openrouter' ? (x.ratios.includes(s.ratio) ? { aspect_ratio: s.ratio } : {}) : x.provider === 'google' ? { response_format: 'b64_json', n: 1 } : { size: s[x.provider] }) };
    const j = await (await fetchBytes(`${PROVIDERS[x.provider].base}/images${x.provider === 'openrouter' ? '' : '/generations'}`, {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: JSON.stringify(body),
    })).json();
    const d = j.data?.[0];
    if (d?.b64_json) bytes = Buffer.from(d.b64_json, 'base64');
    else if (/^https:\/\//.test(d?.url || '')) bytes = Buffer.from(await (await fetchBytes(d.url, { signal })).arrayBuffer());
    else throw new HttpError(502, 'No picture came back. The request may have been declined.');
  }
  const [mime, ext] = sniff(bytes);
  const file = `${crypto.randomUUID()}.${ext}`;
  fs.writeFileSync(path.join(IMAGE_DIR, file), bytes);
  if (x.provider) countUse(userId, x.provider); else countUse(userId, 'pollinations');
  const r = run('INSERT INTO images(user_id,prompt,model,width,height,file,mime,created) VALUES(?,?,?,?,?,?,?,?)', userId, prompt, x.name, 0, 0, file, mime, Date.now());
  return publicImage(get('SELECT * FROM images WHERE id=?', Number(r.lastInsertRowid)));
}

const publicImage = (r) => ({ id: r.id, prompt: r.prompt, model: r.model, created: r.created, url: `/api/images/${r.id}/file`, ext: r.file.split('.').pop() });
export const listImages = (userId) => all('SELECT * FROM images WHERE user_id=? ORDER BY id DESC LIMIT 300', userId).map(publicImage);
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
