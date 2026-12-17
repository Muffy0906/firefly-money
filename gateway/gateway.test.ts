// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGateway } from './gateway.ts';
import { RateLimit } from './ratelimit.ts';
import { issue, makeToken, readSession, renewal } from './session.ts';
// the nginx/njs implementation, to prove both servers accept each other's cookies
import njs from '../app/session.js';

const S = { password: 'pw', token: 'tok' };
const listen = (s: Server) => new Promise<number>(r => s.listen(0, '127.0.0.1', () => r((s.address() as { port: number }).port)));
const cookieOf = (setCookie: string | null) => (setCookie || '').split(';')[0];

describe('sessions', () => {
  it('round-trips, rejects expiry and tampering', () => {
    const now = 1000, t = makeToken(S, now + 100, true);
    expect(readSession(S, 'money_session=' + t, now)).toEqual({ exp: now + 100, keep: true });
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
  it('is compatible with the nginx njs implementation', () => {
    process.env.DASH_PASSWORD = S.password; process.env.FIREFLY_TOKEN = S.token;
    const mine = cookieOf(issue(S, true, false)).replace('money_session=', '');
    expect(njs.check({ variables: { cookie_money_session: mine } })).toBe('1');
    const out: Record<string, string> = {};
    njs.endpoint({ method: 'POST', requestText: '{"password":"pw","remember":true}', variables: { scheme: 'http' }, headersIn: {}, headersOut: out, return() {} });
    expect(readSession(S, out['Set-Cookie'].split(';')[0])).not.toBeNull();
  });
});

describe('rate limit', () => {
  it('allows a burst then refills over time', () => {
    let t = 0; const r = new RateLimit(1, 3, () => t);
    expect([1, 2, 3, 4].map(() => r.allow('a'))).toEqual([true, true, true, false]);
    expect(r.allow('b')).toBe(true); t = 1000; expect(r.allow('a')).toBe(true); expect(r.allow('a')).toBe(false);
  });
});

describe('gateway', () => {
  let ff: Server, gw: Server, base = '', seen: IncomingMessage[] = [];
  beforeAll(async () => {
    ff = createServer((req, res) => { seen.push(req); res.writeHead(200, { 'Content-Type': 'application/vnd.api+json', 'Set-Cookie': 'x=1' }); res.end('{"data":[]}'); });
    const fp = await listen(ff), root = mkdtempSync(join(tmpdir(), 'gw-'));
    mkdirSync(join(root, 'assets')); writeFileSync(join(root, 'index.html'), '<html>app</html>'); writeFileSync(join(root, 'assets', 'a.js'), 'x');
    gw = createGateway({ firefly: `http://127.0.0.1:${fp}`, token: S.token, password: S.password, staticRoot: root, csp: "default-src 'self'" });
    base = `http://127.0.0.1:${await listen(gw)}`;
  });
  afterAll(() => { ff.close(); gw.close(); });
  const login = async (remember = false) => cookieOf((await fetch(base + '/api/money-session', { method: 'POST', body: JSON.stringify({ password: 'pw', remember }) })).headers.get('set-cookie'));

  it('serves the app with security headers, falls back to index.html, 404s a missing asset', async () => {
    const r = await fetch(base + '/some/route');
    expect(await r.text()).toBe('<html>app</html>'); expect(r.headers.get('content-security-policy')).toBe("default-src 'self'"); expect(r.headers.get('x-frame-options')).toBe('DENY');
    expect((await fetch(base + '/assets/missing.js')).status).toBe(404);
    expect((await fetch(base + '/assets/a.js?v=1')).headers.get('cache-control')).toContain('immutable');
    expect((await fetch(base + '/..%2f..%2fetc/passwd')).status).toBe(403);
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
});
