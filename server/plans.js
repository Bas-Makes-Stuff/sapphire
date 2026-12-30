import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { DATA_DIR, encrypt, decrypt, getSetup, saveSetup } from './config.js';
import { get, run } from './db.js';
import { HttpError, ProviderError } from './errors.js';

/* Using a ChatGPT or Claude plan the user already pays for.
   ChatGPT: OpenAI's own "Sign in with ChatGPT" for locally run apps
            https://developers.openai.com/siwc/token-sharing-open-source
   Claude:  Anthropic doesn't let apps offer a Claude login, so Sapphire never does. It runs the
            unmodified Claude Code program that the user installed and signed in to themselves.
            https://code.claude.com/docs/en/legal-and-compliance */

const b64u = (b) => Buffer.from(b).toString('base64url');

function readRow(userId, provider) {
  const r = get('SELECT blob FROM keys WHERE user_id=? AND provider=?', userId, provider);
  return r && JSON.parse(decrypt(r.blob, `${userId}:${provider}`));
}
const saveRow = (userId, provider, data, hint) =>
  run('INSERT OR REPLACE INTO keys VALUES(?,?,?,?)', userId, provider, encrypt(JSON.stringify(data), `${userId}:${provider}`), hint);
const dropRow = (userId, provider) => run('DELETE FROM keys WHERE user_id=? AND provider=?', userId, provider);

/** Yields the JSON of each `data:` line of a server-sent event stream, and {} for a sign of life. */
export async function* sse(body) {
  const dec = new TextDecoder();
  let buf = '';
  for await (const chunk of body) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line.startsWith(':')) yield {}; // a comment, which only says that the service is still busy
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') return;
      try { yield JSON.parse(data); } catch { /* not JSON */ }
    }
  }
}

/* ---------- ChatGPT plan ---------- */

export const CHATGPT = { auth: 'https://auth.openai.com', api: 'https://api.openai.com/v1' };
const PLAN_SCOPE = 'chatgpt.tokens.use.direct';
const SCOPES = `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`;
const RESOURCE = 'https://api.openai.com/v1';
const flows = new Map();

/** Starts a sign-in in the normal browser. `other` registers a different ChatGPT account. */
export function chatgptStart(userId, port, other) {
  for (const [k, f] of flows) if (f.expires < Date.now()) flows.delete(k);
  // An opaque id for this computer, as OpenAI asks. It says nothing about the user.
  if (!getSetup().chatgptHost) saveSetup({ chatgptHost: `urn:uuid:${crypto.randomUUID()}` });
  const known = other ? undefined : readRow(userId, 'chatgpt-client');
  const state = b64u(crypto.randomBytes(24));
  const flow = b64u(crypto.randomBytes(24));
  const verifier = b64u(crypto.randomBytes(32));
  const nonce = b64u(crypto.randomBytes(16));
  const redirect = `http://127.0.0.1:${port}/auth/chatgpt/callback`;
  flows.set(state, { kind: 'chatgpt', flow, userId, verifier, nonce, redirect, known, expires: Date.now() + 10 * 60e3 });
  const url = `${CHATGPT.auth}/api/accounts/authorize?${new URLSearchParams({
    client_id: known?.clientId || 'dynamic_agent_client', ...(known ? {} : { agent_name_hint: 'Sapphire' }),
    ext_agent_host_id: getSetup().chatgptHost, response_type: 'code', redirect_uri: redirect, scope: SCOPES, resource: RESOURCE,
    state, nonce, code_challenge_method: 'S256', code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
  })}`;
  return { url, flow };
}

async function tokenCall(body) {
  let res;
  try {
    res = await fetch(`${CHATGPT.auth}/api/accounts/oauth/token`, { method: 'POST', body: new URLSearchParams(body), signal: AbortSignal.timeout(20e3) });
  } catch { throw new ProviderError('down', "Couldn't reach ChatGPT."); }
  return { ok: res.ok, status: res.status, json: await res.json().catch(() => ({})) };
}

