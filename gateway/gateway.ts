/* Money's gateway as plain Node (stage c): the parts of nginx + njs that are logic, in testable code.
   Handles sign-in/out, the /api proxy to Firefly (session + X-Money required, token added, cookies stripped, session renewed),
   rate limits, security headers, /api/money-alive and the app's static files. The nginx config stays the production
   server until this reaches parity (logos, map tiles, FX, geo lookups, Apple Pay ingest and page counts are still nginx-only). */
import { createServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { RateLimit } from './ratelimit.ts';
import { type Secrets, issue, readSession, renewal, same, setCookie } from './session.ts';

export type Options = { firefly: string, token: string, password: string, staticRoot: string, csp?: string };
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.txt': 'text/plain' };

// The page's Content-Security-Policy, read from the nginx template so there is one source for it
export function cspFromTemplate(path: string) { return /add_header Content-Security-Policy "(.*?)";/.exec(readFileSync(path, 'utf8'))?.[1] ?? ''; }

export function createGateway(o: Options): Server {
  const secrets: Secrets = { password: o.password, token: o.token }, root = resolve(o.staticRoot);
  const signin = new RateLimit(0.1, 6), api = new RateLimit(50, 500);
  const target = new URL(o.firefly);
  const send = (res: ServerResponse, code: number, headers: Record<string, string> = {}, body = '') => { res.writeHead(code, headers); res.end(body); };
  const page = { 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cross-Origin-Opener-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self), payment=(), usb=()', ...(o.csp ? { 'Content-Security-Policy': o.csp } : {}) };
  const https = (req: IncomingMessage) => req.headers['x-forwarded-proto'] === 'https';
  const ip = (req: IncomingMessage) => req.socket.remoteAddress || '';

  async function body(req: IncomingMessage, max: number): Promise<string | null> {
    let n = 0; const parts: Buffer[] = [];
    for await (const c of req) { n += (c as Buffer).length; if (n > max) return null; parts.push(c as Buffer); }
    return Buffer.concat(parts).toString();
  }

  async function sign(req: IncomingMessage, res: ServerResponse) {
    const h = { 'Cache-Control': 'no-store' };
    if (!signin.allow(ip(req))) return send(res, 429, h);
    if (req.method === 'DELETE') return send(res, 204, { ...h, 'Set-Cookie': setCookie('', 0, https(req)) });
    if (req.method !== 'POST') return send(res, 405, h);
    const text = await body(req, 4096); if (text === null) return send(res, 413, h);
    let b: { password?: unknown, remember?: unknown } = {}; try { b = JSON.parse(text || '{}') || {}; } catch { /* wrong password below */ }
    const pw = typeof b.password === 'string' ? b.password : '';
    if (!o.password || !same(pw, o.password)) return send(res, 401, { ...h, 'X-Dash-Auth': 'required' });
    send(res, 204, { ...h, 'Set-Cookie': issue(secrets, !!b.remember, https(req)) });
  }

  function proxy(req: IncomingMessage, res: ServerResponse) {
    if (!readSession(secrets, req.headers.cookie)) return send(res, 401, { 'X-Dash-Auth': 'required' });
    if (!req.headers['x-money']) return send(res, 403);
    if (!api.allow(ip(req))) return send(res, 429);
    if (!['GET', 'POST', 'PUT', 'DELETE'].includes(req.method || '')) return send(res, 405);
    const headers: Record<string, string | string[] | undefined> = { ...req.headers, host: target.host, authorization: 'Bearer ' + o.token, accept: 'application/vnd.api+json' };
    delete headers.cookie; delete headers['x-money'];
    const renew = renewal(secrets, req.headers.cookie, https(req));
    const rq = (target.protocol === 'https:' ? httpsRequest : httpRequest)({ protocol: target.protocol, hostname: target.hostname, port: target.port, method: req.method, path: target.pathname.replace(/\/$/, '') + req.url, headers, timeout: 60000 }, up => {
      const out = { ...up.headers }; delete out['set-cookie'];
      if (renew) out['set-cookie'] = [renew];
      res.writeHead(up.statusCode || 502, out); up.pipe(res);
    });
    rq.on('timeout', () => rq.destroy(new Error('timeout')));
    rq.on('error', () => { if (!res.headersSent) send(res, 502); else res.destroy(); });
    req.pipe(rq);
  }

  function files(req: IncomingMessage, res: ServerResponse) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405);
    const path = decodeURIComponent((req.url || '/').split('?')[0]);
    let f = normalize(join(root, path));
    if (!f.startsWith(root)) return send(res, 403);
    const asset = path.startsWith('/assets/');
    if (!existsSync(f) || statSync(f).isDirectory()) { if (asset) return send(res, 404); f = join(root, 'index.html'); }
    const type = TYPES[extname(f)] || 'application/octet-stream';
    const cache = asset ? (new URL(req.url || '/', 'http://x').searchParams.has('v') ? 'public, max-age=31536000, immutable' : 'no-cache') : page['Cache-Control'];
    res.writeHead(200, { ...(extname(f) === '.html' ? page : { 'X-Content-Type-Options': 'nosniff' }), 'Cache-Control': cache, 'Content-Type': type });
    if (req.method === 'HEAD') return res.end();
    createReadStream(f).pipe(res);
  }

  return createServer((req, res) => {
    const path = (req.url || '/').split('?')[0];
    if (path === '/api/money-session') void sign(req, res).catch(() => send(res, 500));
    else if (path === '/api/money-alive') send(res, 204, { 'X-Money-Server': '1', 'Cache-Control': 'no-store' });
    else if (path.startsWith('/api/')) proxy(req, res);
    else if (path === '/robots.txt') send(res, 200, { 'Content-Type': 'text/plain', 'Cache-Control': 'max-age=86400' }, 'User-agent: *\nDisallow: /\n');
    else files(req, res);
  });
}

// node gateway/gateway.ts: FIREFLY_URL, FIREFLY_TOKEN, DASH_PASSWORD, PORT (8080), STATIC_ROOT (app/)
if (process.argv[1]?.endsWith('gateway.ts')) {
  const e = process.env, root = e.STATIC_ROOT || 'app';
  createGateway({ firefly: e.FIREFLY_URL || '', token: e.FIREFLY_TOKEN || '', password: e.DASH_PASSWORD || '', staticRoot: root,
    csp: existsSync(join(root, 'default.conf.template')) ? cspFromTemplate(join(root, 'default.conf.template')) : '' }).listen(+(e.PORT || 8080));
}
