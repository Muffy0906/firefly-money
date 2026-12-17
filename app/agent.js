// Optional AI agent access, run inside nginx (njs). Loaded by default.conf.template, but it does nothing until
// Settings → AI agents is switched on: while it's off, /agent/* answers 404 and no agent token is looked at.
//
// Agents connect with their own tokens, never the Firefly token (which stays on this server) and never your
// sign-in. A token is shown once when it's made, only its hash is kept, and it can be revoked any time. It is
// either read-only or read-write. Two doors: /agent/mcp (an MCP server, for Claude and other MCP clients) and
// /agent/api/v1/ (the same allowed resources as plain HTTP). app/agent-core.js has the tools themselves.
// Changing FIREFLY_TOKEN makes every agent token stop working. (Tokens are random, so only their hash is kept, keyed with that.)
//
// Saved in MONEY_DATA (default /data): agent.json (on/off and the tokens' hashes) and agent-log.json (the last
// 100 changes an agent made: which tool, which kind of item, and whether Firefly accepted it; never amounts or
// descriptions). Every accepted change also bumps a counter that /api/ answers send as X-Money-Agent, so the
// app clears what it saved and shows the new numbers (core/api.ts).
//
// njs supports less JavaScript than a browser: no for…of, and no await inside a call's arguments.
import nodeCrypto from 'crypto';
import fs from 'fs';
import core from 'agent-core.js';

const FF = '/__firefly/api/v1';     // the internal location that forwards to Firefly with its token
const PREFIX = 'mfa_', MAX_TOKENS = 10, LOG_KEEP = 100, WRITES_PER_MIN = 30;
const BOOT = Math.floor(Date.now() / 1000).toString(36);

const env = k => process.env[k] || '';
const now = () => Math.floor(Date.now() / 1000);
const mac = (key, s) => nodeCrypto.createHmac('sha256', key).update(s).digest('base64url');
const dir = () => (env('MONEY_DATA') || '/data').replace(/\/+$/, '');
const dict = () => ngx.shared.money_agent;
const rate = () => ngx.shared.money_agent_rate;
const hashKey = () => mac(env('FIREFLY_TOKEN'), 'money-agent');
// njs has no crypto.randomBytes: the random numbers come from the Web Crypto global (crypto.getRandomValues)
function randomBytes(n) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return Buffer.from(a);
}
const hashOf = t => mac(hashKey(), t);
function same(a, b) {
  const x = mac('money-compare', a), y = mac('money-compare', b);
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return d === 0;
}

function readJson(name, fallback) {
  try { const v = JSON.parse(fs.readFileSync(dir() + '/' + name, 'utf8')); return v && typeof v === 'object' ? v : fallback; }
  catch (e) { return fallback; }
}
// Whole file at once through a temporary name, so a crash never leaves half a file. False when the folder can't be written.
function writeJson(name, v) {
  try {
    try { fs.mkdirSync(dir(), { recursive: true }); } catch (e) { /* exists, or not allowed */ }
    fs.writeFileSync(dir() + '/' + name + '.tmp', JSON.stringify(v));
    fs.renameSync(dir() + '/' + name + '.tmp', dir() + '/' + name);
    return true;
  } catch (e) { return false; }
}
// Read on every request, so every nginx worker sees a change the moment it's saved
function state() {
  const s = readJson('agent.json', {});
  return { enabled: s.enabled === true && !!env('DASH_PASSWORD'), tokens: Array.isArray(s.tokens) ? s.tokens : [] };
}
const save = s => writeJson('agent.json', { enabled: s.enabled, tokens: s.tokens });

// $money_agent: changes by agents since this server started, sent to the app as X-Money-Agent (no header while it is 0)
function changes() {
  const n = dict().get('changes') || 0;
  return n ? BOOT + '.' + n : '';
}
function log(entry) {
  const list = readJson('agent-log.json', []);
  const out = (Array.isArray(list) ? list : []).concat([entry]).slice(-LOG_KEEP);
  writeJson('agent-log.json', out);
}

