// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { createServer, request, type RequestListener, type Server } from 'node:http';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Options, MAX_UPLOAD, createGateway } from './gateway.ts';
import { Clients } from './client.ts';
import { deviceName } from './devices.ts';
import { Log, safePath } from './log.ts';
import { Relay } from './relay.ts';
import { makeToken } from './session.ts';

const S = { password: 'pw', token: 'tok' }, open: Server[] = [];
const listen = (s: Server) => { open.push(s); return new Promise<string>(r => s.listen(0, '127.0.0.1', () => r('http://127.0.0.1:' + (s.address() as { port: number }).port))); };
afterEach(() => { for (const s of open.splice(0)) { s.closeAllConnections(); s.close(); } });
const tmp = () => mkdtempSync(join(tmpdir(), 'gwh-'));
async function start(firefly: RequestListener, o: Partial<Options> = {}) {
  const root = tmp(); mkdirSync(join(root, 'assets')); writeFileSync(join(root, 'index.html'), 'app');
  return listen(createGateway({ firefly: await listen(createServer(firefly)), ...S, staticRoot: root, dataDir: tmp(), ...o }));
}
const ok: RequestListener = (_q, s) => { s.writeHead(200, { 'Content-Type': 'application/json' }); s.end('{}'); };
const signIn = async (base: string, h: Record<string, string> = {}) => (await fetch(base + '/api/money-session', { method: 'POST', headers: h, body: '{"password":"pw","remember":true}' })).headers.get('set-cookie')?.split(';')[0] || '';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1';
const api = (base: string, cookie: string, path: string, init: RequestInit = {}) => fetch(base + '/api/' + path, { ...init, headers: { cookie, 'X-Money': '1' } });
type List = { devices: { id: string, name: string, current: boolean }[] };

describe('visitor address', () => {
  it('ignores X-Forwarded-For unless the connection comes from a listed proxy', () => {
    expect(new Clients('').address('::ffff:10.0.0.9', '1.2.3.4')).toBe('10.0.0.9');
    const c = new Clients('172.16.0.0/12, 10.0.0.2, nonsense, 10.0.0.0/99');
    expect(c.invalid).toEqual(['nonsense', '10.0.0.0/99']);
    expect(c.address('10.0.0.9', '1.2.3.4')).toBe('10.0.0.9');
    expect(c.address('::ffff:172.18.0.3', '1.2.3.4')).toBe('1.2.3.4');
    expect(c.address('172.18.0.3', '6.6.6.6, 1.2.3.4, 10.0.0.2')).toBe('1.2.3.4');      // what the visitor made up comes first and isn't used
    expect(c.address('172.18.0.3', undefined)).toBe('172.18.0.3'); expect(c.address('172.18.0.3', 'junk')).toBe('172.18.0.3');
  });
  it('gives each visitor behind a listed proxy their own sign-in limit', async () => {
    const base = await start(ok, { proxies: '127.0.0.1' });
    const guess = (from: string) => fetch(base + '/api/money-session', { method: 'POST', headers: { 'X-Forwarded-For': from }, body: '{"password":"no"}' }).then(r => r.status);
    for (let i = 0; i < 6; i++) await guess('1.1.1.1');
    expect(await guess('1.1.1.1')).toBe(429); expect(await guess('2.2.2.2')).toBe(401);
  });
});

