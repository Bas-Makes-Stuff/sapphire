import { OLLAMA_URL, BUILD, decrypt } from './config.js';
import { tokens, tokensOf } from './tokens.js';
import { all, get, run, countUse, prefsOf } from './db.js';
import { ProviderError } from './errors.js';
import { addSpend, isPaid, limitText, overLimit, worthOf } from './spend.js';
import { sse, chatgptModels, chatgptStream, claudePlanStream } from './plans.js';

/* Model facts were read from each provider's own docs in December 2026.
   `free: true` means the provider itself offers the model at no cost. */
const LMH = ['low', 'medium', 'high'];
const FULL = [...LMH, 'xhigh', 'max'];
const LEVELS = ['minimal', ...FULL];

/* The eight AIs Sapphire works with. Whatever else a service offers is left out, and so are their small models. */
const FAMILIES = { chatgpt: /^gpt-(?!oss)/, grok: /^grok/, nemotron: /^nemotron/, kimi: /^kimi/, gemini: /^gemini/, glm: /^glm/, claude: /^(claude|opus|sonnet|fable)/, deepseek: /^deepseek/ };
const SMALL = /\b(lite|nano|mini|lightning|luna|haiku|air|small|instant)\b/;
/** The model without its maker and price tag. */
const bare = (model) => model.split('/').pop().replace(/:[\w.-]+$/, '');
const familyOf = (model) => Object.keys(FAMILIES).find((f) => FAMILIES[f].test(bare(model)));
const inLineup = (model) => Boolean(familyOf(model)) && !SMALL.test(bare(model));
const versionOf = (model) => Number(/\d+(\.\d+)?/.exec(bare(model))?.[0]);