function bearer(r) {
  const m = /^Bearer\s+(mfa_[A-Za-z0-9_-]{20,80})\s*$/.exec(r.headersIn.Authorization || '');
  return m ? m[1] : '';
}
// The token's record, or null. Every stored hash is compared, so the time doesn't say which one nearly matched.
function who(r, s) {
  const t = bearer(r);
  if (!t) return null;
  const h = hashOf(t);
  let found = null;
  s.tokens.forEach(k => { if (same(h, String(k.hash || ''))) found = k; });
  if (found) dict().set('u:' + found.id, now());
  return found;
}
function say(r, status, body, type) {
  r.headersOut['Content-Type'] = type || 'application/json';
  r.headersOut['Cache-Control'] = 'no-store';
  r.headersOut['X-Content-Type-Options'] = 'nosniff';
  return r.return(status, typeof body === 'string' ? body : JSON.stringify(body));
}
// Returns the token's record, or answers the request itself (404 when off, 401 without a good token) and returns null
function gate(r) {
  const s = state();
  if (!s.enabled) { say(r, 404, { error: 'Not found' }); return null; }
  const k = who(r, s);
  if (!k) { r.headersOut['WWW-Authenticate'] = 'Bearer realm="money"'; say(r, 401, { error: 'Send an agent token: Authorization: Bearer mfa_…' }); return null; }
  return k;
}

async function ff(r, method, path, args, body) {
  const res = await r.subrequest(FF + path, { method, args: args || '', body: body === undefined ? '' : JSON.stringify(body) });
  let data = null;
  try { data = JSON.parse(res.responseText || 'null'); } catch (e) { /* not JSON */ }
  return { status: res.status, data };
}
// Real changes are limited per token, whatever the address: a runaway agent can't write more than WRITES_PER_MIN a minute
function tooMany(k) {
  const key = 'w:' + k.id + ':' + Math.floor(now() / 60);
  return rate().incr(key, 1, 0) > WRITES_PER_MIN;
}
// Called once Firefly has answered a change: log it, and tell the app to fetch its numbers again
function recorder(k) {
  return e => {
    if (e.ok) dict().incr('changes', 1, 0);
    log({ t: now(), who: k.name, tool: e.tool, what: e.what, ok: e.ok, status: e.status });
  };
}

