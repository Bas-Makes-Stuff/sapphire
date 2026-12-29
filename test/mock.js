// TEST ONLY: a stand-in for the real AI services, so tests never use a real account.
import http from 'node:http';
import { PROVIDERS } from '../server/providers.js';
import { EXA } from '../server/engine.js';
import { OPENROUTER } from '../server/plans.js';
import crypto from 'node:crypto';

export const seen = [];
export const behave = { limit: new Set(), down: new Set(), paid: new Set(), wait: '120', facts: '{"save":[]}' };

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
  if (sys.startsWith('Extract lasting facts')) return typeof behave.facts === 'function' ? behave.facts(q) : behave.facts;
  if (sys.includes('You plan web searches')) return '{"queries": ["laptop repair cost"]}';
  if (q.includes('and now build it') || (sys.includes('You are the builder') && !sys.includes('do NOT write files'))) return APP;
  if (sys.includes('do NOT write files')) return `Plan from ${body.model}: one page, big total, instant updates.`;
  if (q.includes('Write the single best answer')) return "**Yes, if the repair costs under a third of a new one.** A battery or SSD swap is usually worth it, a dead mainboard isn't [1].\n\n| Repair | Worth it? |\n|---|---|\n| Battery | Yes |\n| SSD | Yes |\n| Mainboard | Rarely |";
  return `Draft from ${body.model}: usually worth it for a battery or SSD.`;
}

export function startMock(port = 0) {
  const server = http.createServer(async (req, res) => {
    const json = (s, j, headers = {}) => { res.writeHead(s, { 'Content-Type': 'application/json', ...headers }); res.end(JSON.stringify(j)); };
    const open = /^\/(kilo|exa|ovh)\b/.test(req.url);
    if (open && req.headers.authorization) return json(400, { error: { message: 'no key expected here' } });
    if (req.url === '/kilo/models') return json(200, { data: ['nvidia/nemotron-3.5-super-vl:free', 'particle-ai/particle-1:free', 'reflection/beam-contributor', 'recursive/flint-v1.1:free'].map((id) => ({ id, isFree: !behave.paid.has(id) })) });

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
    if (req.url === '/openrouter/images/models') return json(200, { data: [['google/nano-9', 'Google: Nano 9'], ['google/nano-8', 'Google: Nano 8'], ['recraft/logo-vector', 'Recraft: Vector']].map(([id, name]) => ({ id, name, supported_parameters: { aspect_ratio: { type: 'enum', values: ['1:1', '3:2'] } } })) });
    if (!open && !/^Bearer test-key/.test(req.headers.authorization || '')) return json(401, { error: { message: 'bad key' } });
    if (req.url === '/openrouter/key') return json(200, { data: { usage_monthly: 1.234, limit_remaining: null, is_free_tier: true, free_model_daily_requests: { used: 7, limit: 50 } } });
    if (req.url === '/openrouter/models') return json(200, { data: [
      ['z-ai/glm-5.3:free', 'Z.ai: GLM 5.3 (free)'], ['~z-ai/glm-latest:free', 'Z.ai: GLM latest'], ['particle-ai/particle-1:free', 'Particle-1 (free)'], ['google/gemma-4-31b-it:free', 'Google: Gemma 4 31B (free)'], ['nvidia/nemotron-3-ultra-550b-a55b:free', 'NVIDIA: Nemotron 3 Ultra (free)'],
      ['google/gemini-helium', 'Google: Gemini Helium'], ['openai/gpt-6-luna', 'OpenAI: GPT-6 Luna'], ['openai/gpt-6-luna:batch', 'OpenAI: GPT-6 Luna batch'],
    ].map(([id, name]) => ({ id, name, architecture: { input_modalities: ['text'], output_modalities: ['text'] }, supported_parameters: ['reasoning'], reasoning: { supported_efforts: ['high', 'low'] } })) });
    if (req.method === 'GET') return json(200, { data: ['gemini-helium', 'gemini-3.8-flash', 'openai/gpt-oss-120b', 'qwen/qwen3.8-27b'].map((id) => ({ id: req.url.includes('google') ? `models/${id}` : id })) });
    let raw = '';
    for await (const c of req) raw += c;
    const body = JSON.parse(raw);
    if (req.url === '/openrouter/images') { seen.push(body); return json(200, { data: [{ b64_json: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' }], usage: { cost: 0.04 } }); }
    // The first one that isn't down answers, like OpenRouter does with a list.
    if (body.models) body.model = body.models.find((q) => !behave.down.has(q)) || body.models[0];
    if (req.url.endsWith('/search')) return json(200, { results: [{ title: 'Laptop repair prices', url: 'https://example.com/repair', content: 'Battery swaps cost 60 to 120 euros.' }, { title: 'When to replace a laptop', url: 'https://example.org/replace', content: 'Replace it when repair exceeds a third of the price.' }] });
    if (req.url === '/exa') {
      if (behave.down.has('exa')) return json(429, {});
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      return res.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: 'Title: Repair guide\nURL: https://example.net/guide\nPublished: 2026-11-02\nHighlights:\nA screen costs 70 to 550.\n\n...\n\nBatteries cost less.\n\n---\n\nTitle: Replace or repair\nURL: https://example.edu/replace\nHighlights:\nReplace after eight years.' }] } })}\n\n`);
    }
    seen.push(body);
    if (req.url.startsWith('/ovh') && body.messages.reduce((n, m) => n + m.content.length, 0) > 1000) return json(400, { error: { message: 'Prompt too long for unauthenticated users' } });
    if (behave.spent && req.url.startsWith('/kilo')) return json(429, { error: { code: 'PROMOTION_MODEL_LIMIT_REACHED', message: 'Sign up for free to continue.' } });
    if (behave.limit.has(body.model)) return json(429, { error: { message: 'quota' } }, { 'retry-after': behave.wait });
    if (behave.down.has(body.model)) return json(503, { error: { message: 'busy' } });
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const slow = Number(process.env.MOCK_DELAY || 0);
    const put = (delta) => res.write(`data: ${JSON.stringify({ model: body.model, choices: [{ delta }] })}\n\n`);
    if (slow) await new Promise((r) => { setTimeout(r, slow * (20 + Math.random() * 30)); });
    put({ reasoning_content: 'Weighing cost against age. ' });
    for (const piece of reply(body).match(/[\s\S]{1,14}/g)) { put({ content: piece }); if (slow) await new Promise((r) => { setTimeout(r, slow); }); }
    if (req.url.startsWith('/openrouter')) res.write(`data: ${JSON.stringify({ model: body.model, choices: [], usage: { cost: body.model.endsWith(':free') ? 0 : 0.0021 } })}\n\n`);
    res.end('data: [DONE]\n\n');
  });
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const base = `http://127.0.0.1:${server.address().port}`;
      EXA.url = `${base}/exa`;
      OPENROUTER.site = `${base}/orsite`;
      for (const p of ['kilo', 'ovh', 'openrouter', 'google', 'groq', 'zai', 'openai', 'deepseek', 'tavily']) PROVIDERS[p].base = `${base}/${p}`;
      resolve(server);
    });
  });
}