async function checkIdToken(token, clientId, nonce) {
  const [h, p, sig] = String(token || '').split('.');
  const read = (x) => JSON.parse(Buffer.from(x, 'base64url').toString());
  const head = read(h);
  const how = { RS256: {}, ES256: { dsaEncoding: 'ieee-p1363' } }[head.alg];
  if (!how) throw new Error('unexpected signature type');
  const { keys } = await (await fetch(`${CHATGPT.auth}/.well-known/jwks.json`, { signal: AbortSignal.timeout(15e3) })).json();
  const jwk = keys.find((k) => k.kid === head.kid);
  if (!jwk || !crypto.verify('sha256', Buffer.from(`${h}.${p}`), { key: crypto.createPublicKey({ key: jwk, format: 'jwk' }), ...how }, Buffer.from(sig, 'base64url'))) throw new Error('bad signature');
  const c = read(p);
  if (c.iss !== CHATGPT.auth || ![c.aud].flat().includes(clientId) || !(c.exp * 1000 > Date.now()) || c.nonce !== nonce || !c.sub) throw new Error('bad claims');
  return c;
}

const pack = (tok, clientId, old) => ({
  clientId, access: tok.access_token, refresh: tok.refresh_token || old?.refresh, expires: Date.now() + (Number(tok.expires_in) || 3600) * 1000,
});

export async function chatgptCallback(params) {
  const f = flows.get(params.get('state'));
  if (!f || f.kind !== 'chatgpt' || f.expires < Date.now() || f.used) throw new HttpError(400, 'This sign-in link has expired. Start again in Sapphire.');
  f.used = true;
  const fail = (status, message) => { f.error = message; throw new HttpError(status, message); };
  if (params.get('error') || !params.get('code')) fail(400, 'ChatGPT sign-in was cancelled.');
  const given = params.get('client_id');
  const clientId = f.known?.clientId || given;
  if (!clientId || clientId === 'dynamic_agent_client' || (given && given !== clientId)) fail(400, "ChatGPT didn't finish registering Sapphire. Try again.");
  let tok;
  try {
    tok = await tokenCall({ grant_type: 'authorization_code', client_id: clientId, code: params.get('code'), code_verifier: f.verifier, redirect_uri: f.redirect, resource: RESOURCE });
  } catch (e) { fail(502, e.message); }
  if (!tok.ok || !tok.json.access_token) fail(502, 'ChatGPT refused the sign-in. Try again.');
  let who;
  try { who = await checkIdToken(tok.json.id_token, clientId, f.nonce); } catch { fail(400, "ChatGPT's answer could not be verified."); }
  if (f.known && f.known.sub !== who.sub) fail(409, 'That is a different ChatGPT account. Choose "Use another account" in Sapphire.');
  saveRow(f.userId, 'chatgpt-client', { clientId, sub: who.sub }, '');
  if (!String(tok.json.scope || '').split(' ').includes(PLAN_SCOPE)) fail(403, "You signed in, but didn't allow Sapphire to use your plan. Connect again and allow it.");
  saveRow(f.userId, 'chatgpt', pack(tok.json, clientId), String(who.email || 'your account').slice(0, 120));
  f.done = true;
}

/** Tells the waiting window how a sign-in in the browser is going. */
export function pollFlow(userId, flow) {
  for (const [state, f] of flows) {
    if (f.flow !== flow || f.userId !== userId) continue;
    if (f.error) { flows.delete(state); throw new HttpError(400, f.error); }
    if (f.expires < Date.now()) break;
    if (!f.done) return { waiting: true };
    flows.delete(state);
    return { connected: true };
  }
  throw new HttpError(400, 'The sign-in timed out. Try again.');
}

/* ---------- OpenRouter ----------
   Its official sign-in for apps (OAuth with PKCE): the user approves Sapphire in the browser and
   OpenRouter hands over a key for their own account. https://openrouter.ai/docs/guides/overview/auth/oauth */

export const OPENROUTER = { site: 'https://openrouter.ai' };

