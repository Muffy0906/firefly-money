/* Money's server: plain Node, no dependencies. It handles sign-in/out (password or passkey), the /api proxy to Firefly (session + X-Money required, token
   added, cookies stripped, session renewed), rate limits, security headers, /api/money-alive, the relays (logos, tiles, weather,
   geo, rates), Apple Pay payments (ingest.ts), filing by habit (filer.ts), page counts, and the app's static files. */
import { createServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createBrotliCompress, createGzip, gzipSync, constants as zc } from 'node:zlib';
import { extname, join, normalize, resolve } from 'node:path';
import { RateLimit } from './ratelimit.ts';
import { type Secrets, issue, readSession as readCookie, renewal, same, setCookie } from './session.ts';
import { Clients } from './client.ts';
import { Devices } from './devices.ts';
import { Passkeys } from './passkeys.ts';
import { Log } from './log.ts';
import { Relay } from './relay.ts';
import { PageCounts } from './pages.ts';
import { AutoFiler } from './filer.ts';
import { BATCH_AT_ONCE, type BatchAnswer, batchPaths, limiter } from './batch.ts';
import { type Firefly, ingest } from './ingest.ts';
import { CSP } from './csp.ts';
import { Live, SAVED } from './live.ts';
import { MAX_PHOTO, Photo } from './photo.ts';

export type Options = {
  firefly: string, token: string, password: string, staticRoot: string,
  version?: string, dataDir?: string, cacheDir?: string, fetchImpl?: typeof fetch,
  proxies?: string, log?: (line: string) => void, logAll?: boolean,      // TRUSTED_PROXIES, where log lines go, LOG_REQUESTS
  // MONEY_VERSION, MONEY_DATA, and a stand-in for fetch (tests)
};
const GZIP = new Set(['.js', '.css', '.svg', '.json', '.webmanifest', '.html', '.txt']), gz = new Map<string, { m: number, b: Buffer }>();
// The largest upload passed on to Firefly (attachments), and how many connections may be open: in all, and from one address
export const MAX_UPLOAD = 50 * 2 ** 20, MAX_CONNECTIONS = 1024, MAX_PER_ADDRESS = 256;
// A dashboard password with fewer characters than this gets a warning, in the log and in Settings → Devices
export const SHORT_PASSWORD = 12;
const BUSY = new Set([429, 502, 503, 504]), BUSY_RETRY = [200, 600, 1500];
const HERE = new URL('.', import.meta.url).pathname;
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.txt': 'text/plain' };

// A malformed %-escape in the path (e.g. /%E0%A4%A) is a bad request, not a crash
const safeDecode = (p: string) => { try { return decodeURIComponent(p); } catch { return '\0'; } };

