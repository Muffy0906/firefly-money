// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGateway } from './gateway.ts';
import { RateLimit } from './ratelimit.ts';
import { CSP } from './csp.ts';
import { issue, makeToken, readSession, renewal } from './session.ts';

const S = { password: 'pw', token: 'tok' };
const listen = (s: Server) => new Promise<number>(r => s.listen(0, '127.0.0.1', () => r((s.address() as { port: number }).port)));
const cookieOf = (setCookie: string | null) => (setCookie || '').split(';')[0];

describe('sessions', () => {
  it('round-trips, rejects expiry and tampering', () => {
    const now = 1000, t = makeToken(S, now + 100, true);
    expect(readSession(S, 'money_session=' + t, now)).toMatchObject({ exp: now + 100, keep: true });
    expect(readSession(S, 'money_session=' + t, now + 100)).toBeNull();
    expect(readSession(S, 'a=b; money_session=' + t.slice(0, -1) + 'x', now)).toBeNull();
    expect(readSession({ ...S, password: 'other' }, 'money_session=' + t, now)).toBeNull();
    expect(readSession({ password: '', token: 'tok' }, 'money_session=' + t, now)).toBeNull();
  });
  it('renews only once half the time is gone', () => {
    const now = 5e6, fresh = makeToken(S, now + 12 * 3600 - 10, false), old = makeToken(S, now + 3600, false);
    expect(renewal(S, 'money_session=' + fresh, false, now)).toBeNull();
    expect(renewal(S, 'money_session=' + old, false, now)).toContain('money_session=');
  });
  it('keeps the device id through a renewal, also for a cookie from version 2.9 or older', () => {
    const now = 5e6, id = (c: string) => readSession(S, c, now)!.id;
    for (const c of ['money_session=' + makeToken(S, now + 60, false, 'abcdefghijklmnop'), 'money_session=' + makeToken(S, now + 60, false)])
      expect(id(cookieOf(renewal(S, c, false, now)))).toBe(id(c));
    expect(readSession(S, 'money_session=' + makeToken(S, now + 60, false, 'abcdefghijklmnop').replace('abcd', 'abce'), now)).toBeNull();
  });
});

describe('rate limit', () => {
  it('allows a burst then refills over time', () => {
    let t = 0; const r = new RateLimit(1, 3, () => t);
    expect([1, 2, 3, 4].map(() => r.allow('a'))).toEqual([true, true, true, false]);
    expect(r.allow('b')).toBe(true); t = 1000; expect(r.allow('a')).toBe(true); expect(r.allow('a')).toBe(false);
  });
});

describe('relay disk cache', () => {
  it('keeps good answers across a restart and never keeps failures', async () => {
    const { Relay } = await import('./relay.ts'), dir = mkdtempSync(join(tmpdir(), 'rc-')); let calls = 0;
    const f = (async (u: string | URL | Request) => { calls++; return String(u).includes('USD') ? new Response('{"r":1}', { status: 200 }) : new Response('', { status: 500 }); }) as typeof fetch;
    const a = new Relay(f, () => 1000, undefined, dir), q = new URLSearchParams();
    expect((await a.handle('/fx/b/USD', q))?.status).toBe(200); expect((await a.handle('/fx/b/EUR', q))?.status).toBe(502);
    const b = new Relay(f, () => 2000, undefined, dir); calls = 0;
    expect((await b.handle('/fx/b/USD', q))?.status).toBe(200); expect(calls).toBe(0);      // from disk
    expect((await b.handle('/fx/b/EUR', q))?.status).toBe(502); expect(calls).toBe(1);      // the failure is tried again
    const c = new Relay(f, () => 1000 + 16 * 6e4, undefined, dir); calls = 0;
    await c.handle('/fx/b/USD', q); expect(calls).toBe(1);      // 15 minutes later: expired
  });
});