export function openrouterStart(userId, port) {
  for (const [k, f] of flows) if (f.expires < Date.now()) flows.delete(k);
  const state = b64u(crypto.randomBytes(24));
  const flow = b64u(crypto.randomBytes(24));
  const verifier = b64u(crypto.randomBytes(32));
  flows.set(state, { kind: 'openrouter', flow, userId, verifier, expires: Date.now() + 10 * 60e3 });
  const url = `${OPENROUTER.site}/auth?${new URLSearchParams({
    callback_url: `http://localhost:${port}/auth/openrouter/callback`, code_challenge_method: 'S256',
    code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), state, key_label: 'Sapphire',
  })}`;
  return { url, flow };
}

export async function openrouterCallback(params) {
  const f = flows.get(params.get('state'));
  if (!f || f.kind !== 'openrouter' || f.expires < Date.now() || f.used) throw new HttpError(400, 'This sign-in link has expired. Start again in Sapphire.');
  f.used = true;
  const fail = (status, message) => { f.error = message; throw new HttpError(status, message); };
  if (!params.get('code')) fail(400, 'OpenRouter sign-in was cancelled.');
  let key;
  try {
    const res = await fetch(`${OPENROUTER.site}/api/v1/auth/keys`, {
      method: 'POST', signal: AbortSignal.timeout(20e3), headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: params.get('code'), code_verifier: f.verifier, code_challenge_method: 'S256' }),
    });
    key = res.ok && (await res.json()).key;
  } catch { fail(502, "Couldn't reach OpenRouter. Try again."); }
  if (typeof key !== 'string' || !/^[\x21-\x7e]{8,500}$/.test(key)) fail(502, 'OpenRouter refused the sign-in. Try again.');
  run('INSERT OR REPLACE INTO keys VALUES(?,?,?,?)', f.userId, 'openrouter', encrypt(key, `${f.userId}:openrouter`), key.slice(-4));
  f.done = true;
}

const DEAD = ['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused'];
const refreshing = new Map(); // one refresh at a time, because each refresh token works once

async function chatgptToken(userId) {
  const t = readRow(userId, 'chatgpt');
  if (!t) throw new ProviderError('signin', 'Connect your ChatGPT plan in Settings > AI models.');
  if (t.expires - Date.now() > 3 * 60e3) return t.access;
  if (!refreshing.has(userId)) {
    refreshing.set(userId, (async () => {
      const r = await tokenCall({ grant_type: 'refresh_token', client_id: t.clientId, refresh_token: t.refresh, resource: RESOURCE });
      if (!r.ok || !r.json.access_token) {
        const code = typeof r.json.error === 'string' ? r.json.error : r.json.error?.code;
        if (!DEAD.includes(code)) throw new ProviderError('down', "ChatGPT sign-in couldn't be renewed right now.");
        dropRow(userId, 'chatgpt');
        throw new ProviderError('signin', 'Your ChatGPT sign-in has ended. Connect it again in Settings > AI models.');
      }
      const next = pack(r.json, t.clientId, t);
      // Skip saving if the user disconnected in the meantime.
      run('UPDATE keys SET blob=? WHERE user_id=? AND provider=?', encrypt(JSON.stringify(next), `${userId}:chatgpt`), userId, 'chatgpt');
      return next.access;
    })().finally(() => refreshing.delete(userId)));
  }
  return refreshing.get(userId);
}

/** Forgets the sign-in here and ends it at OpenAI. Returns false if OpenAI didn't confirm. */
export async function chatgptDisconnect(userId) {
  await refreshing.get(userId)?.catch(() => {});
  const t = readRow(userId, 'chatgpt');
  dropRow(userId, 'chatgpt');
  if (!t?.refresh) return true;
  try {
    const d = await (await fetch(`${CHATGPT.auth}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(8e3) })).json();
    if (!String(d.revocation_endpoint).startsWith(`${CHATGPT.auth}/`)) return false;
    return (await fetch(d.revocation_endpoint, { method: 'POST', signal: AbortSignal.timeout(8e3), body: new URLSearchParams({ token: t.refresh, token_type_hint: 'refresh_token', client_id: t.clientId }) })).ok;
  } catch { return false; }
}

function chatgptProblem(status, e = {}, detail = '') {
  const code = String(e.code || '');
  const msg = String(e.message || detail || '').slice(0, 240);
  if (code === 'subscription_sharing_usage_limit_exceeded' || status === 429) return new ProviderError('limit', "You've reached a limit on your ChatGPT plan, or on the share of it Sapphire may use.", 10 * 60e3);
  if (code === 'subscription_sharing_user_not_eligible') return new ProviderError('noplan', "This ChatGPT account can't share its plan with apps. That needs Plus or Pro.");
  if (code === 'subscription_sharing_invalid_user' || status === 401) return new ProviderError('signin', "ChatGPT didn't accept the sign-in. Connect it again in Settings > AI models.");
  if (status === 403) return new ProviderError('noplan', msg || "ChatGPT doesn't allow this for your account or country.");
  if (status >= 500) return new ProviderError('down', 'ChatGPT is having problems.');
  if (/context|too long|too large/i.test(msg)) return new ProviderError('toolong', msg);
  return new ProviderError('bad', msg || 'ChatGPT returned an error.');
}

/** The models this ChatGPT account may use, in OpenAI's own order. */
export async function chatgptModels(userId) {
  const res = await fetch(`${CHATGPT.api}/models`, { headers: { Authorization: `Bearer ${await chatgptToken(userId)}` }, signal: AbortSignal.timeout(12e3) });
  if (!res.ok) throw chatgptProblem(res.status);
  return ((await res.json()).models || []).filter((x) => x.visibility === 'list' && x.slug).map((x) => ({ model: x.slug, name: x.display_name || x.slug }));
}