// POST /agent/mcp: MCP over HTTP, one JSON-RPC message (or a batch) per request, answered as JSON. No sessions, no streaming.
async function mcp(r) {
  const k = gate(r);
  if (!k) return;
  if (r.method !== 'POST') { r.headersOut.Allow = 'POST'; return say(r, 405, { error: 'POST JSON-RPC messages here' }); }
  let msg;
  try { msg = JSON.parse(r.requestText || ''); } catch (e) { return say(r, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Not JSON' } }); }
  const rec = recorder(k);
  const ctx = {
    scope: k.scope === 'write' ? 'write' : 'read',
    ff: (method, path, args, body) => {
      if (method !== 'GET' && tooMany(k)) return Promise.resolve({ status: 429, data: { message: 'Too many changes this minute (' + WRITES_PER_MIN + ' at most). Wait a minute.' } });
      return ff(r, method, path, args, body);
    },
    wrote: rec,
  };
  if (Array.isArray(msg)) {
    const out = [];
    for (let i = 0; i < msg.length && i < 20; i++) { const a = await core.rpc(msg[i], ctx); if (a) out.push(a); }
    return out.length ? say(r, 200, out) : say(r, 202, '');
  }
  const a = await core.rpc(msg, ctx);
  return a ? say(r, 200, a) : say(r, 202, '');
}

// /agent/api/v1/<resource>...: the same allowed resources as plain HTTP, answered as Firefly III answers
async function rest(r) {
  const k = gate(r);
  if (!k) return;
  const m = /^\/agent\/api\/v1\/?([^?]*)/.exec(r.uri), p = core.restPath(r.method, m ? m[1] : '', k.scope === 'write' ? 'write' : 'read');
  if (p.error) return say(r, p.status || 404, { error: p.error });
  if (p.write && tooMany(k)) return say(r, 429, { error: 'Too many changes this minute (' + WRITES_PER_MIN + ' at most).' });
  let body;
  if (r.method !== 'GET' && r.method !== 'DELETE') {
    try { body = JSON.parse(r.requestText || 'null'); } catch (e) { return say(r, 400, { error: 'Send JSON' }); }
  }
  const args = (r.variables.args || '').replace(/[^\x21-\x7e]/g, '');
  try {
    const res = await ff(r, r.method, p.path, args, body);
    if (p.write) {
      const good = res.status >= 200 && res.status < 300, kind = p.path.split('/')[1];
      recorder(k)({ tool: 'rest', what: r.method + ' ' + kind, ok: good, status: res.status });
    }
    return say(r, res.status, res.data === null ? '' : res.data);
  } catch (e) { return say(r, 502, { error: 'Couldn’t reach Firefly: ' + e.message }); }
}

// ---- The switch and the tokens, for the signed-in app (nginx checks the session) ----
const clean = (s, n) => String(s || '').replace(/[\x00-\x1f<>"'`&]/g, '').trim().slice(0, n);
const view = s => ({
  enabled: s.enabled,
  tokens: s.tokens.map(k => ({ id: k.id, name: k.name, scope: k.scope, created: k.created, used: dict().get('u:' + k.id) || 0 })),
  log: readJson('agent-log.json', []).slice(-30).reverse(),
  writesPerMinute: WRITES_PER_MIN,
});
// GET the state. POST {enabled} switches it, {create: {name, scope}} makes a token (returned once), {revoke: id} removes one, {clearLog: true}.
function admin(r) {
  try { return adminDo(r); }
  catch (e) { r.headersOut['Content-Type'] = 'application/json'; return r.return(500, JSON.stringify({ error: 'Agent settings failed: ' + (e && e.message || e) })); }
}
function adminDo(r) {
  r.headersOut['Cache-Control'] = 'no-store';
  r.headersOut['Content-Type'] = 'application/json';
  if (r.method === 'GET') return r.return(200, JSON.stringify(view(state())));
  if (r.method !== 'POST') return r.return(405);
  let b = {};
  try { b = JSON.parse(r.requestText || '{}') || {}; } catch (e) { return r.return(400); }
  if (!env('DASH_PASSWORD')) return r.return(409, JSON.stringify({ error: 'Set DASH_PASSWORD first.' }));
  const s = state();
  let secret = '';
  if (typeof b.enabled === 'boolean') s.enabled = b.enabled;
  if (b.create && typeof b.create === 'object') {
    if (s.tokens.length >= MAX_TOKENS) return r.return(409, JSON.stringify({ error: 'At most ' + MAX_TOKENS + ' tokens: remove one first.' }));
    const id = randomBytes(6).toString('hex'), t = PREFIX + randomBytes(30).toString('base64url');
    s.tokens.push({ id, name: clean(b.create.name, 40) || 'Agent', scope: b.create.scope === 'write' ? 'write' : 'read', created: now(), hash: hashOf(t) });
    secret = t;
  }
  if (typeof b.revoke === 'string') s.tokens = s.tokens.filter(k => k.id !== b.revoke);
  if (b.clearLog === true) writeJson('agent-log.json', []);
  if (!save(s)) return r.return(500, JSON.stringify({ error: 'Money can’t write to ' + dir() + '. Mount a volume there.' }));
  const out = view(state());
  if (secret) out.secret = secret;
  return r.return(200, JSON.stringify(out));
}

export default { mcp, rest, admin, changes };