describe('devices', () => {
  it('names browsers', () => {
    expect(deviceName(IPHONE)).toBe('Safari on iPhone'); expect(deviceName(IPHONE.replace('Version/26.1 ', '').replace(' Safari/604.1', ''))).toBe('Home Screen app on iPhone');
    expect(deviceName('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/140.0 Safari/537.36 Edg/140.0')).toBe('Edge on Windows'); expect(deviceName(undefined)).toBe('Unknown device');
  });
  it('lists them, signs one out, and still refuses it after a restart', async () => {
    const dataDir = tmp(), base = await start(ok, { dataDir }), phone = await signIn(base, { 'User-Agent': IPHONE }), mac = await signIn(base);
    const { devices } = await (await api(base, mac, 'money-devices')).json() as List;
    expect(devices.map(d => d.current)).toEqual([true, false]); expect(devices[1].name).toBe('Safari on iPhone');
    expect((await api(base, phone, 'v1/about')).status).toBe(200);
    expect(await (await api(base, mac, 'money-devices', { method: 'DELETE', body: JSON.stringify({ id: devices[1].id }) })).json()).toEqual({ saved: true });
    const no = await api(base, phone, 'v1/about'); expect(no.status).toBe(401); expect(no.headers.get('x-dash-auth')).toBe('required');
    expect((await api(base, mac, 'v1/about')).status).toBe(200);
    expect((await api(await start(ok, { dataDir }), phone, 'v1/about')).status).toBe(401);
    expect(readFileSync(join(dataDir, 'devices.json'), 'utf8')).not.toContain(phone.split('.').at(-1));      // nothing that could sign in
  });
  it('signs out all the others, and signing out ends that cookie for good', async () => {
    const base = await start(ok), a = await signIn(base), b = await signIn(base), c = await signIn(base);
    await api(base, a, 'money-devices', { method: 'DELETE', body: '{"others":true}' });
    expect(await Promise.all([a, b, c].map(async x => (await api(base, x, 'v1/about')).status))).toEqual([200, 401, 401]);
    await api(base, a, 'money-session', { method: 'DELETE' }); expect((await api(base, a, 'v1/about')).status).toBe(401);
  });
  it('lists and can sign out a cookie from version 2.9 or older', async () => {
    const base = await start(ok), old = 'money_session=' + makeToken(S, Math.floor(Date.now() / 1000) + 9e5, true), mac = await signIn(base);
    expect((await api(base, old, 'v1/about')).status).toBe(200);
    const other = (await (await api(base, mac, 'money-devices')).json() as List).devices.find(d => !d.current)!;
    await api(base, mac, 'money-devices', { method: 'DELETE', body: JSON.stringify({ id: other.id }) });
    expect((await api(base, old, 'v1/about')).status).toBe(401);
  });
  it('needs a session and X-Money, and knows only listed ids', async () => {
    const base = await start(ok), c = await signIn(base);
    for (let i = 0; i < 40; i++) expect((await api(base, c, 'money-devices')).status).toBe(200);      // flicking through Settings never runs out
    expect((await fetch(base + '/api/money-devices')).status).toBe(401); expect((await fetch(base + '/api/money-problems')).status).toBe(401);
    expect((await fetch(base + '/api/money-devices', { headers: { cookie: c } })).status).toBe(403);
    expect((await api(base, c, 'money-devices', { method: 'DELETE', body: '{"id":"nope"}' })).status).toBe(404);
  });
});

describe('log', () => {
  it('leaves out searches, tag names, shops and places', () => {
    expect(safePath('/api/v1/search/transactions?query=doctor')).toBe('/api/v1/search/transactions'); expect(safePath('/api/v1/tags/Secret%20trip/transactions')).toBe('/api/v1/tags/…/transactions');
    expect(safePath('/api/logo/shop.com')).toBe('/api/logo'); expect(safePath('/api/wx/51.5/-0.1')).toBe('/api/wx'); expect(safePath('/api/geo?q=home')).toBe('/api/geo'); expect(safePath('/logo/shop.com')).toBe('/'); expect(safePath('/anything')).toBe('/');
  });
  it('is quiet about normal answers, and says a repeated failure once a minute', () => {
    let t = 0; const lines: string[] = [], l = new Log(x => lines.push(x), false, () => t);
    l.request('GET', '/api/v1/about', 200, 20); l.request('GET', '/api/v1/preferences/x', 404, 20); l.request('GET', '/api/v1/about', 401, 1);
    expect(lines).toEqual([]);
    for (let i = 0; i < 5; i++) l.request('HEAD', '/api/v1/about', 502, 5, 'Firefly: ECONNREFUSED', true);
    expect(lines).toEqual(['1970-01-01T00:00:00.000Z HEAD /api/v1/about 502 5ms Firefly: ECONNREFUSED']);
    t = 60000; l.request('HEAD', '/api/v1/about', 502, 5, 'Firefly: ECONNREFUSED', true); expect(lines[1]).toContain('(and 4 more like it)');
    expect(l.report().problems).toMatchObject([{ n: 6, status: 502 }]);
    t += 864e5 + 1; expect(l.report().problems).toEqual([]);
  });
  it('reports why Firefly failed and which calls were slowest', async () => {
    const lines: string[] = [];
    const base = await start((q, s) => {
      if (q.url!.includes('dead'))
        q.socket.destroy();
      else if (q.url!.includes('half')) { s.writeHead(200, { 'Content-Length': '99' }); s.write('x'); setTimeout(() => q.socket.destroy(), 30); } else ok(q, s);
    },
        { log: x => lines.push(x) }),
      c = await signIn(base);
    expect((await api(base, c, 'v1/dead?query=private')).status).toBe(502); await (await api(base, c, 'v1/accounts')).text();
    await expect(api(base, c, 'v1/half').then(r => r.text())).rejects.toThrow();
    const r = await (await api(base, c, 'money-problems')).json() as { problems: { path: string, why: string }[], slow: { path: string }[] };
    expect(r.problems.map(p => p.path + ' ' + p.why)).toEqual(['/api/v1/half Firefly: stopped in the middle of its answer', '/api/v1/dead Firefly: ECONNRESET']);
    expect(r.slow.map(x => x.path)).toEqual(['/api/v1/accounts']); expect(lines.join()).toContain('GET /api/v1/dead 502'); expect(lines.join()).not.toMatch(/private|tok|money_session/);
    await fetch(base + '/api/money-session', { method: 'POST', body: '{"password":"hunter2"}' });
    await expect.poll(() => lines.join()).toContain('wrong password from 127.0.0.1'); expect(lines.join()).not.toContain('hunter2');
  });
});

