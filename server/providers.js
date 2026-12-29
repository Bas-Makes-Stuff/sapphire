import Anthropic from '@anthropic-ai/sdk';
import { OLLAMA_URL, BUILD, decrypt } from './config.js';
import { tokens, tokensOf } from './tokens.js';
import { all, get, countUse } from './db.js';
import { ProviderError } from './errors.js';
import { sse, chatgptModels, chatgptStream, claudePlanStream } from './plans.js';

/* Model facts were read from each provider's own docs in December 2026.
   `free: true` means the provider itself offers the model at no cost. */
const LMH = ['low', 'medium', 'high'];
const FULL = [...LMH, 'xhigh', 'max'];

export const PROVIDERS = {
  kilo: {
    name: 'Free AIs (Kilo)', plan: 'open', base: 'https://api.kilo.ai/api/gateway',
    note: 'Nemotron, Particle-1, Beam and others. Their makers may keep what you write and learn from it.',
  },
  // Steps in when the free AIs reach their limit, and does the small jobs. Without an account it takes
  // two questions a minute of at most 1,000 characters. OVHcloud doesn't store them.
  ovh: { name: 'Backup AI (Qwen)', plan: 'open', hidden: true, base: 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1' },
  chatgpt: {
    name: 'ChatGPT plan', plan: 'plan',
    note: "Sign in with ChatGPT, no key. Needs Plus or Pro, because OpenAI doesn't let free accounts be used in other apps.",
  },
  claudeplan: {
    name: 'Claude plan', plan: 'plan',
    note: 'Use your Pro or Max plan through Claude Code on this computer.',
  },
  google: {
    name: 'Google Gemini', plan: 'free', keyUrl: 'https://aistudio.google.com/apikey', base: 'https://generativelanguage.googleapis.com/v1beta/openai',
    note: 'Strong free models. Google may learn from free chats.',
  },
  groq: {
    name: 'Groq', plan: 'free', keyUrl: 'https://console.groq.com/keys', base: 'https://api.groq.com/openai/v1',
    note: "Very fast. Runs OpenAI's open models.",
  },
  zai: {
    name: 'GLM (Z.ai)', plan: 'free', keyUrl: 'https://z.ai/manage-apikey/apikey-list', base: 'https://api.z.ai/api/paas/v4',
    note: 'The Flash models are free, the bigger ones need credit.',
  },
  openrouter: {
    name: 'OpenRouter', plan: 'free', keyUrl: 'https://openrouter.ai/settings/keys', base: 'https://openrouter.ai/api/v1',
    note: 'One sign-in, no key to paste. 50 free requests a day, and hundreds of paid AIs with credit, Gemini and GPT too.',
  },
  openai: {
    name: 'OpenAI (ChatGPT)', plan: 'paid', keyUrl: 'https://platform.openai.com/api-keys', base: 'https://api.openai.com/v1',
    app: 'https://chatgpt.com/', note: "Pay per use. ChatGPT's free plan only works in ChatGPT.",
  },
  anthropic: {
    name: 'Anthropic (Claude)', plan: 'paid', keyUrl: 'https://platform.claude.com/settings/keys',
    app: 'https://claude.ai/new', note: "Pay per use. Claude's free plan only works in Claude.",
  },
  deepseek: {
    name: 'DeepSeek', plan: 'paid', keyUrl: 'https://platform.deepseek.com/api_keys', base: 'https://api.deepseek.com',
    app: 'https://chat.deepseek.com/', note: 'Pay per use, with low prices.',
  },
  ollama: {
    name: 'Ollama (this computer)', plan: 'local', keyUrl: 'https://ollama.com/download', base: `${OLLAMA_URL}/v1`,
    note: 'Runs on this computer. Private and unlimited.',
  },
  tavily: {
    name: 'Tavily web search', plan: 'free', kind: 'search', keyUrl: 'https://app.tavily.com', base: 'https://api.tavily.com',
    note: 'Search works without it. A free key gives you 1,000 more a month.',
  },
  pollinations: {
    name: 'Pollinations images', plan: 'free', kind: 'image', keyUrl: 'https://enter.pollinations.ai/keys', base: 'https://gen.pollinations.ai',
    note: 'Pictures work without it. A key gives you Z-Image, MAI and FLUX from your free Quest balance.',
  },
  cloudflare: {
    name: 'Cloudflare images', plan: 'free', kind: 'image', keyUrl: 'https://dash.cloudflare.com/?to=/:account/ai/workers-ai', base: 'https://api.cloudflare.com/client/v4',
    note: 'FLUX.2, about 95 pictures a day free. Needs a free Cloudflare account.',
  },
  github: {
    name: 'GitHub', plan: 'free', kind: 'code', base: 'https://api.github.com',
    // The page to make a token, with what Sapphire needs already filled in.
    keyUrl: 'https://github.com/settings/personal-access-tokens/new?name=Sapphire&description=Lets+Sapphire+read+your+repositories+and+save+work+when+you+press+the+button&expires_in=366&contents=write&issues=write&pull_requests=write&actions=read',
    note: 'Work with your repositories: ask about the code, issues and pull requests, and save files back.',
  },
};

/** Anthropic has to approve apps for other people that run Claude Code, so public copies don't offer it. */
export const offered = (id) => id !== 'claudeplan' || !BUILD.public;

const m = (provider, model, name, rank, extra = {}) => ({ id: `${provider}:${model}`, provider, model, name, rank, free: false, vision: false, efforts: [], ...extra });
const CATALOG = [

  m('kilo', 'nvidia/nemotron-3.5-super-vl:free', 'Nemotron 3.5 Super', 78, { free: true, open: true, vision: true, efforts: LMH }),
  m('kilo', 'particle-ai/particle-1:free', 'Particle-1', 79, { free: true, open: true, vision: true, efforts: LMH }),
  m('kilo', 'prime-intellect/intellect-4:free', 'INTELLECT-4', 62, { free: true, open: true, efforts: LMH }),
  m('kilo', 'reflection/beam-contributor', 'Beam', 76, { free: true, open: true, efforts: LMH }),
  m('kilo', 'nvidia/nemotron-3.5-lightning:free', 'Nemotron 3.5 Lightning', 61, { free: true, open: true, efforts: LMH }),
  m('kilo', 'upstage/solar-mini-4-5-free', 'Solar Mini 4.5', 66, { free: true, open: true }),
  m('kilo', 'recursive/flint-v1.1:free', 'Flint 1.1', 63, { free: true, open: true }),
  m('ovh', 'Qwen3.8-27B', 'Qwen 3.8', 10, { free: true, open: true, tiny: 1000, efforts: LMH }),
  m('google', 'gemini-helium', 'Gemini Helium', 96, { free: true, vision: true, efforts: ['minimal', ...LMH, 'xhigh'] }),
  m('google', 'gemini-4-hydrogen', 'Gemini 4 Hydrogen', 95, { free: true, vision: true, efforts: [...LMH, 'xhigh'] }),
  m('google', 'gemini-3.8-flash', 'Gemini 3.8 Flash', 90, { free: true, vision: true, efforts: LMH }),
  m('google', 'gemini-3.6-flash', 'Gemini 3.6 Flash', 84, { free: true, vision: true, efforts: LMH }),
  m('google', 'gemini-3.5-flash-lite', 'Gemini 3.5 Flash-Lite', 70, { free: true, vision: true, efforts: LMH }),
  m('google', 'gemini-4-neon', 'Gemini 4 Neon', 98, { vision: true, efforts: [...LMH, 'xhigh'] }),
  m('google', 'gemini-4-carbon', 'Gemini 4 Carbon', 97, { vision: true, efforts: LMH }),
  m('groq', 'openai/gpt-oss-120b', 'GPT-OSS 120B', 86, { free: true, efforts: LMH }),
  m('groq', 'qwen/qwen3.8-27b', 'Qwen 3.8 27B', 80, { free: true }),
  m('groq', 'openai/gpt-oss-20b', 'GPT-OSS 20B', 68, { free: true, efforts: LMH }),
  m('zai', 'glm-4.7-flash', 'GLM 4.7 Flash', 82, { free: true, efforts: ['low', 'high'] }),
  m('zai', 'glm-4.5-flash', 'GLM 4.5 Flash', 66, { free: true, efforts: ['low', 'high'] }),
  m('zai', 'glm-4.6v-flash', 'GLM 4.6V Flash', 65, { free: true, vision: true, efforts: ['low', 'high'] }),
  m('zai', 'glm-5.4', 'GLM 5.4', 93),
  m('zai', 'glm-5.3-flash', 'GLM 5.3 Flash', 85),
  m('openai', 'gpt-6.3-astra', 'GPT-6.3 Astra', 99, { vision: true, efforts: FULL }),
  m('openai', 'gpt-6.2-sol', 'GPT-6.2 Sol', 94, { vision: true, efforts: FULL }),
  m('openai', 'gpt-6-luna', 'GPT-6 Luna', 83, { vision: true, efforts: FULL }),
  m('anthropic', 'claude-opus-5-6', 'Claude Opus 5.6', 99, { vision: true, efforts: FULL }),
  m('anthropic', 'claude-fable-5-2', 'Claude Fable 5.2', 100, { vision: true, efforts: FULL }),
  m('anthropic', 'claude-sonnet-5-6', 'Claude Sonnet 5.6', 95, { vision: true, efforts: FULL }),
  m('anthropic', 'claude-haiku-5-5', 'Claude Haiku 5.5', 84, { vision: true, efforts: FULL }),
  // Claude Code picks the newest version behind each of these names.
  m('claudeplan', 'opus', 'Claude Opus', 99, { plan: true, vision: true, efforts: FULL }),
  m('claudeplan', 'sonnet', 'Claude Sonnet', 95, { plan: true, vision: true, efforts: FULL }),
  m('claudeplan', 'fable', 'Claude Fable', 94, { plan: true, vision: true, efforts: FULL }),
  m('claudeplan', 'haiku', 'Claude Haiku', 84, { plan: true, vision: true, efforts: FULL }),
  m('deepseek', 'deepseek-v4-pro', 'DeepSeek V4 Pro', 93, { efforts: ['low', 'high', 'max'] }),
  m('deepseek', 'deepseek-flash', 'DeepSeek V4.1 Flash', 85, { efforts: ['low', 'high', 'max'] }),
];

/* Services add models all the time. Whatever a connected key can use for chatting joins the list by itself.
   Only names known to be free count as free, anything else is marked as paid. */
const FOUND = {
  google: {
    chat: /^(gemini-|gemma-)/, not: /embedding|image|banana|tts|live|audio|transcri|translate|robotics|omni|veo|lyria|genie|decision|research|computer|antigravity|latest|tuning|customtools|-\d{3}$|-\d\d-\d\d(\d\d)?$|^gemini-2\.5-(flash|pro)$|argon/,
    make: (id) => ({ free: /^(gemini-[\d.]+-flash(-lite)?(-preview)?|gemma-4-.+)$/.test(id), vision: true, efforts: /^gemini-[3-9]/.test(id) ? LMH : [], rank: /^gemma/.test(id) ? 72 : /lite/.test(id) ? 64 : /flash/.test(id) ? 75 : 88 }),
  },
  groq: { chat: /./, not: /whisper|tts|guard|orpheus|compound|embed|distil|playai/, make: () => ({ free: true, rank: 62 }) },
  openai: { chat: /^(gpt-\d|o\d)/, not: /image|audio|realtime|tts|transcri|search|codex|instruct|research|pro\b|-\d{4}-\d\d-\d\d$/, make: () => ({ vision: true, rank: 60 }) },
  deepseek: { chat: /^deepseek/, not: /ocr|embed/, make: () => ({ rank: 70 }) },
};
const SPELL = { gpt: 'GPT', oss: 'OSS', glm: 'GLM', it: '', deepseek: 'DeepSeek' };
const nameOf = (id) => id.split('/').pop().split('-').map((w) => SPELL[w] ?? (/^\d+b$/.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).filter(Boolean).join(' ');
function discovered(provider, ids) {
  const f = FOUND[provider];
  if (!f || !(ids instanceof Set)) return [];
  return [...ids].filter((id) => f.chat.test(id) && !f.not.test(id) && !CATALOG.some((c) => c.provider === provider && c.model === id)).map((id) => m(provider, id, nameOf(id), 60, f.make(id)));
}

export const keyFor = (userId, provider) => {
  const row = get('SELECT blob FROM keys WHERE user_id=? AND provider=?', userId, provider);
  return row ? decrypt(row.blob, `${userId}:${provider}`) : undefined;
};

/* ---------- live model lists ---------- */

const lists = new Map(); // `${user}:${provider}` -> { at, items }
export const forgetList = (userId, provider) => lists.delete(`${userId}:${provider}`);

/* How good OpenRouter's free models are, on the same scale as the list above. Others start at 60. */
const FREE_RANKS = {
  'glm-5.3': 92, 'nemotron-3-ultra-550b-a55b': 81, 'particle-1': 79, 'nemotron-3.5-super-vl': 78, 'gemma-4-31b-it': 77, 'gemma-4-26b-a4b-it': 71,
  'flint-v1.1': 63, 'intellect-4': 62, 'nemotron-3.5-lightning': 61, 'nemotron-3-nano-omni-30b-a3b-reasoning': 58,
};
/** The model without its maker and price tag, so the same one from two services is recognised. */
export const baseName = (x) => x.model.split('/').pop().replace(/:free$/, '');
// Not made for talking: tool callers, very small models, half-price batch jobs, and moving aliases of models already listed.
const NOT_CHAT = /^~|:batch$|toolcall|lfm-3-1\.7b|bodybuilder|decision/;

const userPrefs = (userId) => JSON.parse(get('SELECT prefs FROM users WHERE id=?', userId)?.prefs || '{}');

const authHeaders = (key) => (key ? { Authorization: `Bearer ${key}` } : {});

async function getJson(url, headers = {}, ms = 12e3) {
  let res;
  try { res = await fetch(url, { headers, signal: AbortSignal.timeout(ms) }); } catch { throw new ProviderError('down', "Couldn't reach the service."); }
  if (!res.ok) throw await httpProblem(res);
  return res.json();
}

async function liveList(userId, provider, key) {
  const id = `${userId}:${provider}`;
  const hit = lists.get(id);
  const ttl = provider === 'ollama' ? 15e3 : hit?.items ? 36e5 : 6e4;
  if (hit && Date.now() - hit.at < ttl) return hit.items;
  let items = null;
  try {
    if (provider === 'ollama') {
      const j = await getJson(`${OLLAMA_URL}/api/tags`, {}, 900);
      items = (j.models || []).map((x) => m('ollama', x.name, x.name.replace(/:latest$/, ''), 50, { free: true, local: true, vision: /llava|vision|-vl|gemma[34]/i.test(x.name) }));
    } else if (provider === 'openrouter') {
      const j = await getJson(`${PROVIDERS.openrouter.base}/models`, authHeaders(key));
      items = j.data.filter((x) => !NOT_CHAT.test(x.id) && (!x.architecture?.output_modalities || x.architecture.output_modalities.includes('text'))).map((x) => {
        const free = x.id === 'openrouter/free' || x.id.endsWith(':free');
        const base = baseName({ model: x.id });
        const rank = free ? (x.id === 'openrouter/free' ? 57 : FREE_RANKS[base] ?? 60) : CATALOG.find((c) => c.model.split('/').pop() === base)?.rank ?? (x.id.startsWith('openrouter/') ? 85 : 40);
        const levels = x.reasoning?.supported_efforts;
        return m('openrouter', x.id, x.name.replace(/\s*\(free\)$/i, ''), rank, {
          free, vision: Boolean(x.architecture?.input_modalities?.includes('image')),
          efforts: Array.isArray(levels) ? ['minimal', ...FULL].filter((e) => levels.includes(e)) : x.supported_parameters?.includes('reasoning') ? LMH : [],
        });
      }).sort((a, b) => b.free - a.free || b.rank - a.rank);
    } else if (provider === 'kilo') {
      // Only models the service itself marks as free right now.
      items = new Set((await getJson(`${PROVIDERS.kilo.base}/models`, {}, 4e3)).data.filter((x) => x.isFree).map((x) => x.id));
    } else if (provider === 'chatgpt') {
      items = (await chatgptModels(userId)).map((x, i) => {
        const known = CATALOG.find((c) => c.provider === 'openai' && c.model === x.model);
        return m('chatgpt', x.model, x.name, known?.rank ?? 92 - i, { plan: true, vision: known?.vision ?? true, efforts: known?.efforts ?? LMH });
      });
    } else if (!['anthropic', 'zai', 'claudeplan', 'ovh'].includes(provider)) {
      const j = await getJson(`${PROVIDERS[provider].base}/models`, authHeaders(key));
      items = new Set(j.data.map((x) => x.id.replace(/^models\//, '')));
    }
  } catch { items = null; }
  lists.set(id, { at: Date.now(), items });
  return items;
}

/** AIs that need no account. Their makers may learn from chats, so they are only used once the user agreed. */
export function openProviders(userId) {
  return userPrefs(userId).open === 'all' ? ['kilo', 'ovh'] : [];
}

/** Every model this user could pick, with `ready` telling whether it can run now. */
export async function modelsFor(userId) {
  const keys = new Set([...all('SELECT provider FROM keys WHERE user_id=?', userId).map((r) => r.provider), ...openProviders(userId)]);
  const providers = Object.keys(PROVIDERS).filter((p) => !PROVIDERS[p].kind && offered(p));
  const live = Object.fromEntries(await Promise.all(providers.map(async (p) =>
    [p, p === 'ollama' || keys.has(p) ? await liveList(userId, p, p === 'ollama' ? undefined : keyFor(userId, p)) : null])));
  const out = CATALOG
    .filter((x) => offered(x.provider) && (!(live[x.provider] instanceof Set) || live[x.provider].has(x.model)))
    .map((x) => ({ ...x, ready: keys.has(x.provider) }));
  for (const p of ['chatgpt', 'openrouter', 'ollama']) for (const x of live[p] || []) out.push({ ...x, ready: true });
  for (const p of Object.keys(FOUND)) for (const x of discovered(p, live[p])) out.push({ ...x, ready: true });
  return out.map((x) => ({ ...x, waitUntil: cooldownOf(userId, x) || undefined }));
}

/** What OpenRouter says about this account: free requests today and money spent. */
export async function openrouterUsage(userId) {
  const d = (await getJson(`${PROVIDERS.openrouter.base}/key`, authHeaders(keyFor(userId, 'openrouter')))).data || {};
  const free = d.free_model_daily_requests;
  return { used: free?.used, limit: free?.limit, spent: d.usage_monthly, left: d.limit_remaining };
}

let pictures = { at: 0, items: [] };
/** OpenRouter's picture models: the newest of each maker that can start from just a description. */
export async function openrouterImages() {
  if (Date.now() - pictures.at < 36e5) return pictures.items;
  try {
    const makers = new Map();
    for (const x of (await getJson(`${PROVIDERS.openrouter.base}/images/models`, {}, 5e3)).data) {
      const maker = x.id.split('/')[0];
      if (!/vector|edit|remove|panorama/.test(x.id) && x.supported_parameters?.aspect_ratio && !makers.has(maker)) makers.set(maker, { id: `openrouter:${x.id}`, name: x.name.replace(/^[^:]+: /, ''), provider: 'openrouter', note: `${x.name.split(':')[0]}. Uses your OpenRouter credit`, ratios: x.supported_parameters.aspect_ratio.values || [], edits: x.supported_parameters.input_references ? Math.min(x.supported_parameters.input_references.max || 4, 14) : maker === 'google' ? 4 : 0 });
    }
    const first = ['google', 'openai', 'black-forest-labs'];
    pictures = { at: Date.now(), items: [...makers].sort(([a], [b]) => (first.indexOf(a) + 1 || 9) - (first.indexOf(b) + 1 || 9)).map(([, x]) => x).slice(0, 14) };
  } catch { pictures = { at: Date.now() - 354e4, items: pictures.items }; } // try again in a minute
  return pictures.items;
}

/** Checks a key with the provider before it is saved. */
export async function testKey(provider, key) {
  const p = PROVIDERS[provider];
  if (provider === 'anthropic') {
    try { await new Anthropic({ apiKey: key, maxRetries: 0, timeout: 12e3 }).models.list({ limit: 1 }); } catch (e) { throw anthropicProblem(e); }
  } else if (provider === 'openrouter') await getJson(`${p.base}/key`, authHeaders(key));
  else if (provider === 'pollinations') await getJson(`${p.base}/account/key`, authHeaders(key));
  else if (provider === 'cloudflare') {
    // Two things in one: the account and a token that may use its AIs. Listing them checks both and makes nothing.
    const [account, token] = key.split(/:(.*)/s);
    await getJson(`${p.base}/accounts/${account}/ai/models/search?per_page=1`, authHeaders(token));
  } else if (provider === 'tavily') await getJson(`${p.base}/usage`, authHeaders(key));
  else if (provider === 'zai') {
    // Z.ai documents no key check, so ask the free model for a single token.
    const res = await fetch(`${p.base}/chat/completions`, {
      method: 'POST', headers: { ...authHeaders(key), 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20e3),
      body: JSON.stringify({ model: 'glm-4.7-flash', max_tokens: 1, thinking: { type: 'disabled' }, messages: [{ role: 'user', content: 'hi' }] }),
    }).catch(() => { throw new ProviderError('down', "Couldn't reach Z.ai."); });
    if (!res.ok && res.status !== 429) throw await httpProblem(res);
  } else await getJson(`${p.base}/models`, authHeaders(key));
}

/* ---------- limits ---------- */

const cooldowns = new Map();
// OpenRouter counts all its free models together; the others count per model.
const coolKey = (userId, x) => `${userId}:${x.provider === 'openrouter' && x.free ? 'openrouter-free' : x.id}`;
export function cooldownOf(userId, x) {
  // Kilo also has one limit for everything without an account.
  const until = Math.max(cooldowns.get(coolKey(userId, x))?.until || 0, cooldowns.get(`${userId}:${x.provider}`)?.until || 0);
  return until > Date.now() ? until : 0;
}
/** True while the shared allowance of the AIs without an account is used up. */
export const openSpent = (userId) => (cooldowns.get(`${userId}:kilo`)?.until || 0) > Date.now();
function coolDown(userId, x, ms) {
  const k = coolKey(userId, x);
  const strikes = Math.min((cooldowns.get(k)?.strikes || 0) + 1, 5);
  cooldowns.set(k, { strikes, until: Date.now() + Math.min(ms ?? 30e3 * 3 ** (strikes - 1), 864e5) });
}

async function httpProblem(res) {
  const body = await res.text().catch(() => '');
  let msg = '';
  let shared = false;
  try { const j = JSON.parse(body); const e = Array.isArray(j) ? j[0]?.error : j.error; shared = e?.code === 'PROMOTION_MODEL_LIMIT_REACHED'; msg = e?.message || j.message || j.detail?.error || ''; } catch { /* not JSON */ }
  msg = String(msg).slice(0, 240);
  const s = res.status;
  if (s === 429) {
    const ra = res.headers.get('retry-after');
    const sec = Number(ra);
    const reset = Number(res.headers.get('x-ratelimit-reset') || res.headers.get('ratelimit-reset'));
    const ms = ra && Number.isFinite(sec) ? sec * 1000 : reset > 1e12 ? Math.max(reset - Date.now(), 1000) : reset > 0 && reset <= 3600 ? reset * 1000 : undefined;
    const err = new ProviderError(/balance|insufficient|billing|recharge/i.test(msg) ? 'credit' : 'limit', msg || 'Limit reached.', ms ?? (shared ? 6e5 : undefined));
    err.shared = shared;
    return err;
  }
  if (s === 403 && /budget|limit|credit/i.test(msg)) return new ProviderError('credit', msg);
  if (s === 401 || s === 403 || (s === 400 && /(api|auth) key/i.test(msg))) return new ProviderError('auth', 'The API key was not accepted.');
  if (s === 402) return new ProviderError('credit', msg || 'No credit left on this account.');
  if (s === 413 || /context length|too large|maximum context/i.test(msg)) return new ProviderError('toolong', msg || 'Message too long for this model.');
  if (s >= 500) return new ProviderError('down', 'The service is having problems.');
  return new ProviderError('bad', msg || `The service answered with error ${s}.`);
}

function anthropicProblem(e) {
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return new ProviderError('auth', 'The API key was not accepted.');
  if (e instanceof Anthropic.RateLimitError) {
    const ra = Number(e.headers?.get?.('retry-after'));
    return new ProviderError('limit', 'Limit reached.', ra ? ra * 1000 : undefined);
  }
  if (e instanceof Anthropic.BadRequestError) return new ProviderError(/credit balance/i.test(e.message) ? 'credit' : 'bad', e.error?.error?.message || e.message);
  if (e instanceof Anthropic.APIConnectionError) return new ProviderError('down', "Couldn't reach Anthropic.");
  if (e instanceof Anthropic.APIError) return new ProviderError('down', e.error?.error?.message || 'Anthropic is having problems.');
  return e;
}

/* ---------- streaming ---------- */

// Messages use one shape everywhere: { role, content: string, images?: [dataUrl] }
const toOpenAI = (msgs) => msgs.map((x) => ({
  role: x.role,
  content: x.images?.length ? [{ type: 'text', text: x.content }, ...x.images.map((url) => ({ type: 'image_url', image_url: { url } }))] : x.content,
}));

function effortBody(x, effort) {
  if (effort === 'off' && x.provider === 'kilo') return { reasoning: { enabled: false } };
  if (!effort || !x.efforts.includes(effort)) return {};
  if (x.provider === 'openrouter' || x.provider === 'kilo') return { reasoning: { effort } };
  if (x.provider === 'zai') return { thinking: { type: effort === 'low' ? 'disabled' : 'enabled' } };
  return { reasoning_effort: effort };
}

/** What OpenRouter can do beyond the shared format: backups within one request, and the user's choice of hosts. */
function openrouterBody(userId, x, backups = []) {
  const p = userPrefs(userId);
  const provider = { ...(p.orPrivate ? { data_collection: 'deny' } : {}), ...(p.orSort && !x.free ? { sort: p.orSort } : {}) };
  return { ...(backups.length ? { model: undefined, models: [x.model, ...backups.map((b) => b.model)] } : {}), ...(Object.keys(provider).length ? { provider } : {}) };
}

async function* openaiStream(x, key, msgs, effort, signal, { userId, backups }) {
  let res;
  try {
    res = await fetch(`${PROVIDERS[x.provider].base}/chat/completions`, {
      method: 'POST', signal,
      headers: { 'Content-Type': 'application/json', ...(key ? authHeaders(key) : {}), ...(x.provider === 'openrouter' ? { 'X-Title': 'Sapphire' } : {}) },
      body: JSON.stringify({ model: x.model, messages: toOpenAI(msgs), stream: true, ...effortBody(x, effort), ...(x.provider === 'openrouter' ? openrouterBody(userId, x, backups) : {}) }),
    });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new ProviderError('down', `Couldn't reach ${PROVIDERS[x.provider].name}.`);
  }
  if (!res.ok) throw await httpProblem(res);
  let inThink = false;
  let served;
  for await (const j of sse(res.body)) {
    if (x.provider === 'openrouter') {
      if (backups?.length && j.model && !served) yield { served: served = j.model };
      if (j.usage?.cost > 0) yield { cost: j.usage.cost };
    }
    if (j.error) throw new ProviderError(Number(j.error.code) === 429 ? 'limit' : 'down', String(j.error.message || 'The stream broke.').slice(0, 240));
    const d = j.choices?.[0]?.delta;
    if (!d) continue;
    const think = d.reasoning_content || d.reasoning || (d.reasoning_details || []).map((r) => r.text || r.summary || '').join('');
    if (think) yield { think };
    // Some open models write their thinking inline between <think> tags.
    let t = d.content;
    while (t) {
      const tag = inThink ? '</think>' : '<think>';
      const at = t.indexOf(tag);
      const part = at < 0 ? t : t.slice(0, at);
      if (part) yield inThink ? { think: part } : { text: part };
      if (at < 0) break;
      inThink = !inThink;
      t = t.slice(at + tag.length);
    }
  }
}

async function* claudeStream(x, key, msgs, effort, signal) {
  const client = new Anthropic({ apiKey: key, maxRetries: 1 });
  const system = msgs.filter((q) => q.role === 'system').map((q) => q.content).join('\n\n');
  const messages = msgs.filter((q) => q.role !== 'system').map((q) => ({
    role: q.role,
    content: q.images?.length ? [...q.images.map((u) => {
      const [, type, data] = /^data:([^;]+);base64,(.*)$/s.exec(u);
      return { type: 'image', source: { type: 'base64', media_type: type, data } };
    }), { type: 'text', text: q.content }] : q.content,
  }));
  // If a safety check declines the request, Anthropic retries it on a fallback model.
  const fallback = x.model === 'claude-haiku-5-5' ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' };
  try {
    const stream = client.beta.messages.stream({
      model: x.model, max_tokens: 64000, system: system || undefined, messages,
      thinking: { type: 'adaptive', display: 'summarized' }, ...(effort ? { output_config: { effort } } : {}), ...fallback,
    }, { signal });
    for await (const ev of stream) {
      if (ev.type !== 'content_block_delta') continue;
      if (ev.delta.type === 'text_delta') yield { text: ev.delta.text };
      else if (ev.delta.type === 'thinking_delta' && ev.delta.thinking) yield { think: ev.delta.thinking };
    }
    const final = await stream.finalMessage();
    if (final.stop_reason === 'refusal') throw new ProviderError('refused', 'Claude declined this request.');
  } catch (e) {
    if (signal.aborted || e instanceof ProviderError) throw e;
    throw anthropicProblem(e);
  }
}

const IDLE_MS = 90e3;
const PLAN_IDLE_MS = 300e3; // plan models may think for minutes without sending anything

/** `quick` and `off` are Sapphire's own: think as little as this model can. */
const effortFor = (x, effort) => (effort === 'off' && x.provider === 'kilo' ? 'off' : ['quick', 'off'].includes(effort) ? (x.efforts.includes('low') ? 'low' : undefined) : x.efforts.includes(effort) ? effort : undefined);

/** Runs one model. onText/onThink get pieces as they arrive. Returns the full text. */
export async function runOne(userId, x, msgs, { effort, signal, onText, onThink, onCost, onUse, onServed, backups, startMs } = {}) {
  const idle = new AbortController();
  const wait = x.plan ? PLAN_IDLE_MS : IDLE_MS;
  let timer = setTimeout(() => idle.abort(), (x.open && startMs) || wait);
  const both = signal ? AbortSignal.any([signal, idle.signal]) : idle.signal;
  let text = '';
  try {
    countUse(userId, x.provider);
    const key = x.plan ? userId : x.local || x.open ? undefined : keyFor(userId, x.provider);
    const stream = { anthropic: claudeStream, chatgpt: chatgptStream, claudeplan: claudePlanStream }[x.provider] || openaiStream;
    const gen = stream(x, key, msgs, effortFor(x, effort), both, { userId, backups });
    for await (const p of gen) {
      clearTimeout(timer);
      timer = setTimeout(() => idle.abort(), wait);
      if (p.cost) onCost?.(p.cost);
      if (p.served) { const by = backups.find((b) => p.served.startsWith(b.model.replace(/:free$/, ''))); if (by) onServed?.(by); }
      if (p.think) onThink?.(p.think);
      if (p.text) { text += p.text; onText?.(p.text); }
    }
    if (!text.trim()) throw new ProviderError('down', 'The model sent an empty answer.');
    cooldowns.delete(coolKey(userId, x));
    return text;
  } catch (e) {
    if (signal?.aborted) throw e;
    const err = e instanceof ProviderError ? e : new ProviderError('down', idle.signal.aborted ? 'The model stopped responding.' : 'The connection broke.');
    if (err.kind === 'limit') coolDown(userId, err.shared ? { provider: x.provider, id: x.provider } : x, err.retryMs);
    if (err.kind === 'auth' || err.kind === 'signin') err.need = x.provider;
    err.partial = text;
    throw err;
  } finally {
    clearTimeout(timer);
    // An AI that never started answering took nothing.
    if (text) onUse?.({ in: tokensOf(msgs), out: tokens(text) });
  }
}

const why = { limit: 'hit its limit', credit: 'has no credit left', auth: "didn't accept its key", down: 'is not responding', toolong: "couldn't fit this message", bad: 'returned an error', refused: 'declined', signin: 'needs you to sign in again', noplan: "isn't part of your plan" };

/** Tries models in order until one starts answering. Free models only ever fall back to free ones. */
export async function runFirst(userId, candidates, msgs, opts) {
  const notes = [];
  let last;
  for (const [i, x] of candidates.entries()) {
    // Its limit was reached a moment ago, by another model that shares it.
    if (last && cooldownOf(userId, x)) continue;
    try {
      opts.onModel?.(x, notes);
      // OpenRouter can try the next free ones itself, within the same request.
      const backups = x.provider === 'openrouter' && x.free && x.model !== 'openrouter/free' ? candidates.slice(i + 1).filter((y) => y.provider === 'openrouter' && y.free && y.model !== 'openrouter/free').slice(0, 2) : undefined;
      let model = x;
      const text = await runOne(userId, x, msgs, { ...opts, backups, onServed: (y) => { model = y; notes.push(`${x.name} was busy`); opts.onModel?.(y, notes); } });
      return { text, model, notes };
    } catch (e) {
      if (opts.signal?.aborted || !(e instanceof ProviderError) || e.partial || e.kind === 'refused') throw e;
      notes.push(`${x.name} ${why[e.kind]}`);
      last = e;
    }
  }
  if (!last) throw new ProviderError('bad', 'No AI is ready. Turn one on in Settings > AI models.');
  throw candidates.length > 1 ? new ProviderError(last.kind, `No model could answer: ${notes.join(', ')}.`) : last;
}

/** Best ready free models first, skipping any resting after a limit. `plans` adds plans the user already pays for. */
export function freeModels(models, { vision = false, plans = false } = {}) {
  return models.filter((x) => x.ready && !x.tiny && (x.free || (plans && x.plan)) && !x.waitUntil && (!vision || x.vision)).sort((a, b) => b.rank - a.rank);
}

/** Who may do a small job about a message, cheapest first. A message for one of the user's own AIs stays
    with that service. One for the free AIs may also go to the backup AI, which is one of them. */
export async function forSmallJobs(userId, pickedId, answeredId) {
  const ready = (await modelsFor(userId)).filter((x) => x.ready && !x.waitUntil);
  const open = /^(fusion|auto|kilo:.*)$/.test(pickedId);
  if (open && ready.some((x) => x.tiny)) return [...ready.filter((x) => x.tiny), ...freeModels(ready).filter((x) => x.provider === 'kilo' && x.rank > 65).reverse()];
  const by = ready.find((x) => x.id === answeredId);
  if (!by || ['ollama', 'openrouter'].includes(by.provider)) return by ? [by] : [];
  return [...ready.filter((x) => x.provider === by.provider && x.free === by.free).sort((a, b) => a.rank - b.rank).slice(0, 1), by];
}
