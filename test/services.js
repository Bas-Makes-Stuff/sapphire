// TEST ONLY: stand-ins for ChatGPT sign-in and Claude Code, so tests never use a real plan.
import crypto from 'node:crypto';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { CHATGPT, CLAUDE } from '../server/plans.js';

const hash = (v) => crypto.createHash('sha256').update(v).digest('base64url');
const id = () => crypto.randomUUID();

export async function startChatGPT() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256' };
  const s = { grants: new Map(), access: new Set(), refresh: new Set(), asked: [], authorize: [], refreshes: 0, revoked: 0, limit: false, scope: 'openid chatgpt.tokens.use.direct', badNonce: false, expires: 3600 };
  const issue = (client, nonce) => {
    const part = (x) => Buffer.from(JSON.stringify(x)).toString('base64url');
    const text = `${part({ alg: 'RS256', kid: 'k1' })}.${part({ iss: CHATGPT.auth, aud: client, sub: 'user-1', email: 'plan@example.com', nonce, exp: Date.now() / 1000 + 600 })}`;
    const access = `access-${id()}`; const refresh = `refresh-${id()}`;
    s.access.add(access); s.refresh.add(refresh);
    return { access_token: access, refresh_token: refresh, expires_in: s.expires, scope: s.scope, id_token: `${text}.${crypto.sign('sha256', Buffer.from(text), privateKey).toString('base64url')}` };
  };
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const url = new URL(req.url, 'http://x');
    const json = (status, j) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
    const body = /json/.test(req.headers['content-type'] || '') ? JSON.parse(raw || '{}') : Object.fromEntries(new URLSearchParams(raw));
    const bearer = (req.headers.authorization || '').replace('Bearer ', '');
    const at = `${req.method} ${url.pathname}`;
    if (at === 'GET /api/accounts/authorize') {
      const q = Object.fromEntries(url.searchParams);
      s.authorize.push(q);
      const client = q.client_id === 'dynamic_agent_client' ? 'oaiapp_test' : q.client_id;
      const code = id();
      s.grants.set(code, { q, client });
      res.writeHead(302, { Location: `${q.redirect_uri}?${new URLSearchParams({ code, state: q.state, client_id: client })}` });
      return res.end();
    }
    if (at === 'POST /api/accounts/oauth/token') {
      if (body.resource !== 'https://api.openai.com/v1') return json(400, { error: 'invalid_target' });
      if (body.grant_type === 'refresh_token') {
        s.refreshes++;
        if (!s.refresh.delete(body.refresh_token)) return json(400, { error: 'refresh_token_reused' });
        s.expires = 3600;
        return json(200, issue(body.client_id));
      }
      const g = s.grants.get(body.code);
      if (!g || hash(body.code_verifier) !== g.q.code_challenge || body.client_id !== g.client || body.redirect_uri !== g.q.redirect_uri) return json(400, { error: 'invalid_grant' });
      return json(200, issue(g.client, s.badNonce ? 'wrong' : g.q.nonce));
    }
    if (at === 'GET /.well-known/jwks.json') return json(200, { keys: [jwk] });
    if (at === 'GET /.well-known/openid-configuration') return json(200, { revocation_endpoint: `${CHATGPT.auth}/revoke` });
    if (at === 'POST /revoke') { s.revoked += s.refresh.delete(body.token) ? 1 : 0; return json(200, {}); }
    if (!s.access.has(bearer)) return json(401, { error: { code: 'subscription_sharing_invalid_user' } });
    if (at === 'GET /v1/models') return json(200, { models: [{ slug: 'gpt-6.3-astra', display_name: 'GPT-6.3 Astra', visibility: 'list' }, { slug: 'secret', visibility: 'hide' }] });
    if (at === 'POST /v1/responses') {
      s.asked.push(body);
      if (s.limit) return json(429, { error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'limit' } });
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      for (const e of [{ type: 'response.reasoning_summary_text.delta', delta: 'Hm. ' }, { type: 'response.output_text.delta', delta: 'Answer from ' }, { type: 'response.output_text.delta', delta: 'the ChatGPT plan.' }, { type: 'response.completed' }]) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
      return res.end();
    }
    return json(404, {});
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  CHATGPT.auth = `http://127.0.0.1:${server.address().port}`;
  CHATGPT.api = `${CHATGPT.auth}/v1`;
  return { server, state: s };
}

/** state: ready | signedout | key | limit. What the program received is written to `log`. */
export function useFakeClaude(state, log) {
  CLAUDE.command = [process.env.FAKE_NODE || process.execPath, fileURLToPath(new URL('fake-claude.js', import.meta.url))];
  process.env.FAKE_STATE = state;
  process.env.FAKE_LOG = log;
}