describe('upload limit', () => {
  const upload = (base: string, cookie: string, bytes: number, chunked: boolean) => new Promise<number>((done, fail) => {
    const rq = request(base + '/api/v1/attachments/1/upload', { method: 'POST', headers: { cookie, 'X-Money': '1', ...(chunked ? { 'Transfer-Encoding': 'chunked' } : { 'Content-Length': String(bytes) }) } }, r => { r.resume(); done(r.statusCode!); });
    rq.on('error', fail);
    const block = Buffer.alloc(2 ** 20); let left = chunked ? bytes : Math.min(bytes, 2 ** 20);      // a stated length is refused before the rest is sent
    const more = () => { while (left > 0) { const go = rq.write(left >= block.length ? block : block.subarray(0, left)); left -= block.length; if (!go) return void rq.once('drain', more); } if (chunked || bytes <= 2 ** 20) rq.end(); };
    more();
  });
  it('passes a normal upload on and refuses one over 50 MB, stated or not', async () => {
    let got = 0; const base = await start((q, s) => { q.on('data', (c: Buffer) => { got += c.length; }); q.on('end', () => { s.writeHead(204); s.end(); }); }), c = await signIn(base);
    expect(await upload(base, c, 1000, false)).toBe(204); expect(got).toBe(1000);
    expect(await upload(base, c, MAX_UPLOAD + 1, false)).toBe(413); expect(got).toBe(1000);
    expect(await upload(base, c, MAX_UPLOAD + 2 ** 20, true)).toBe(413);
    expect((await api(base, c, 'v1/about')).status).toBeLessThan(500);
  });
});

describe('relay cache size', () => {
  const answer = (async () => new Response(Buffer.alloc(1000), { status: 200 })) as unknown as typeof fetch, q = new URLSearchParams();
  it('counts a refreshed answer once, so it keeps being kept', async () => {
    let t = 0, calls = 0; const r = new Relay((async () => { calls++; return new Response(Buffer.alloc(1000), { status: 200 }); }) as unknown as typeof fetch, () => t, 5000);
    for (let i = 0; i < 20; i++) { t += 20 * 6e4; await r.handle('/fx/b/USD', q); }
    expect(calls).toBe(20); await r.handle('/fx/b/USD', q); expect(calls).toBe(20);
  });
  it('stays under the disk limit while running, not only at startup', async () => {
    const dir = tmp(), r = new Relay(answer, Date.now, undefined, dir, 20000);
    for (let i = 0; i < 60; i++) await r.handle(`/tile/5/1/${i}.png`, q);
    const size = readdirSync(dir).reduce((n, f) => n + readFileSync(join(dir, f)).length, 0);
    expect(size).toBeLessThanOrEqual(20000); expect(size).toBeGreaterThan(5000);
  });
});