export async function* chatgptStream(x, userId, msgs, effort, signal) {
  const token = await chatgptToken(userId);
  const body = {
    model: x.model, store: false, stream: true,
    instructions: msgs.filter((q) => q.role === 'system').map((q) => q.content).join('\n\n') || undefined,
    input: msgs.filter((q) => q.role !== 'system').map((q) => ({
      role: q.role,
      content: q.role === 'assistant' ? [{ type: 'output_text', text: q.content }] : [{ type: 'input_text', text: q.content }, ...(q.images || []).map((u) => ({ type: 'input_image', image_url: u }))],
    })),
    reasoning: { summary: 'auto', ...(effort ? { effort } : {}) },
  };
  let res;
  for (;;) {
    try {
      res = await fetch(`${CHATGPT.api}/responses`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    } catch (e) {
      if (signal.aborted) throw e;
      throw new ProviderError('down', "Couldn't reach ChatGPT.");
    }
    if (res.ok) break;
    const j = await res.json().catch(() => ({}));
    // Some models don't take a thinking level. Ask once more without it.
    if (res.status === 400 && body.reasoning && /^reasoning/.test(j.error?.param || '')) { delete body.reasoning; continue; }
    throw chatgptProblem(res.status, j.error, typeof j.detail === 'string' ? j.detail : '');
  }
  for await (const ev of sse(res.body)) {
    if (ev.type === 'response.output_text.delta') yield { text: ev.delta };
    else if (ev.type === 'response.reasoning_summary_text.delta') yield { think: ev.delta };
    else if (ev.type === 'response.completed') return;
    else if (ev.type === 'response.failed') throw chatgptProblem(500, ev.response?.error);
    else if (ev.type === 'response.incomplete') throw new ProviderError('down', 'ChatGPT stopped before the answer was finished.');
    else if (ev.type === 'error') throw chatgptProblem(500, ev.error || ev);
    else yield {};
  }
  throw new ProviderError('down', 'The connection to ChatGPT broke.');
}

/* ---------- Claude plan ---------- */

export const CLAUDE = { command: null }; // tests put a stand-in program here

function findClaude() {
  if (CLAUDE.command) return CLAUDE.command;
  const win = process.platform === 'win32';
  const dirs = [
    ...(process.env.PATH || process.env.Path || '').split(path.delimiter), path.join(os.homedir(), '.local', 'bin'),
    ...(win ? [path.join(process.env.LOCALAPPDATA || os.homedir(), 'Microsoft', 'WinGet', 'Links')] : ['/opt/homebrew/bin', '/usr/local/bin']),
  ];
  const file = dirs.filter((d) => path.isAbsolute(d)).map((d) => path.join(d, win ? 'claude.exe' : 'claude')).find((f) => fs.existsSync(f));
  return file ? [file] : null;
}

const claudeDir = () => { const d = path.join(DATA_DIR, 'claude'); fs.mkdirSync(d, { recursive: true }); return d; };
// API keys in the environment would be billed per use instead of using the plan, so leave them out.
const claudeEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ANTHROPIC_|CLAUDE|ELECTRON_)/i.test(k) || k === 'CLAUDE_CONFIG_DIR'));