describe('gateway', () => {
  it('compresses big text assets for clients that accept it, and lets HEAD through to Firefly', async () => {
    const r = await fetch(base + '/assets/big.js', { headers: { 'Accept-Encoding': 'gzip' } });
    expect(r.headers.get('content-encoding')).toBe('gzip'); expect((await r.text()).length).toBe(5000);
    const plain = await fetch(base + '/assets/big.js', { headers: { 'Accept-Encoding': 'identity' } }); expect(plain.headers.get('content-encoding')).toBeNull();
    const c = cookieOf(issue(S, false, false)); expect((await fetch(base + '/api/v1/about', { method: 'HEAD', headers: { cookie: c, 'X-Money': '1' } })).status).toBe(200);
  });
  it('sends ETag/Last-Modified for assets and answers 304 to a repeat ask', async () => {
    const r = await fetch(base + '/assets/big.js'), tag = r.headers.get('etag')!; await r.text();
    expect(tag).toBeTruthy(); expect(r.headers.get('last-modified')).toBeTruthy();
    expect((await fetch(base + '/assets/big.js', { headers: { 'If-None-Match': tag } })).status).toBe(304);
    expect((await fetch(base + '/assets/big.js', { headers: { 'If-Modified-Since': r.headers.get('last-modified')! } })).status).toBe(304);
    expect((await fetch(base + '/assets/big.js', { headers: { 'If-None-Match': 'W/"x"' } })).status).toBe(200);
  });
  it('fills in the version, serves privacy, manifest, service worker and icon', async () => {
    expect(await (await fetch(base + '/privacy.html')).text()).toBe('<p>privacy v9</p>');
    expect((await fetch(base + '/manifest.webmanifest')).headers.get('content-type')).toBe('application/manifest+json');
    expect(await (await fetch(base + '/sw.js')).text()).toContain('money-v1');
    expect(await (await fetch(base + '/icon.svg')).text()).toContain('<svg');
    expect(await (await fetch(base + '/robots.txt')).text()).toBe('User-agent: *\nDisallow: /\n');      // a private app: search engines stay out
  });
  it('relays logos, weather, geo and rates for a signed-in app only, and only for valid paths', async () => {
    for (const p of ['/api/logo/acme.com', '/api/tile/1/0/0.png', '/api/osm/walmart/12', '/api/wx/51.5/-0.1', '/api/geo?q=Quito', '/api/fx/b/USD']) expect((await fetch(base + p)).status, p).toBe(401);
    expect((await fetch(base + '/logo/acme.com')).headers.get('content-type')).toBe('text/html');      // where they used to be, open to anyone
    expect(relayed).toEqual([]);
    const get = async (p: string, method = 'GET') => fetch(base + '/api' + p, { method, headers: { cookie: cookieOf(issue(S, false, false)) } });      // no X-Money: an <img> can't send one
    expect((await get('/wx/51.5/-0.1')).status).toBe(200);
    expect(relayed.at(-1)).toBe('https://api.open-meteo.com/v1/forecast?latitude=51.5&longitude=-0.1&current=weather_code');
    expect((await get('/fx/a/USD/EUR,GBP')).headers.get('cache-control')).toBe('no-store');
    expect((await get('/geo?q=Quito&l=es')).status).toBe(200); expect(relayed.at(-1)).toContain('language=es');
    expect((await get('/geo?q=a')).status).toBe(400);
    const n = relayed.length; expect((await get('/wx/1/2')).status).toBe(403);      // not a relay path: Firefly's, which needs X-Money
    await get('/wx/51.5/-0.1'); expect(relayed.length).toBe(n);      // the second time from the cache
    const logo = await get('/logo/nope.example'); expect(logo.status).toBe(404); expect(logo.headers.get('cache-control')).toBe('private, max-age=86400');
    expect((await get('/logo/acme.com', 'POST')).status).toBe(405);
  });
  it('limits how fast each kind can be asked for', async () => {
    const codes = await Promise.all(Array.from({ length: 30 }, () => fetch(base + '/api/osm/bigbox/42', { headers: { cookie: cookieOf(issue(S, false, false)) } }).then(r => r.status)));
    expect(codes.filter(c => c === 200).length).toBeGreaterThanOrEqual(20); expect(codes).toContain(429);
  });
  it('says where Firefly is, and that the password is short, only to a signed-in app', async () => {
    const ask = (headers: Record<string, string>) => fetch(base + '/api/money-about', { headers }), cookie = cookieOf(issue(S, false, false));
    expect((await ask({ 'X-Money': '1' })).status).toBe(401); expect((await ask({ cookie })).status).toBe(403);
    const x = await (await ask({ cookie, 'X-Money': '1' })).json() as { firefly: string, shortPassword: boolean };
    expect(x.firefly).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/); expect(x.shortPassword).toBe(true);
    // Not in the page anyone can load
    expect(readFileSync('app/index.html', 'utf8')).not.toContain('FIREFLY_URL');
  });
  it('counts page visits for a signed-in app only', async () => {
    expect((await fetch(base + '/api/money-pages')).status).toBe(401);
    const c = await login(), h = { cookie: c, 'X-Money': '1' };
    expect((await fetch(base + '/api/money-pages', { method: 'POST', headers: h, body: '{"p":"bills"}' })).status).toBe(204);
    expect((await fetch(base + '/api/money-pages', { method: 'POST', headers: h, body: '{"p":"nope"}' })).status).toBe(400);
    expect(await (await fetch(base + '/api/money-pages', { headers: h })).json()).toEqual({ top: [{ p: 'bills', n: 1 }], list: [{ p: 'bills', n: 1 }] });
    expect((await fetch(base + '/api/money-pages', { headers: h })).headers.get('cache-control')).toBe('no-store');
    expect((await fetch(base + '/api/money-pages', { method: 'POST', headers: h, body: 'not json' })).status).toBe(400);
    expect((await fetch(base + '/api/money-pages', { method: 'PUT', headers: h })).status).toBe(405);
    expect((await fetch(base + '/api/money-pages', { method: 'DELETE', headers: h })).status).toBe(204);
  });
  it('hands the Apple Pay key to a signed-in app and rejects a wrong key', async () => {
    const c = await login();
    expect((await fetch(base + '/api/money-ingest')).status).toBe(401); expect((await fetch(base + '/api/money-ingest', { headers: { cookie: c } })).status).toBe(401);
    const k = (await (await fetch(base + '/api/money-ingest', { headers: { cookie: c, 'X-Money': '1' } })).json() as { key: string }).key;
    expect(k.length).toBeGreaterThan(20);
    expect((await fetch(base + '/api/money-ingest', { method: 'POST', headers: { Authorization: 'Bearer wrong' }, body: '{}' })).status).toBe(401);
    expect((await fetch(base + '/api/money-ingest', { method: 'POST', headers: { Authorization: 'Bearer ' + k }, body: '{"amount":"x","merchant":"a"}' })).status).toBe(400);
  });
  let ff: Server, gw: Server, base = '', seen: IncomingMessage[] = [], relayed: string[] = [];
  beforeAll(async () => {
    ff = createServer((req, res) => { seen.push(req); res.writeHead(200, { 'Content-Type': 'application/vnd.api+json', 'Set-Cookie': 'x=1' }); res.end('{"data":[]}'); });
    const fp = await listen(ff), root = mkdtempSync(join(tmpdir(), 'gw-'));
    mkdirSync(join(root, 'assets')); writeFileSync(join(root, 'index.html'), '<html>app ${MONEY_VERSION}</html>'); writeFileSync(join(root, 'assets', 'a.js'), 'x'); writeFileSync(join(root, 'assets', 'big.js'), 'a'.repeat(5000));
    writeFileSync(join(root, 'privacy.html'), '<p>privacy ${MONEY_VERSION}</p>'); writeFileSync(join(root, '404.html'), '<p>not here</p>');
    relayed = [];
    const fake = (async (u: string | URL | Request) => { relayed.push(String(u)); return String(u).includes('nope.example') ? new Response('', { status: 404 }) : new Response('{"ok":1}', { status: 200, headers: { 'content-type': 'application/json' } }); }) as typeof fetch;
    gw = createGateway({ firefly: `http://127.0.0.1:${fp}`, token: S.token, password: S.password, staticRoot: root, version: 'v9', dataDir: mkdtempSync(join(tmpdir(), 'gwd-')), fetchImpl: fake });
    base = `http://127.0.0.1:${await listen(gw)}`;
  });
  afterAll(() => { ff.close(); gw.close(); });
  const login = async (remember = false) => cookieOf((await fetch(base + '/api/money-session', { method: 'POST', body: JSON.stringify({ password: 'pw', remember }) })).headers.get('set-cookie'));

  it('serves the app with security headers, falls back to index.html, 404s a missing asset', async () => {
    const r = await fetch(base + '/some/route');
    expect(await r.text()).toBe('<html>app v9</html>'); expect(r.headers.get('content-security-policy')).toBe(CSP); expect(r.headers.get('x-frame-options')).toBe('DENY');
    const missing = await fetch(base + '/assets/missing.js'); expect(missing.status).toBe(404); expect(await missing.text()).toBe('<p>not here</p>');
    expect((await fetch(base + '/assets/%E0%A4%A')).status).toBe(400);      // malformed %-escape
    expect((await fetch(base + '/assets/a.js?v=1')).headers.get('cache-control')).toContain('immutable');
    expect((await fetch(base + '/assets/..%2f..%2fetc/passwd')).status).toBe(403);
  });
  it('refuses a wrong password, accepts the right one', async () => {
    const bad = await fetch(base + '/api/money-session', { method: 'POST', body: '{"password":"no"}' });
    expect(bad.status).toBe(401); expect(bad.headers.get('x-dash-auth')).toBe('required');
    expect(await login()).toMatch(/^money_session=/);
  });
  it('proxies only with a session and X-Money, adds the token, hides cookies', async () => {
    expect((await fetch(base + '/api/v1/about', { headers: { 'X-Money': '1' } })).status).toBe(401);
    const c = await login();
    expect((await fetch(base + '/api/v1/about', { headers: { cookie: c } })).status).toBe(403);
    seen = [];
    const r = await fetch(base + '/api/v1/accounts?page=2', { headers: { cookie: c, 'X-Money': '1' } });
    expect(r.status).toBe(200); expect(await r.json()).toEqual({ data: [] });
    expect(r.headers.get('set-cookie')).toBeNull();
    expect(seen[0].url).toBe('/api/v1/accounts?page=2'); expect(seen[0].headers.authorization).toBe('Bearer tok'); expect(seen[0].headers.cookie).toBeUndefined(); expect(seen[0].headers['x-money']).toBeUndefined();
  });
  it('compresses API answers (gzip or brotli) when the client accepts it', async () => {
    const c = cookieOf(issue(S, false, false)), h = (ae: string) => ({ cookie: c, 'X-Money': '1', 'Accept-Encoding': ae });
    const g = await fetch(base + '/api/v1/about', { headers: h('gzip') });
    expect(g.headers.get('content-encoding')).toBe('gzip'); expect(await g.json()).toEqual({ data: [] });
    const b = await fetch(base + '/api/v1/about', { headers: h('br, gzip') });
    expect(b.headers.get('content-encoding')).toBe('br'); expect(await b.json()).toEqual({ data: [] });
    expect((await fetch(base + '/api/v1/about', { headers: h('identity') })).headers.get('content-encoding')).toBeNull();
  });
  it('answers money-alive and signs out', async () => {
    expect((await fetch(base + '/api/money-alive')).headers.get('x-money-server')).toBe('1');
    const r = await fetch(base + '/api/money-session', { method: 'DELETE' });
    expect(r.status).toBe(204); expect(r.headers.get('set-cookie')).toContain('Max-Age=0');
  });
  it('limits sign-in attempts', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 10; i++) codes.push((await fetch(base + '/api/money-session', { method: 'POST', body: '{"password":"no"}' })).status);
    expect(codes).toContain(429);
  });

  describe('several reads in one request', () => {
    const ask = (get: unknown, headers: Record<string, string> = { cookie: cookieOf(issue(S, false, false)), 'X-Money': '1' }) =>
      fetch(base + '/api/money-batch', { method: 'POST', headers, body: JSON.stringify({ get }) });
    it('answers each read on its own line, with the token added', async () => {
      const r = await ask(['/api/v1/about', '/api/v1/tags?page=1']);
      expect(r.headers.get('content-type')).toBe('application/x-ndjson');
      const lines = (await r.text()).trim().split('\n').map(l => JSON.parse(l) as { i: number, s: number, b: string });
      expect(lines.map(l => [l.i, l.s]).sort()).toEqual([[0, 200], [1, 200]]);
    });
    it('needs a session and only reads from Firefly', async () => {
      expect((await ask(['/api/v1/about'], { 'X-Money': '1' })).status).toBe(401);
      expect((await ask(['/api/v1/about'], { cookie: cookieOf(issue(S, false, false)) })).status).toBe(403);
      for (const bad of [['/api/money-devices'], ['/api/v1/../../oauth'], ['/api/v1/%2e%2e/%2e%2e/oauth'], ['http://elsewhere/api/v1/about'], [], 'x'])
        expect((await ask(bad)).status).toBe(400);
    });
  });
});