export const PROVIDERS = {
  kilo: {
    name: 'Nemotron (Kilo)', plan: 'open', base: 'https://api.kilo.ai/api/gateway',
    note: 'Nemotron from NVIDIA. It may keep what you write and learn from it.',
  },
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
  zai: {
    name: 'GLM (Z.ai)', plan: 'free', keyUrl: 'https://z.ai/manage-apikey/apikey-list', base: 'https://api.z.ai/api/paas/v4',
    note: 'GLM 4.7 Flash is free, the bigger ones need credit.',
  },
  openrouter: {
    name: 'OpenRouter', plan: 'free', keyUrl: 'https://openrouter.ai/settings/keys', base: 'https://openrouter.ai/api/v1',
    note: 'One sign-in, no key to paste. 50 free requests a day for GLM and Nemotron, and all eight AIs with credit.',
  },
  openai: {
    name: 'OpenAI (ChatGPT)', plan: 'paid', keyUrl: 'https://platform.openai.com/api-keys', base: 'https://api.openai.com/v1',
    app: 'https://chatgpt.com/', note: "Pay per use. ChatGPT's free plan only works in ChatGPT.",
  },
  anthropic: {
    name: 'Anthropic (Claude)', plan: 'paid', keyUrl: 'https://platform.claude.com/settings/keys',
    app: 'https://claude.ai/new', note: "Pay per use. Claude's free plan only works in Claude.",
  },
  xai: {
    name: 'Grok (xAI)', plan: 'paid', keyUrl: 'https://console.x.ai/', base: 'https://api.grok.com/v1',
    app: 'https://grok.com/', note: "Pay per use. Grok's free plan only works in Grok.",
  },
  kimi: {
    name: 'Kimi (Moonshot)', plan: 'paid', keyUrl: 'https://platform.kimi.ai/console/api-keys', base: 'https://api.moonshot.ai/v1',
    app: 'https://www.kimi.com/', note: "Pay per use. Kimi's free plan only works in Kimi.",
  },
  deepseek: {
    name: 'DeepSeek', plan: 'paid', keyUrl: 'https://platform.deepseek.com/api_keys', base: 'https://api.deepseek.com',
    app: 'https://chat.deepseek.com/', note: 'Pay per use, with low prices.',
  },
  ollama: {
    name: 'Ollama (this computer)', plan: 'local', keyUrl: 'https://ollama.com/download', base: `${OLLAMA_URL}/v1`,
    note: 'Runs on this computer. Private and unlimited.',
  },
  groq: {
    name: 'Groq dictation', plan: 'free', kind: 'voice', keyUrl: 'https://console.groq.com/keys', base: 'https://api.groq.com/openai/v1',
    note: 'Turns speech into text quickly. Dictation works without it.',
  },
  tavily: {
    name: 'Tavily web search', plan: 'free', kind: 'search', keyUrl: 'https://app.tavily.com', base: 'https://api.tavily.com',
    note: 'Search works without it. A free key gives you 1,000 more a month.',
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

const m = (provider, model, name, rank, extra = {}) => ({ id: `${provider}:${model}`, provider, model, name, rank, family: familyOf(model), free: false, vision: false, efforts: [], ...extra });
const CATALOG = [
  m('kilo', 'nvidia/nemotron-3.5-super-vl:free', 'Nemotron 3.5 Super', 78, { free: true, open: true, vision: true, efforts: LMH }),
  m('google', 'gemini-helium', 'Gemini Helium', 96, { free: true, vision: true, efforts: ['minimal', ...LMH, 'xhigh'] }),
  m('google', 'gemini-4-hydrogen', 'Gemini 4 Hydrogen', 95, { free: true, vision: true, efforts: [...LMH, 'xhigh'] }),
  m('google', 'gemini-3.8-flash', 'Gemini 3.8 Flash', 90, { free: true, vision: true, efforts: LMH }),
  m('google', 'gemini-4-neon', 'Gemini 4 Neon', 98, { vision: true, efforts: [...LMH, 'xhigh'] }),
  m('google', 'gemini-4-carbon', 'Gemini 4 Carbon', 97, { vision: true, efforts: LMH }),
  m('zai', 'glm-4.7-flash', 'GLM 4.7 Flash', 82, { free: true, efforts: ['low', 'high'] }),
  m('zai', 'glm-5.4', 'GLM 5.4', 93),
  m('zai', 'glm-5.3-flash', 'GLM 5.3 Flash', 85),
  m('openai', 'gpt-6.3-astra', 'GPT-6.3 Astra', 99, { vision: true, efforts: FULL }),
  m('openai', 'gpt-6.2-sol', 'GPT-6.2 Sol', 94, { vision: true, efforts: FULL }),
  m('anthropic', 'claude-opus-5-6', 'Claude Opus 5.6', 99, { vision: true, efforts: FULL }),
  m('anthropic', 'claude-fable-5-2', 'Claude Fable 5.2', 100, { vision: true, efforts: FULL }),
  m('anthropic', 'claude-sonnet-5-6', 'Claude Sonnet 5.6', 95, { vision: true, efforts: FULL }),
  // Claude Code picks the newest version behind each of these names.
  m('claudeplan', 'opus', 'Claude Opus', 99, { plan: true, vision: true, efforts: FULL }),
  m('claudeplan', 'sonnet', 'Claude Sonnet', 95, { plan: true, vision: true, efforts: FULL }),
  m('claudeplan', 'fable', 'Claude Fable', 94, { plan: true, vision: true, efforts: FULL }),
  m('xai', 'grok-4.7', 'Grok 4.7', 96, { vision: true, efforts: [...LMH, 'xhigh'] }),
  m('xai', 'grok-4.6', 'Grok 4.6', 92, { vision: true, efforts: [...LMH, 'xhigh'] }),
  m('kimi', 'kimi-k3.1-pro', 'Kimi K3.1 Pro', 95, { vision: true, efforts: ['low', 'high', 'max'] }),
  m('kimi', 'kimi-k3.2-flash', 'Kimi K3.2 Flash', 88, { vision: true, efforts: FULL }),
  m('deepseek', 'deepseek-v4-pro', 'DeepSeek V4 Pro', 93, { efforts: ['low', 'high', 'max'] }),
  m('deepseek', 'deepseek-flash', 'DeepSeek V4.1 Flash', 85, { efforts: ['low', 'high', 'max'] }),
];

/* How well they build web pages and apps: Arena's web development board of 29 December 2026, where people pick the
   better of two apps without knowing who made them. https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset
   For a model that isn't on it yet, the version just before it counts. */
const BOARD = {
  'gpt-6-3-astra': 1933, 'claude-opus-5-6': 1914, opus: 1914, 'claude-fable-5-2': 1816, fable: 1816, 'gpt-6-2-astra': 1778, 'kimi-k3-2-flash': 1772, 'claude-sonnet-5-6': 1769, sonnet: 1769,
  'gemini-4-neon': 1760, 'gemini-4-carbon': 1758, 'gpt-6-2-sol': 1756, 'gemini-helium': 1754, 'gpt-6-1-sol': 1750, 'gemini-4-hydrogen': 1698, 'gpt-6-1-terra': 1694, 'glm-5-4': 1693, 'kimi-k3-1-pro': 1682,
  'deepseek-v4-1-flash': 1657, 'deepseek-flash': 1657, 'grok-4-7': 1641, 'glm-5-3': 1620, 'grok-4-6': 1619, 'glm-5-3-flash': 1612, 'gemini-3-8-flash': 1585, 'deepseek-v4-pro': 1582,
};
/** The rank of a model for Build, on the same scale as its normal one. One that isn't on the board starts a little lower. */
export const buildRank = (x) => { const score = BOARD[spelled(x.model)]; return score ? 100 - (1933 - score) / 20 : x.rank - 6; };

/* Services add models all the time. One that is at least as new as the newest above joins the list by itself.
   Only names known to be free count as free, anything else is marked as paid. */
const FOUND = {
  google: {
    not: /argon|image|banana|tts|live|audio|transcri|translate|robotics|omni|decision|research|computer|latest|tuning|customtools|-\d{3}$|-\d\d-\d\d(\d\d)?$/,
    make: (id) => (/flash/.test(id) ? { free: true, vision: true, efforts: LMH, rank: 91 } : { vision: true, efforts: LMH, rank: 97 }),
  },
  openai: { not: /image|audio|realtime|tts|transcri|search|codex|instruct|research|cyber|chat|pro\b|-\d{4}-\d\d-\d\d$/, make: () => ({ vision: true, efforts: LMH, rank: 93 }) },
  xai: { not: /image|video|voice|agent|build|latest|non-reasoning|-\d{4}$/, make: () => ({ vision: true, efforts: LMH, rank: 95 }) },
  kimi: { not: /code|highspeed|latest|preview/, make: () => ({ vision: true, efforts: ['low', 'high', 'max'], rank: 90 }) },
  deepseek: { not: /ocr|embed|exp|-\d{4}$/, make: () => ({ rank: 90 }) },
};
const SPELL = { gpt: 'GPT', deepseek: 'DeepSeek' };
const nameOf = (id) => id.split('-').map((w) => SPELL[w] ?? w[0].toUpperCase() + w.slice(1)).join(' ');
function discovered(provider, ids) {
  if (!(ids instanceof Set)) return [];
  const { not, make } = FOUND[provider];
  const known = CATALOG.filter((c) => c.provider === provider);
  const newest = Math.max(...known.map((c) => versionOf(c.model) || 0));
  return [...ids].filter((id) => inLineup(id) && !not.test(id) && versionOf(id) >= newest && !known.some((c) => c.model === id)).map((id) => m(provider, id, nameOf(id), 90, make(id)));
}

export const keyFor = (userId, provider) => {
  const row = get('SELECT blob FROM keys WHERE user_id=? AND provider=?', userId, provider);
  return row ? decrypt(row.blob, `${userId}:${provider}`) : undefined;
};

/* ---------- live model lists ---------- */

const lists = new Map(); // `${user}:${provider}` -> { at, items, busy }
// Lists from last time work right away and are renewed on their first use.
for (const r of all('SELECT user_id, provider, items FROM lists')) { const x = JSON.parse(r.items); lists.set(`${r.user_id}:${r.provider}`, { at: 0, items: x.names ? new Set(x.names) : x }); }
export function forgetList(userId, provider) {
  lists.delete(`${userId}:${provider}`);
  run('DELETE FROM lists WHERE user_id=? AND provider=?', userId, provider);
}

/* OpenRouter offers every version of everything. These are the current ones that are made for talking. */
const NOT_CHAT = /^~|:(?!free$)|-\d{4}$|image|audio|omni|cyber|mythos|legal|argon|exp$|preview|tools|chat|code|agent|latest|flashx|turbo/;
const OPENROUTER_RANKS = { 'glm-5.3': 92, 'deepseek-v4.1-flash': 85, 'nemotron-3-ultra-550b-a55b': 81 };
const spelled = (model) => bare(model).replace(/(\d)\.(\d)/g, '$1-$2'); // Claude writes 5-6 where others write 5.6
const rankOf = (model) => OPENROUTER_RANKS[bare(model)] ?? CATALOG.find((c) => spelled(c.model) === spelled(model))?.rank ?? 70;
function fromOpenRouter(list) {
  const talkers = list.filter((x) => inLineup(x.id) && !NOT_CHAT.test(x.id) && (x.architecture?.output_modalities ?? ['text']).includes('text'));
  const newest = new Map(); // of each family, and of each line in it, such as Opus and Sonnet
  const lineOf = (id) => id.replace(/\d+(\.\d+)?/, '');
  for (const { id } of talkers) for (const k of [familyOf(id), lineOf(id)]) newest.set(k, Math.max(newest.get(k) || 0, versionOf(id) || 0));
  return talkers.filter(({ id }) => !(versionOf(id) < newest.get(lineOf(id)) || versionOf(id) < newest.get(familyOf(id)) - 0.5)).map((x) => {
    const levels = x.reasoning?.supported_efforts;
    return m('openrouter', x.id, x.name.replace(/^[^:]+: /, '').replace(/\s*\(free\)$/i, ''), rankOf(x.id), {
      free: x.id.endsWith(':free'), vision: Boolean(x.architecture?.input_modalities?.includes('image')),
      efforts: Array.isArray(levels) ? LEVELS.filter((e) => levels.includes(e)) : x.supported_parameters?.includes('reasoning') ? LMH : [],
      price: x.pricing && [x.pricing.prompt * 1e6 || 0, x.pricing.completion * 1e6 || 0],
    });
  }).sort((a, b) => b.free - a.free || b.rank - a.rank);
}

const authHeaders = (key) => (key ? { Authorization: `Bearer ${key}` } : {});

async function getJson(url, headers = {}, ms = 12e3) {
  let res;
  try { res = await fetch(url, { headers, signal: AbortSignal.timeout(ms) }); } catch { throw new ProviderError('down', "Couldn't reach the service."); }
  if (!res.ok) throw await httpProblem(res);
  return res.json();
}

/** What a service offers. An older list is given at once while a new one is fetched, so only the very first time waits. */
async function liveList(userId, provider, key) {
  const id = `${userId}:${provider}`;
  const hit = lists.get(id) || {};
  const ttl = provider === 'ollama' ? 15e3 : hit.ok ? 36e5 : 6e4;
  if (Date.now() - hit.at < ttl) return hit.items;
  lists.set(id, hit);
  hit.busy ??= fetchList(userId, provider, key).then((items) => {
    Object.assign(hit, { at: Date.now(), ok: Boolean(items), items: items || (provider === 'ollama' ? null : hit.items ?? null), busy: null });
    // Disconnected in the meantime, or nothing new to keep.
    if (items && provider !== 'ollama' && lists.get(id) === hit && get('SELECT 1 FROM users WHERE id=?', userId)) run('INSERT OR REPLACE INTO lists VALUES(?,?,?)', userId, provider, JSON.stringify(items instanceof Set ? { names: [...items] } : items));
    return hit.items;
  });
  return hit.items && provider !== 'ollama' ? hit.items : hit.busy;
}
async function fetchList(userId, provider, key) {
  let items = null;
  try {
    if (provider === 'ollama') {
      const j = await getJson(`${OLLAMA_URL}/api/tags`, {}, 900);
      items = (j.models || []).filter((x) => inLineup(x.name)).map((x) => m('ollama', x.name, x.name.replace(/:latest$/, ''), 50, { free: true, local: true, vision: /vision|-vl/i.test(x.name) }));
    } else if (provider === 'openrouter') {
      items = fromOpenRouter((await getJson(`${PROVIDERS.openrouter.base}/models`, authHeaders(key))).data);
    } else if (provider === 'kilo') {
      // Only models the service itself marks as free right now.
      items = new Set((await getJson(`${PROVIDERS.kilo.base}/models`, {}, 4e3)).data.filter((x) => x.isFree).map((x) => x.id));
    } else if (provider === 'chatgpt') {
      items = (await chatgptModels(userId)).filter((x) => inLineup(x.model)).map((x, i) => {
        const known = CATALOG.find((c) => c.provider === 'openai' && c.model === x.model);
        return m('chatgpt', x.model, x.name, known?.rank ?? 92 - i, { plan: true, vision: known?.vision ?? true, efforts: known?.efforts ?? LMH });
      });
    } else if (!['anthropic', 'zai', 'claudeplan'].includes(provider)) {
      const j = await getJson(`${PROVIDERS[provider].base}/models`, authHeaders(key));
      items = new Set(j.data.map((x) => x.id.replace(/^models\//, '')));
    }
  } catch { return null; }
  return items;
}

/** What needs no account. Its maker may learn from chats, so it is only used once the user agreed. */
export function openProviders(userId) {
  return prefsOf(userId).open === 'all' ? ['kilo'] : [];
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
  const over = overLimit(userId);
  return out.map((x) => ({ ...x, waitUntil: cooldownOf(userId, x) || undefined, spent: (over && isPaid(x)) || undefined }));
}

/** What OpenRouter says about this account: free requests today and money spent. */
export async function openrouterUsage(userId) {
  const d = (await getJson(`${PROVIDERS.openrouter.base}/key`, authHeaders(keyFor(userId, 'openrouter')))).data || {};
  const free = d.free_model_daily_requests;
  return { used: free?.used, limit: free?.limit, spent: d.usage_monthly, left: d.limit_remaining };
}

/** Checks a key with the provider before it is saved. */
export async function testKey(provider, key) {
  const p = PROVIDERS[provider];
  if (provider === 'anthropic') {
    const Anthropic = await claudeSdk();
    try { await new Anthropic({ apiKey: key, maxRetries: 0, timeout: 12e3 }).models.list({ limit: 1 }); } catch (e) { throw anthropicProblem(e); }
  } else if (provider === 'openrouter') await getJson(`${p.base}/key`, authHeaders(key));
  else if (provider === 'tavily') await getJson(`${p.base}/usage`, authHeaders(key));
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
  try { const j = JSON.parse(body); const e = Array.isArray(j) ? j[0]?.error : j.error; shared = e?.code === 'PROMOTION_MODEL_LIMIT_REACHED'; msg = (typeof e === 'string' ? e : e?.message) || j.message || j.detail?.error || ''; } catch { /* not JSON */ }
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

let Anthropic;
/** Anthropic's own library is big and only needed with a Claude key, so it loads when that is used for the first time. */
const claudeSdk = async () => (Anthropic ||= (await import('@anthropic-ai/sdk')).default);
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
  if (!effort) return {};
  if (x.provider === 'openrouter' || x.provider === 'kilo') return { reasoning: { effort } };
  if (x.provider === 'zai') return { thinking: { type: effort === 'low' ? 'disabled' : 'enabled' } };
  return { reasoning_effort: effort };
}

/** What OpenRouter can do beyond the shared format: backups within one request, and the user's choice of hosts. */
function openrouterBody(userId, x, backups = []) {
  const p = prefsOf(userId);
  const provider = { ...(p.orPrivate ? { data_collection: 'deny' } : {}), ...(p.orSort && !x.free ? { sort: p.orSort } : {}) };
  return { ...(backups.length ? { model: undefined, models: [x.model, ...backups.map((b) => b.model)] } : {}), ...(Object.keys(provider).length ? { provider } : {}) };
}

/** Services that only say how many tokens an answer took when asked. The others always do. */
const COUNTS = ['openai', 'xai', 'kimi', 'deepseek', 'google'];

/** Some open models start with their thinking between <think> tags. Takes the pieces as they come, and tells which is which. */
export function thinkSplitter() {
  let mode = 'start'; // then 'think', and then 'text' for the rest
  let held = '';
  /** How much at the end of `t` may still become `tag`. */
  const maybe = (t, tag) => { for (let n = Math.min(t.length, tag.length - 1); n; n--) if (tag.startsWith(t.slice(-n))) return n; return 0; };
  return function* split(piece, last) {
    held += piece || '';
    if (mode === 'start') {
      const t = held.trimStart();
      if (t.startsWith('<think>')) { mode = 'think'; held = t.slice(7); } else if (last || (t && !'<think>'.startsWith(t))) mode = 'text'; else return;
    }
    if (mode === 'think') {
      const at = held.indexOf('</think>');
      const end = at >= 0 ? at : held.length - (last ? 0 : maybe(held, '</think>'));
      if (end) yield { think: held.slice(0, end) };
      held = held.slice(end);
      if (at < 0) return;
      held = held.slice(8);
      mode = 'text';
    }
    if (held) yield { text: held };
    held = '';
  };
}

async function* openaiStream(x, key, msgs, effort, signal, { userId, backups }) {
  let res;
  try {
    res = await fetch(`${PROVIDERS[x.provider].base}/chat/completions`, {
      method: 'POST', signal,
      headers: { 'Content-Type': 'application/json', ...(key ? authHeaders(key) : {}), ...(x.provider === 'openrouter' ? { 'X-Title': 'Sapphire' } : {}) },
      body: JSON.stringify({ model: x.model, messages: toOpenAI(msgs), stream: true, ...(isPaid(x) && COUNTS.includes(x.provider) ? { stream_options: { include_usage: true } } : {}), ...effortBody(x, effort), ...(x.provider === 'openrouter' ? openrouterBody(userId, x, backups) : {}) }),
    });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new ProviderError('down', `Couldn't reach ${PROVIDERS[x.provider].name}.`);
  }
  if (!res.ok) throw await httpProblem(res);
  const split = thinkSplitter();
  let served;
  for await (const j of sse(res.body)) {
    if (backups?.length && j.model && !served) yield { served: served = j.model };
    const u = j.usage || j.choices?.[0]?.usage;
    // Some leave the thinking out of the answer's count, but not out of the total.
    if (u) yield { used: { in: u.prompt_tokens || 0, out: Math.max(u.completion_tokens || 0, (u.total_tokens || 0) - (u.prompt_tokens || 0)) }, cost: x.provider === 'openrouter' && u.cost > 0 ? u.cost : undefined };
    if (j.error) throw new ProviderError(Number(j.error.code) === 429 ? 'limit' : 'down', String(j.error.message || 'The stream broke.').slice(0, 240));
    if (j.choices?.[0]?.finish_reason === 'length') yield { cut: true };
    const d = j.choices?.[0]?.delta;
    if (!d) { yield {}; continue; }
    const think = d.reasoning_content || d.reasoning || (d.reasoning_details || []).map((r) => r.text || r.summary || '').join('');
    if (think) yield { think };
    if (d.content) yield* split(d.content);
  }
  yield* split('', true);
}

async function* claudeStream(x, key, msgs, effort, signal) {
  await claudeSdk();
  const client = new Anthropic({ apiKey: key, maxRetries: 1 });
  const system = msgs.filter((q) => q.role === 'system').map((q) => q.content).join('\n\n');
  const messages = msgs.filter((q) => q.role !== 'system').map((q) => ({
    role: q.role,
    content: q.images?.length ? [...q.images.map((u) => {
      const [, type, data] = /^data:([^;]+);base64,(.*)$/s.exec(u);
      return { type: 'image', source: { type: 'base64', media_type: type, data } };
    }), { type: 'text', text: q.content }] : q.content,
  }));
  try {
    // If a safety check declines the request, Anthropic retries it on a fallback model.
    const stream = client.beta.messages.stream({
      model: x.model, max_tokens: 128000, system: system || undefined, messages,
      thinking: { type: 'adaptive', display: 'summarized' }, ...(effort ? { output_config: { effort } } : {}),
      betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    }, { signal });
    for await (const ev of stream) {
      if (ev.type !== 'content_block_delta') { yield {}; continue; }
      if (ev.delta.type === 'text_delta') yield { text: ev.delta.text };
      else if (ev.delta.type === 'thinking_delta' && ev.delta.thinking) yield { think: ev.delta.thinking };
    }
    const final = await stream.finalMessage();
    const u = final.usage;
    yield { used: { in: u.input_tokens + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0), out: u.output_tokens } };
    if (final.stop_reason === 'refusal') throw new ProviderError('refused', 'Claude declined this request.');
    if (final.stop_reason === 'max_tokens') yield { cut: true };
  } catch (e) {
    if (signal.aborted || e instanceof ProviderError) throw e;
    throw anthropicProblem(e);
  }
}

const IDLE_MS = 90e3;
const PLAN_IDLE_MS = 300e3; // plan models may think for minutes without sending anything, and so may others while they build

/** The level this model has that comes closest to the one asked for, the higher one when two are as close. */
function effortFor(x, effort) {
  const at = (e) => LEVELS.indexOf(e);
  return effort && [...x.efforts].sort((a, b) => Math.abs(at(a) - at(effort)) - Math.abs(at(b) - at(effort)) || at(b) - at(a))[0];
}

/** Runs one model. onText/onThink get pieces as they arrive. Returns the full text. */
export async function runOne(userId, x, msgs, { effort, signal, onText, onThink, onCost, onUse, onServed, onCut, backups, startMs, patient } = {}) {
  if (isPaid(x) && overLimit(userId)) throw new ProviderError('spent', limitText(userId));
  const idle = new AbortController();
  const wait = x.plan || (patient && isPaid(x)) ? PLAN_IDLE_MS : patient ? 2 * IDLE_MS : IDLE_MS;
  let timer = setTimeout(() => idle.abort(), (x.open && startMs) || wait);
  const both = signal ? AbortSignal.any([signal, idle.signal]) : idle.signal;
  let text = '';
  let thought = '';
  let used;
  let cost;
  try {
    countUse(userId, x.provider);
    const key = x.plan ? userId : x.local || x.open ? undefined : keyFor(userId, x.provider);
    const stream = { anthropic: claudeStream, chatgpt: chatgptStream, claudeplan: claudePlanStream }[x.provider] || openaiStream;
    const gen = stream(x, key, msgs, effortFor(x, effort), both, { userId, backups });
    for await (const p of gen) {
      clearTimeout(timer);
      timer = setTimeout(() => idle.abort(), wait);
      if (p.used) used = p.used;
      if (p.cost) cost = p.cost;
      if (p.cut) onCut?.();
      if (p.served) { const by = backups.find((b) => p.served.startsWith(b.model.replace(/:free$/, ''))); if (by) onServed?.(by); }
      if (p.think) { thought += p.think; onThink?.(p.think); }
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
    if (cost !== undefined || (isPaid(x) && (used || text || thought))) {
      const price = cost ?? worthOf(x, used || { in: tokensOf(msgs), out: tokens(text + thought) });
      addSpend(userId, x.provider, price, cost === undefined);
      onCost?.(price);
    }
  }
}

const why = { limit: 'hit its limit', credit: 'has no credit left', auth: "didn't accept its key", down: 'is not responding', toolong: "couldn't fit this message", bad: 'returned an error', refused: 'declined', signin: 'needs you to sign in again', noplan: "isn't part of your plan", spent: 'is paid and your spending limit is reached' };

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
      const backups = x.provider === 'openrouter' && x.free ? candidates.slice(i + 1).filter((y) => y.provider === 'openrouter' && y.free).slice(0, 2) : undefined;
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

/** Who can answer now, best first: the free ones. `plans` adds plans the user already pays for, `paid` what costs money per question. */
export function available(models, { vision = false, plans = false, paid = false } = {}) {
  return models.filter((x) => x.ready && (x.free || (plans && x.plan) || (paid && isPaid(x) && !x.spent)) && !x.waitUntil && (!vision || x.vision)).sort((a, b) => b.rank - a.rank);
}

/** Who may do a small job about a message: the service that answered it, with its cheapest model first. */
export async function forSmallJobs(userId, answeredId) {
  const ready = (await modelsFor(userId)).filter((x) => x.ready && !x.waitUntil && !x.spent);
  const by = ready.find((x) => x.id === answeredId);
  if (!by || ['ollama', 'openrouter'].includes(by.provider)) return by ? [by] : [];
  return [...ready.filter((x) => x.provider === by.provider && x.free === by.free).sort((a, b) => a.rank - b.rank).slice(0, 1), by];
}