export function createGateway(o: Options): Server {
  const secrets: Secrets = { password: o.password, token: o.token }, root = resolve(o.staticRoot);
  const signin = new RateLimit(0.1, 6), api = new RateLimit(50, 500);
  const target = new URL(o.firefly);
  const relay = new Relay(o.fetchImpl, Date.now, undefined, o.cacheDir), relayLimit = new Map<string, RateLimit>(), pages = new PageCounts(o.dataDir || '/data'), ingestLimit = new RateLimit(20 / 60, 10), pagesLimit = new RateLimit(1, 30);
  const clients = new Clients(o.proxies), devices = new Devices(o.dataDir || '/data'), passkeys = new Passkeys(o.dataDir || '/data', secrets), passkeyLimit = new RateLimit(1, 20), log = new Log(o.log, o.logAll), why = new WeakMap<ServerResponse, string>(), firefly = new WeakSet<ServerResponse>();
  for (const p of clients.invalid) log.line('TRUSTED_PROXIES: "' + p.replace(/[^\x20-\x7e]/g, '?') + '" is not an address or a range, so it was left out');
  const shortPassword = !!o.password && o.password.length < SHORT_PASSWORD;
  if (shortPassword) log.line('DASH_PASSWORD has fewer than ' + SHORT_PASSWORD + ' characters: anyone who can reach this page can try to guess it, so use a longer one');
  const read = (f: string) => readFileSync(f, 'utf8');
  const fill = (t: string) => t.replaceAll('${MONEY_VERSION}', o.version || '');
  // (the app sends batches only to a server that says it takes them)
  const indexHtml = fill(read(join(root, 'index.html'))).replaceAll('${MONEY_BATCH}', '1'), privacy = existsSync(join(root, 'privacy.html')) ? fill(read(join(root, 'privacy.html'))) : '', notFound = existsSync(join(root, '404.html')) ? read(join(root, '404.html')) : 'Not found';
  const fixed: Record<string, [string, string]> = {
    '/manifest.webmanifest': ['application/manifest+json', read(join(HERE, 'static/manifest.webmanifest'))],
    '/icon.svg': ['image/svg+xml', read(join(HERE, 'static/icon.svg'))], '/sw.js': ['application/javascript', read(join(HERE, 'static/sw.js'))],
  };
  const once: Firefly = async (method, path, query, body) => {
    const r = await (o.fetchImpl || fetch)(o.firefly.replace(/\/$/, '') + '/api/v1' + path + (query ? '?' + query : ''), { method, body: body || undefined, signal: AbortSignal.timeout(30000),
      headers: { Authorization: 'Bearer ' + o.token, Accept: 'application/vnd.api+json', 'Content-Type': 'application/json' } });
    return { status: r.status, text: await r.text(), date: r.headers.get('date') };
  };
  // A busy Firefly gets a read asked again, like the app's own reads. A change is sent once.
  const ff: Firefly = async (method, path, query, body) => {
    for (let i = 0; ; i++) {
      const r = await once(method, path, query, body);
      if (method !== 'GET' || i >= BUSY_RETRY.length || !BUSY.has(r.status)) return r;
      await new Promise(done => setTimeout(done, BUSY_RETRY[i]));
    }
  };
  const batched = limiter(BATCH_AT_ONCE), live = new Live(id => !devices.refused(id)), photo = new Photo(o.dataDir || '/data');
  const filer = new AutoFiler(ff, text => log.line(text)); filer.start();
  const send = (res: ServerResponse, code: number, headers: Record<string, string> = {}, body = '') => { res.writeHead(code, headers); res.end(body); };
  const page = { 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cross-Origin-Opener-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self), payment=(), usb=()', 'Content-Security-Policy': CSP };
  const https = (req: IncomingMessage) => req.headers['x-forwarded-proto'] === 'https';
  const ip = (req: IncomingMessage) => clients.address(req.socket.remoteAddress, req.headers['x-forwarded-for']);
  // The session in the cookie, unless that device was signed out
  const session = (req: IncomingMessage) => { const x = readCookie(secrets, req.headers.cookie); return x && !devices.refused(x.id) ? x : null; };

  const body = async (req: IncomingMessage, max: number) => (await bytes(req, max))?.toString() ?? null;
  async function bytes(req: IncomingMessage, max: number): Promise<Buffer | null> {
    let n = 0; const parts: Buffer[] = [];
    for await (const c of req) { n += (c as Buffer).length; if (n > max) return null; parts.push(c as Buffer); }
    return Buffer.concat(parts);
  }

  async function sign(req: IncomingMessage, res: ServerResponse) {
    const h = { 'Cache-Control': 'no-store' };
    if (!signin.allow(ip(req))) { why.set(res, 'too many sign-in attempts from ' + ip(req)); return send(res, 429, h); }
    if (req.method === 'DELETE') { const x = session(req); if (x) devices.signOut(x.id); }
    if (req.method === 'DELETE') return send(res, 204, { ...h, 'Set-Cookie': setCookie('', 0, https(req)) });
    if (req.method !== 'POST') return send(res, 405, h);
    const text = await body(req, 4096); if (text === null) return send(res, 413, h);
    let b: { password?: unknown, remember?: unknown } = {}; try { b = JSON.parse(text || '{}') || {}; } catch { /* wrong password below */ }
    const pw = typeof b.password === 'string' ? b.password : '';
    if (!o.password || !same(pw, o.password)) { why.set(res, 'wrong password from ' + ip(req)); return send(res, 401, { ...h, 'X-Dash-Auth': 'required' }); }
    letIn(req, res, !!b.remember);
  }
  function letIn(req: IncomingMessage, res: ServerResponse, keep: boolean) {
    // Signing in again on a device that still has a session keeps its place in the list
    const set = issue(secrets, keep, https(req), undefined, session(req)?.id), x = readCookie(secrets, set.split(';')[0]);
    if (x) devices.seen(x.id, x.exp, req.headers['user-agent']);
    send(res, 204, { 'Cache-Control': 'no-store', 'Set-Cookie': set });
  }
  const fields = (text: string): Record<string, unknown> => { try { return Object(JSON.parse(text || '{}')); } catch { return {}; } };

  /* Signing in with a passkey. GET ?at=<this address> answers a challenge when one was set up there (and {} when not), POST brings it
     back signed. It has a limit of its own: nobody can guess a signature, so someone guessing passwords doesn't lock this out. */
  async function passkeySign(req: IncomingMessage, res: ServerResponse, url: URL) {
    const h = { 'Cache-Control': 'no-store', 'Content-Type': 'application/json' };
    if (!passkeyLimit.allow(ip(req))) return send(res, 429, h);
    if (req.method === 'GET') return send(res, 200, h, JSON.stringify(o.password && passkeys.at(url.searchParams.get('at')) ? { challenge: passkeys.challenge('sign-in') } : {}));
    if (req.method !== 'POST') return send(res, 405, h);
    const text = await body(req, 8192); if (text === null) return send(res, 413, h);
    const b = fields(text);
    if (!o.password || !passkeys.signIn(b)) { why.set(res, 'passkey not accepted from ' + ip(req)); return send(res, 401, { ...h, 'X-Dash-Auth': 'required' }); }
    letIn(req, res, !!b.remember);
  }
  /* The passkeys, for someone signed in. GET lists them, POST {password} starts a new one (the password again, so an open screen or a
     copied session isn't enough to add a lasting way in), PUT keeps it and DELETE {id} removes one. */
  async function passkeyList(req: IncomingMessage, res: ServerResponse) {
    const who = session(req), h = { 'Cache-Control': 'no-store', 'Content-Type': 'application/json' };
    if (!who) return send(res, 401, { 'X-Dash-Auth': 'required' });
    if (!req.headers['x-money']) return send(res, 403);
    if (!api.allow(ip(req))) return send(res, 429);
    if (req.method === 'GET') return send(res, 200, h, JSON.stringify({ passkeys: passkeys.all() }));
    if (!['POST', 'PUT', 'DELETE'].includes(req.method || '')) return send(res, 405, h);
    const text = await body(req, 8192); if (text === null) return send(res, 413, h);
    const b = fields(text);
    if (req.method === 'POST') {
      if (!signin.allow(ip(req))) { why.set(res, 'too many sign-in attempts from ' + ip(req)); return send(res, 429, h); }
      if (!same(typeof b.password === 'string' ? b.password : '', o.password)) { why.set(res, 'wrong password from ' + ip(req)); return send(res, 422, h); }      // (a 401 would mean the session ended)
      return passkeys.flush() ? send(res, 200, h, JSON.stringify(passkeys.offer(who.id))) : send(res, 507, h);      // before the device makes one that couldn't be kept
    }
    if (req.method === 'PUT') { const did = passkeys.add(who.id, b, req.headers['user-agent']); return send(res, did === 'saved' ? 204 : did === 'unsaved' ? 507 : 400, h); }
    return passkeys.has(b.id) ? send(res, 200, h, JSON.stringify({ saved: passkeys.remove(b.id) })) : send(res, 404, h);
  }

  function proxy(req: IncomingMessage, res: ServerResponse) {
    const who = session(req);
    if (!who) return send(res, 401, { 'X-Dash-Auth': 'required' });
    if (!req.headers['x-money']) return send(res, 403);
    if (!api.allow(ip(req))) return send(res, 429);
    if (!['GET', 'HEAD', 'POST', 'PUT', 'DELETE'].includes(req.method || '')) return send(res, 405);
    const tooBig = () => { why.set(res, 'larger than 50 MB'); res.on('finish', () => setTimeout(() => req.destroy(), 500).unref()); send(res, 413, { Connection: 'close', 'Content-Type': 'application/json' }, '{"message":"That file is over 50 MB, the most Money passes on."}'); };
    if (+(req.headers['content-length'] || 0) > MAX_UPLOAD) { req.resume(); return tooBig(); }
    firefly.add(res); filer.seen();
    const headers: Record<string, string | string[] | undefined> = { ...req.headers, host: target.host, authorization: 'Bearer ' + o.token, accept: 'application/vnd.api+json' };
    delete headers.cookie; delete headers['x-money']; delete headers['accept-encoding'];      // Firefly answers plain; this gateway compresses below
    const ae = String(req.headers['accept-encoding'] || ''), enc = /\bbr\b/.test(ae) ? 'br' : /\bgzip\b/.test(ae) ? 'gzip' : '';
    const renew = renewal(secrets, req.headers.cookie, https(req));
    devices.seen(who.id, (renew && readCookie(secrets, renew.split(';')[0])?.exp) || who.exp, req.headers['user-agent']);
    const rq = (target.protocol === 'https:' ? httpsRequest : httpRequest)({ protocol: target.protocol, hostname: target.hostname, port: target.port, method: req.method, path: target.pathname.replace(/\/$/, '') + req.url, headers, timeout: 60000 }, up => {
      up.on('error', () => { why.set(res, 'Firefly: stopped in the middle of its answer'); res.destroy(); });
      const out = { ...up.headers }; delete out['set-cookie'];
      if (renew) out['set-cookie'] = [renew];
      const type = String(out['content-type'] || ''), code = up.statusCode || 502;
      if (code < 300 && (req.method === 'PUT' || req.method === 'POST') && SAVED.test((req.url || '').split('?')[0])) live.tell('settings', who.id);
      if (enc && req.method !== 'HEAD' && code !== 204 && code !== 304 && !out['content-encoding'] && /json|text|xml|csv/.test(type)) {      // JSON answers are big and compress ~10x
        delete out['content-length']; out['content-encoding'] = enc; out.vary = 'Accept-Encoding';
        res.writeHead(code, out);
        up.pipe(enc === 'br' ? createBrotliCompress({ params: { [zc.BROTLI_PARAM_QUALITY]: 4 } }) : createGzip()).on('error', () => res.destroy()).pipe(res);
        return;
      }
      res.writeHead(code, out); up.pipe(res);
    });
    res.on('close', () => { if (!res.writableFinished) rq.destroy(); });      // the browser left: stop asking Firefly
    rq.on('timeout', () => rq.destroy(new Error('timeout')));
    rq.on('error', e => {
      if (res.writableEnded) return;      // already answered (an upload that was too big)
      if (!why.has(res)) why.set(res, 'Firefly: ' + (e.message === 'timeout' ? 'no answer in 60 s' : (e as NodeJS.ErrnoException).code || 'connection failed'));
      if (!res.headersSent) send(res, 502); else res.destroy();
    });
    // An upload without a stated length is counted as it comes in
    let sent = 0;
    req.on('data', (c: Buffer) => { sent += c.length; if (sent > MAX_UPLOAD && !res.headersSent) { req.unpipe(rq); tooBig(); rq.destroy(); req.resume(); } });
    req.pipe(rq);
  }

  // POST {get: ["/api/v1/…"]}: the same checks as the proxy, one line of JSON back per read, in the order they finish
  async function batch(req: IncomingMessage, res: ServerResponse) {
    const who = session(req);
    if (!who) return send(res, 401, { 'X-Dash-Auth': 'required' });
    if (!req.headers['x-money']) return send(res, 403);
    if (req.method !== 'POST') return send(res, 405);
    const text = await body(req, 65536); if (text === null) return send(res, 413);
    const paths = batchPaths(text); if (!paths) return send(res, 400);
    filer.seen();
    const renew = renewal(secrets, req.headers.cookie, https(req));
    devices.seen(who.id, (renew && readCookie(secrets, renew.split(';')[0])?.exp) || who.exp, req.headers['user-agent']);
    const ae = String(req.headers['accept-encoding'] || ''), enc = /\bbr\b/.test(ae) ? 'br' : /\bgzip\b/.test(ae) ? 'gzip' : '';
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Accel-Buffering': 'no',
      ...(enc ? { 'Content-Encoding': enc, Vary: 'Accept-Encoding' } : {}), ...(renew ? { 'Set-Cookie': renew } : {}) });
    // flushed line by line, so an answer isn't held back in the compressor until the rest are in
    const out = enc === 'br' ? createBrotliCompress({ flush: zc.BROTLI_OPERATION_FLUSH, params: { [zc.BROTLI_PARAM_QUALITY]: 4 } }) : enc ? createGzip({ flush: zc.Z_SYNC_FLUSH }) : null;
    out?.on('error', () => res.destroy()).pipe(res);
    const gone = new AbortController(); res.on('close', () => { if (!res.writableFinished) gone.abort(); });
    const base = target.origin + target.pathname.replace(/\/$/, '');
    await Promise.all(paths.map((path, i) => batched(async () => {
      if (gone.signal.aborted) return;
      let a: BatchAnswer = { s: 429 };
      if (api.allow(ip(req))) try {
        const r = await (o.fetchImpl || fetch)(base + path, { redirect: 'manual', signal: AbortSignal.any([gone.signal, AbortSignal.timeout(20000)]),
          headers: { Authorization: 'Bearer ' + o.token, Accept: 'application/vnd.api+json' } });
        a = { s: r.status, t: r.headers.get('content-type') || '', b: await r.text() };
      } catch { a = { s: 502 }; }
      if (!gone.signal.aborted) (out || res).write(JSON.stringify({ i, ...a }) + '\n');
    })));
    (out || res).end();
  }

  function files(req: IncomingMessage, res: ServerResponse) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405);
    const url = new URL(req.url || '/', 'http://x'), path = safeDecode(url.pathname), head = req.method === 'HEAD';
    const reply = (code: number, type: string, text: string, h: Record<string, string> = {}) => { res.writeHead(code, { 'Content-Type': type, ...h }); res.end(head ? undefined : text); };
    if (path === '\0') return send(res, 400);
    if (fixed[path]) return reply(200, fixed[path][0], fixed[path][1], { 'Cache-Control': path === '/sw.js' ? 'no-cache' : 'max-age=86400' });
    if (path === '/privacy.html' && privacy) return reply(200, 'text/html', privacy, { 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY' });
    if (path === '/404.html') return reply(404, 'text/html', notFound, { 'X-Content-Type-Options': 'nosniff' });
    if (!path.startsWith('/assets/')) return reply(200, 'text/html', indexHtml, page);
    const f = normalize(join(root, path));
    if (!f.startsWith(root + '/') || !existsSync(f) || statSync(f).isDirectory()) return f.startsWith(root + '/') ? reply(404, 'text/html', notFound, { 'X-Content-Type-Options': 'nosniff' }) : send(res, 403);
    const hs: Record<string, string> = { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': url.searchParams.has('v') ? 'public, max-age=31536000, immutable' : 'no-cache', 'Content-Type': TYPES[extname(f)] || 'application/octet-stream', Vary: 'Accept-Encoding' };
    const st = statSync(f), tag = 'W/"' + st.size.toString(16) + '-' + Math.floor(st.mtimeMs).toString(16) + '"';
    hs.ETag = tag; hs['Last-Modified'] = new Date(st.mtimeMs).toUTCString();
    const inm = req.headers['if-none-match'], ims = Date.parse(String(req.headers['if-modified-since'] || ''));
    if (inm ? inm.split(',').some(t => t.trim() === tag || t.trim() === '*') : ims >= Math.floor(st.mtimeMs / 1000) * 1000) { delete hs['Content-Type']; res.writeHead(304, hs); return res.end(); }
    if (GZIP.has(extname(f)) && st.size >= 1024 && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) {      // text assets are sent compressed (kept in memory, per file version)
      let z = gz.get(f); if (!z || z.m !== st.mtimeMs) gz.set(f, z = { m: st.mtimeMs, b: gzipSync(readFileSync(f)) });
      res.writeHead(200, { ...hs, 'Content-Encoding': 'gzip', 'Content-Length': String(z.b.length) }); return res.end(head ? undefined : z.b);
    }
    res.writeHead(200, hs);
    if (head) return res.end();
    createReadStream(f).pipe(res);
  }

  // /api/logo/…, /api/tile/… and the like (relay.ts). They need the session but not the X-Money header, which an <img> can't send
  async function relayed(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const path = url.pathname.slice(4), kind = path.split('/')[1], burst = relay.limitFor(path); if (burst === undefined) return false;
    if (!session(req)) { send(res, 401, { 'X-Dash-Auth': 'required' }); return true; }
    if (req.method !== 'GET') { send(res, 405); return true; }
    let lim = relayLimit.get(kind); if (!lim) relayLimit.set(kind, lim = new RateLimit(15, burst));
    if (!lim.allow(ip(req))) { send(res, 429); return true; }
    const out = await relay.handle(path, url.searchParams);
    if (!out) return false;
    res.writeHead(out.status, out.headers); res.end(out.body); return true;
  }

  async function app(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url || '/', 'http://x'), path = url.pathname;
    if (path === '/api/money-session') return sign(req, res);
    if (path === '/api/money-passkey') return passkeySign(req, res, url);
    if (path === '/api/money-passkeys') return passkeyList(req, res);
    if (path === '/api/money-alive') return send(res, 204, { 'X-Money-Server': '1', 'Cache-Control': 'no-store' });
    if (path === '/api/money-ingest') {       // POST with the Shortcut's key; GET (signed in) shows the key
      if (!ingestLimit.allow(ip(req))) return send(res, 429);
      const text = await body(req, 4096); if (text === null) return send(res, 413);
      const a = await ingest({ method: req.method || '', auth: req.headers.authorization, signedIn: !!session(req) && !!req.headers['x-money'], body: text }, secrets, ff);
      return send(res, a.status, a.headers, a.body);
    }
    if (path === '/api/money-pages') {
      if (!session(req)) return send(res, 401, { 'X-Dash-Auth': 'required' });
      if (!req.headers['x-money']) return send(res, 403);
      if (!pagesLimit.allow(ip(req))) return send(res, 429);
      const h = { 'Cache-Control': 'no-store' };
      if (req.method === 'GET') { pages.flush(false); return send(res, 200, { ...h, 'Content-Type': 'application/json' }, JSON.stringify({ top: pages.top(), list: pages.shown() })); }
      if (req.method === 'DELETE') { pages.forget(); return send(res, 204, h); }
      if (req.method !== 'POST') return send(res, 405, h);
      const text = await body(req, 1024); if (text === null) return send(res, 413, h);
      let b: { p?: unknown } = {}; try { b = JSON.parse(text || '{}') || {}; } catch { /* refused below */ }
      return send(res, pages.visit(b.p) ? 204 : 400, h);
    }
    if (path === '/api/money-devices' || path === '/api/money-problems') {
      const who = session(req), h = { 'Cache-Control': 'no-store', 'Content-Type': 'application/json' };
      if (!who) return send(res, 401, { 'X-Dash-Auth': 'required' });
      if (!req.headers['x-money']) return send(res, 403);
      if (!api.allow(ip(req))) return send(res, 429);
      if (req.method === 'GET' && path === '/api/money-problems') return send(res, 200, h, JSON.stringify(log.report()));
      if (req.method === 'GET') { devices.seen(who.id, who.exp, req.headers['user-agent']); return send(res, 200, h, JSON.stringify({ devices: devices.all(who.id) })); }
      if (req.method !== 'DELETE' || path !== '/api/money-devices') return send(res, 405, h);
      // {id} signs one device out, {others:true} all but this one
      const text = await body(req, 1024); if (text === null) return send(res, 413, h);
      let b: { id?: unknown, others?: unknown } = {}; try { b = JSON.parse(text || '{}') || {}; } catch { /* refused below */ }
      const ids = b.others === true ? devices.all(who.id).filter(d => !d.current).map(d => d.id) : typeof b.id === 'string' && devices.has(b.id) ? [b.id] : null;
      if (!ids) return send(res, 404, h);
      // saved: false when /data can't be written, so a restart would let the device back in
      return send(res, 200, h, JSON.stringify({ saved: ids.map(id => devices.signOut(id)).every(Boolean) }));
    }
    if (path === '/api/money-filing') {       // GET: what was filed by habit; POST: {on}, {run}, {file}, {undo} or {seen}
      const h = { 'Cache-Control': 'no-store', 'Content-Type': 'application/json' };
      if (!session(req)) return send(res, 401, { 'X-Dash-Auth': 'required' });
      if (!req.headers['x-money']) return send(res, 403);
      if (!api.allow(ip(req))) return send(res, 429);
      if (req.method !== 'GET' && req.method !== 'POST') return send(res, 405, h);
      const text = await body(req, 65536); if (text === null) return send(res, 413, h);
      let b: Record<string, unknown> | null = null; if (req.method === 'POST') try { b = Object(JSON.parse(text)); } catch { b = {}; }
      const work = filer.handle(b); if (!work) return send(res, 400, h, '{"message":"That isn’t something it can do."}');
      try { return send(res, 200, h, JSON.stringify(await work)); }
      catch (e) { why.set(res, 'Filing by habit: ' + ((e as NodeJS.ErrnoException).code || (e as Error).message).replace(/[^\x20-\x7e]/g, '?')); return send(res, 502, h, '{"message":"Firefly III didn’t take that. Try again in a moment."}'); }
    }
    if (path === '/api/money-about') {        // for a signed-in app only: where Firefly is, and whether the password is a short one
      if (!session(req)) return send(res, 401, { 'X-Dash-Auth': 'required' });
      if (!req.headers['x-money']) return send(res, 403);
      return req.method === 'GET' ? send(res, 200, { 'Cache-Control': 'no-store', 'Content-Type': 'application/json' }, JSON.stringify({ firefly: o.firefly, shortPassword })) : send(res, 405);
    }
    if (path === '/api/money-batch') return batch(req, res);
    if (path === '/api/money-photo') {        // the background photo (photo.ts): GET it, PUT a new one, DELETE it
      const h = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
      if (!session(req)) return send(res, 401, { 'X-Dash-Auth': 'required' });
      if (!req.headers['x-money']) return send(res, 403);
      if (!api.allow(ip(req))) return send(res, 429);
      if (req.method === 'GET') { const p = photo.get(); if (!p) return send(res, 404, h); res.writeHead(200, { ...h, 'Content-Type': 'image/jpeg', 'X-Photo': p.id }); res.end(p.data); return; }
      if (req.method === 'DELETE') return send(res, photo.forget() ? 204 : 507, h);
      if (req.method !== 'PUT') return send(res, 405, h);
      const data = await bytes(req, MAX_PHOTO); if (data === null) return send(res, 413, h);
      const id = photo.put(data);
      return id ? send(res, 200, { ...h, 'Content-Type': 'application/json' }, JSON.stringify({ id })) : send(res, id === '' ? 400 : 507, h);
    }
    if (path === '/api/money-live') {         // (an EventSource can't send X-Money; there is nothing in it to read)
      const who = session(req);
      if (!who) return send(res, 401, { 'X-Dash-Auth': 'required' });
      if (req.method !== 'GET') return send(res, 405);
      if (!api.allow(ip(req))) return send(res, 429);
      return live.add(res, who.id, who.exp) ? undefined : send(res, 503, { 'Cache-Control': 'no-store' });
    }
    if (path.startsWith('/api/')) { if (!await relayed(req, res, url)) proxy(req, res); return; }
    if (path === '/robots.txt') return send(res, 200, { 'Content-Type': 'text/plain', 'Cache-Control': 'max-age=86400' }, 'User-agent: *\nDisallow: /\n');
    files(req, res);
  }

  const server = createServer((req, res) => {
    const t0 = performance.now(), url = req.url || '/', method = req.method || '';
    if (url.split('?')[0] !== '/api/money-live') res.on('close', () => log.request(method, url, res.writableFinished ? res.statusCode : res.headersSent && why.has(res) ? 502 : 0, performance.now() - t0, why.get(res), firefly.has(res)));
    app(req, res).catch(e => {
      why.set(res, 'gateway error: ' + String((e as Error)?.stack || e).split('\n').slice(0, 2).map(x => x.trim()).join(' ').replace(/[^\x20-\x7e]/g, '?').slice(0, 300));
      if (!res.headersSent) send(res, 500); else res.destroy();
    });
  });
  // Too many at once are turned away, so one visitor can't use up every connection. A listed reverse proxy brings everyone's, so only the total counts for it.
  server.maxConnections = MAX_CONNECTIONS;
  const open = new Map<string, number>();
  server.on('connection', sock => {
    const a = clients.address(sock.remoteAddress, ''), n = (open.get(a) || 0) + 1;
    if (n > MAX_PER_ADDRESS && !clients.trusted(a)) { sock.destroy(); log.request('CONNECT', '/', 429, 0, 'too many connections from ' + a); return; }
    open.set(a, n); sock.on('close', () => { const left = (open.get(a) || 1) - 1; if (left > 0) open.set(a, left); else open.delete(a); });
  });
  // Node closes idle connections after 5 s, shorter than a reverse proxy keeps them (nginx, Traefik and Caddy: about 60 s): the proxy then
  // reuses a connection just closed and shows a 502. Keep them longer than any proxy does.
  server.keepAliveTimeout = 75000; server.headersTimeout = 80000;
  // Open lines would keep it from closing
  const close = server.close.bind(server); server.close = done => { live.stop(); return close(done); };
  server.on('close', () => { pages.flush(true); devices.flush(true); filer.stop(); });
  return server;
}