function start(args) {
  const cmd = findClaude();
  if (!cmd) throw new ProviderError('signin', "Claude Code isn't installed on this computer yet.");
  return spawn(cmd[0], [...cmd.slice(1), ...args], { cwd: claudeDir(), env: claudeEnv(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
}

/** Asks the installed Claude Code whether it is signed in with a plan. Never reads the login itself. */
function claudeStatus() {
  return new Promise((resolve, reject) => {
    let child;
    try { child = start(['auth', 'status']); } catch { return resolve('missing'); }
    let out = '';
    const timer = setTimeout(() => child.kill(), 20e3);
    child.stdin.end();
    child.stderr.resume();
    child.stdout.on('data', (d) => { out += d; });
    child.on('error', () => { clearTimeout(timer); resolve('missing'); });
    child.on('close', () => {
      clearTimeout(timer);
      try {
        const { authMethod } = JSON.parse(out);
        resolve(authMethod === 'claude.ai' ? 'ready' : !authMethod || authMethod === 'none' ? 'signedout' : 'key');
      } catch { reject(new HttpError(400, "Claude Code didn't answer. Update it and try again.")); }
    });
  });
}

export async function claudeConnect(userId) {
  const s = await claudeStatus();
  if (s === 'missing') throw new HttpError(400, "Claude Code isn't installed yet. Do step 1 first.");
  if (s === 'signedout') throw new HttpError(400, "Claude Code is installed, but you're not signed in yet. Do step 2, then try again.");
  if (s === 'key') throw new HttpError(400, 'Claude Code is signed in with an API key, not with your plan. Run "claude auth login" and choose your Claude account.');
  saveRow(userId, 'claudeplan', {}, 'plan');
}

function claudeProblem(kind, text) {
  const msg = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 240);
  if (kind === 'rate_limit' || /\blimit\b/i.test(msg)) return new ProviderError('limit', msg || 'Your Claude plan has reached its limit for now.', 10 * 60e3);
  if (['authentication_failed', 'oauth_org_not_allowed'].includes(kind) || /log ?in|authenticat/i.test(msg)) return new ProviderError('signin', 'Claude Code needs you to sign in again. Run "claude auth login".');
  if (kind === 'billing_error' || kind === 'account_on_hold') return new ProviderError('credit', msg || 'There is a billing problem with your Claude account.');
  if (kind === 'model_not_found') return new ProviderError('noplan', "Your Claude plan doesn't include this model.");
  if (/unknown option/i.test(msg)) return new ProviderError('bad', 'This version of Claude Code is too old. Run "claude update".');
  if (kind === 'invalid_request') return new ProviderError(/long|large|tokens/i.test(msg) ? 'toolong' : 'bad', msg || 'Claude returned an error.');
  return new ProviderError('down', msg || 'Claude Code stopped unexpectedly.');
}

export async function* claudePlanStream(x, _userId, msgs, effort, signal) {
  const system = msgs.filter((q) => q.role === 'system').map((q) => q.content).join('\n\n');
  const talk = msgs.filter((q) => q.role !== 'system');
  const last = talk.at(-1);
  const text = talk.length === 1 ? last.content
    : `<conversation>\n${talk.slice(0, -1).map((q) => `${q.role === 'user' ? 'User' : 'You'}: ${q.content}`).join('\n\n')}\n</conversation>\n\nThe user's next message, which you answer now:\n${last.content}`;
  const images = talk.flatMap((q) => q.images || []);
  const promptFile = path.join(claudeDir(), `${crypto.randomUUID()}.txt`);
  fs.writeFileSync(promptFile, system || 'Answer the user.', { mode: 0o600 });
  let child;
  const stop = () => child?.kill();
  try {
    // Text only: no tools, no files, no plugins, nothing saved.
    child = start(['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--model', x.model, ...(effort ? ['--effort', effort] : []),
      '--system-prompt-file', promptFile, '--safe-mode', '--tools', '', '--disallowedTools', 'mcp__*', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence', '--max-turns', '1',
      ...(images.length ? ['--input-format', 'stream-json'] : [])]);
    signal.addEventListener('abort', stop, { once: true });
    if (signal.aborted) stop();
    let broke;
    let err = '';
    const closed = new Promise((r) => { child.on('close', r); child.on('error', (e) => { broke = e; r(); }); });
    child.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    child.stdin.on('error', () => {});
    child.stdin.end(images.length ? `${JSON.stringify({ type: 'user', message: { role: 'user', content: [...images.map((u) => {
      const [, type, data] = /^data:([^;]+);base64,(.*)$/s.exec(u);
      return { type: 'image', source: { type: 'base64', media_type: type, data } };
    }), { type: 'text', text }] } })}\n` : text);
    let some = false;
    let kind;
    for await (const line of createInterface({ input: child.stdout })) {
      let j;
      try { j = JSON.parse(line); } catch { continue; }
      const d = j.type === 'stream_event' && j.event?.type === 'content_block_delta' ? j.event.delta : null;
      if (d?.type === 'text_delta') { some = true; yield { text: d.text }; } else if (d?.type === 'thinking_delta' && d.thinking) yield { think: d.thinking };
      else if (j.type === 'assistant' && j.error) kind = j.error;
      else if (j.type === 'result') {
        if (j.is_error || j.subtype !== 'success') throw claudeProblem(kind, j.result);
        if (!some && j.result) yield { text: j.result };
        return;
      } else yield {};
    }
    await closed;
    if (signal.aborted) throw signal.reason;
    throw claudeProblem(kind, broke?.message || err);
  } finally {
    signal.removeEventListener('abort', stop);
    stop();
    fs.rmSync(promptFile, { force: true });
  }
}
