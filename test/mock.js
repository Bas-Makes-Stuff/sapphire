// TEST ONLY: a stand-in for the real AI services, so tests never use a real account.
import http from 'node:http';
import { PROVIDERS } from '../server/providers.js';
import { EXA } from '../server/research.js';
import { PAGES } from '../server/pages.js';
import { OPENROUTER } from '../server/plans.js';
import crypto from 'node:crypto';

export const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
export const seen = [];
export const heard = []; // who got a recording
/** Web pages for research, by address. A function gets the response to write itself. */
export const pages = new Map();
export const opened = [];
export const behave = { limit: new Set(), down: new Set(), wait: '120', facts: '{"save":[]}', say: null, cut: false, heard: 'Hello from the microphone.', gemini: ['gemini-helium', 'gemini-3.8-flash'] };

const LISTS = { openai: ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-oss-120b'], xai: ['grok-4.7'], kimi: ['kimi-k3.1-pro'], deepseek: ['deepseek-v4-pro', 'deepseek-flash'] };

const APP = `Here is a tip calculator with a live total.
<file path="index.html">
<!doctype html><html><head><meta name="viewport" content="width=device-width"><title>Tips</title><link rel="stylesheet" href="style.css"></head>
<body><main><h1>Tip calculator</h1><label>Bill <input id="bill" type="number" value="40"></label><p id="total"></p></main><script type="module" src="app.js"></script></body></html>
</file>
<file path="style.css">
body { font-family: system-ui; background: #ede7ff; display: grid; place-items: center; min-height: 100vh; margin: 0 }
main { background: #fff; padding: 32px; border-radius: 20px }
</file>
<file path="app.js">
localStorage.setItem('ok', '1');
const bill = document.querySelector('#bill');
const show = () => { document.querySelector('#total').textContent = 'With 15% tip: ' + (bill.value * 1.15).toFixed(2); };
bill.addEventListener('input', show);
show();
</file>`;

function reply(body) {
  const sys = body.messages[0]?.content || '';
  const last = body.messages.at(-1).content;
  const q = typeof last === 'string' ? last : last[0].text;
  if (behave.say && !sys.startsWith('Extract')) return typeof behave.say === 'function' ? behave.say(q, sys) : behave.say;
  if (sys.startsWith('Extract lasting facts')) return typeof behave.facts === 'function' ? behave.facts(q) : behave.facts;
  if (sys.includes('You plan web searches')) return behave.plan ? behave.plan(q) : '{"queries": ["laptop repair cost"]}';
  if (sys.startsWith('You check a report against its sources')) return behave.wrong ? behave.wrong(q) : '{"wrong":[]}';
  if (q.includes('and now build it') || (sys.includes('You are the builder') && !sys.includes('do NOT write files'))) return APP;
  if (sys.includes('do NOT write files')) return `Plan from ${body.model}: one page, big total, instant updates.`;
  if (q.includes('Write the single best answer')) return "**Yes, if the repair costs under a third of a new one.** A battery or SSD swap is usually worth it, a dead mainboard isn't [1].\n\n| Repair | Worth it? |\n|---|---|\n| Battery | Yes |\n| SSD | Yes |\n| Mainboard | Rarely |";
  return `Draft from ${body.model}: usually worth it for a battery or SSD.`;
}

export function startMock(port = 0) {
  const server = http.createServer(async (req, res) => {
    const json = (s, j, headers = {}) => { res.writeHead(s, { 'Content-Type': 'application/json', ...headers }); res.end(JSON.stringify(j)); };
    const open = /^\/(kilo|exa)\b/.test(req.url);
    if (open && req.headers.authorization) return json(400, { error: { message: 'no key expected here' } });
    if (req.url === '/kilo/models') return json(200, { data: ['nvidia/nemotron-3.5-super-vl:free', 'particle-ai/particle-1:free'].map((id) => ({ id, isFree: true })) });

    if (req.url.startsWith('/page/')) {
      const address = decodeURIComponent(req.url.slice(6));
      opened.push(address);
      const page = pages.get(address);
      if (typeof page === 'function') return page(res);
      res.writeHead(page ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(page || 'gone');
    }

    if (req.url === '/groq/audio/transcriptions') {
      const parts = []; for await (const c of req) parts.push(c);
      const b = Buffer.concat(parts).toString('latin1');
      heard.push({ by: 'groq', wav: b.includes('RIFF'), model: /whisper[\w-]+/.exec(b)?.[0] });
      return behave.down.has('groq-ear') ? json(429, {}) : json(200, { text: ` ${behave.heard} ` });
    }

    // OpenRouter's sign-in page, its key exchange, and the lists anyone may read.
    const at = new URL(req.url, 'http://x');
    if (at.pathname === '/orsite/auth') {
      const q = Object.fromEntries(at.searchParams);
      behave.challenge = q.code_challenge;
      res.writeHead(302, { Location: `${q.callback_url}?${new URLSearchParams({ code: 'one-time-code', state: q.state })}` });
      return res.end();
    }
    if (at.pathname === '/orsite/api/v1/auth/keys') {
      let sent = '';
      for await (const c of req) sent += c;
      const q = JSON.parse(sent);
      const good = q.code === 'one-time-code' && crypto.createHash('sha256').update(q.code_verifier).digest('base64url') === behave.challenge;
      return good ? json(200, { key: 'test-key-from-openrouter', user_id: 'u' }) : json(403, { error: { message: 'no' } });
    }
    if (!open && !/^Bearer test-key/.test(req.headers.authorization || '')) return json(401, { error: { message: 'bad key' } });
    if (req.url === '/openrouter/key') return json(200, { data: { usage_monthly: 1.234, limit_remaining: null, is_free_tier: true, free_model_daily_requests: { used: 7, limit: 50 } } });
    if (req.url === '/openrouter/models') return json(200, { data: [
      ['z-ai/glm-5.3:free', 'Z.ai: GLM 5.3 (free)'], ['~z-ai/glm-latest:free', 'Z.ai: GLM latest'], ['particle-ai/particle-1:free', 'Particle-1 (free)'], ['nvidia/nemotron-3-ultra-550b-a55b:free', 'NVIDIA: Nemotron 3 Ultra (free)'],
      ['google/gemini-helium', 'Google: Gemini Helium'], ['openai/gpt-6-luna', 'OpenAI: GPT-6 Luna'], ['openai/gpt-6-luna:batch', 'OpenAI: GPT-6 Luna batch'], ['anthropic/claude-opus-5.6', 'Anthropic: Claude Opus 5.6', 4, 20], ['openai/gpt-6.3-astra', 'OpenAI: GPT-6.3 Astra', 8, 40],
    ].map(([id, name, a, b]) => ({ id, name, ...(a ? { pricing: { prompt: String(a / 1e6), completion: String(b / 1e6) } } : {}), architecture: { input_modalities: ['text'], output_modalities: ['text'] }, supported_parameters: ['reasoning'], reasoning: { supported_efforts: ['high', 'low'] } })) });
    if (req.method === 'GET') return json(200, { data: (req.url.includes('google') ? behave.gemini : LISTS[req.url.split('/')[1]] || []).map((id) => ({ id: req.url.includes('google') ? `models/${id}` : id })) });
    let raw = '';
    for await (const c of req) raw += c;
    const body = JSON.parse(raw);
    // The first one that isn't down answers, like OpenRouter does with a list.
    if (body.models) body.model = body.models.find((q) => !behave.down.has(q)) || body.models[0];
    if (req.url.endsWith('/search')) return json(200, { results: [{ title: 'Laptop repair prices', url: 'https://example.com/repair', content: 'Battery swaps cost 60 to 120 euros.' }, { title: 'When to replace a laptop', url: 'https://example.org/replace', content: 'Replace it when repair exceeds a third of the price.' }] });
    if (req.url === '/exa') {
      if (behave.down.has('exa')) return json(429, {});
      const found = behave.found?.(body.params.arguments.query);
      if (found) return json(200, { jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: found.map((r) => `Title: ${r.title}\nURL: ${r.url}\n${r.date ? `Published: ${r.date}\n` : ''}Highlights:\n${r.text}`).join('\n\n---\n\n') }] } });
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      return res.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: 'Title: Repair guide\nURL: https://example.net/guide\nPublished: 2026-11-02\nHighlights:\nA screen costs 70 to 550.\n\n...\n\nBatteries cost less.\n\n---\n\nTitle: Replace or repair\nURL: https://example.edu/replace\nHighlights:\nReplace after eight years.' }] } })}\n\n`);
    }
    const sound = body.messages.at(-1).content[1]?.input_audio;
    if (sound) { heard.push({ by: req.url.split('/')[1], model: body.model, format: sound.format }); return json(200, { choices: [{ message: { content: behave.heard } }] }); }
    seen.push(body);
    if (behave.spent && req.url.startsWith('/kilo')) return json(429, { error: { code: 'PROMOTION_MODEL_LIMIT_REACHED', message: 'Sign up for free to continue.' } });
    if (behave.limit.has(body.model)) return json(429, { error: { message: 'quota' } }, { 'retry-after': behave.wait });
    if (behave.down.has(body.model)) return json(503, { error: { message: 'busy' } });
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const slow = Number(process.env.MOCK_DELAY || 0);
    const put = (delta) => res.write(`data: ${JSON.stringify({ model: body.model, choices: [{ delta }] })}\n\n`);
    if (slow) await new Promise((r) => { setTimeout(r, slow * (20 + Math.random() * 30)); });
    put({ reasoning_content: 'Weighing cost against age. ' });
    for (const piece of reply(body).match(/[\s\S]{1,14}/g) || []) { put({ content: piece }); if (slow) await new Promise((r) => { setTimeout(r, slow); }); }
    if (behave.cut) res.write(`data: ${JSON.stringify({ model: body.model, choices: [{ delta: {}, finish_reason: 'length' }] })}\n\n`);
    if (req.url.startsWith('/openrouter')) res.write(`data: ${JSON.stringify({ model: body.model, choices: [], usage: { cost: body.model.endsWith(':free') ? 0 : 0.0021 } })}\n\n`);
    if (body.stream_options?.include_usage) res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 1000, completion_tokens: 500, total_tokens: 1700 } })}\n\n`);
    res.end('data: [DONE]\n\n');
  });
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const base = `http://127.0.0.1:${server.address().port}`;
      EXA.url = `${base}/exa`;
      PAGES.via = `${base}/page/`;
      OPENROUTER.site = `${base}/orsite`;
      for (const p of ['kilo', 'openrouter', 'google', 'groq', 'zai', 'openai', 'xai', 'kimi', 'deepseek', 'tavily']) PROVIDERS[p].base = `${base}/${p}`;
      PROVIDERS.google.base += '/openai'; // as it really is
      resolve(server);
    });
  });
}