// node gateway/gateway.ts: FIREFLY_URL, FIREFLY_TOKEN, DASH_PASSWORD, PORT (8080), STATIC_ROOT (app/)
if (process.argv[1]?.endsWith('gateway.ts')) {
  const e = process.env, root = e.STATIC_ROOT || 'app';
  const srv = createGateway({ firefly: e.FIREFLY_URL || '', token: e.FIREFLY_TOKEN || '', password: e.DASH_PASSWORD || '', staticRoot: root, version: e.MONEY_VERSION, dataDir: e.MONEY_DATA || '/data', cacheDir: e.MONEY_CACHE || (e.MONEY_DATA || '/data') + '/cache',
    proxies: e.TRUSTED_PROXIES, log: line => console.log(line), logAll: e.LOG_REQUESTS === '1' });
  srv.listen(+(e.LISTEN_PORT || e.PORT || 8080));
  // As PID 1 in a container, Node ignores SIGTERM unless told otherwise: `docker stop` would wait 10 s and kill it. Finish open requests, save the page counts, exit.
  for (const sig of ['SIGTERM', 'SIGINT'] as const) process.on(sig, () => { srv.close(() => process.exit(0)); srv.closeIdleConnections(); setTimeout(() => process.exit(0), 5000).unref(); });
}
