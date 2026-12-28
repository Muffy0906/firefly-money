// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FakeFirefly } from '../test/fakefirefly.ts';
import { AutoFiler, EVERY, WHILE_USED } from './filer.ts';
import { createGateway } from './gateway.ts';

let f: FakeFirefly, lines: string[];
const min = 60000, later = (ms: number) => { f.now += ms; };
beforeEach(() => { f = new FakeFirefly(); lines = []; for (const d of [9, 8, 7]) f.add('Bean There', 'Dining', d); });

describe('filing while the app is closed', () => {
  const make = () => new AutoFiler(f.send, t => lines.push(t), () => f.now);
  const added = () => f.add('Bean There', null, 0, { created: new Date(f.now).toISOString() });
  it('asks once whether it is switched on, and then leaves Firefly alone while it is off', async () => {
    const a = make(); for (let i = 0; i < 60; i++) { await a.beat(); later(min); }
    expect(f.calls).toEqual(['GET /preferences/money_filing']); expect(lines).toEqual([]);
  });
  it('files new ones every 15 minutes once it is on, and says how many but not which', async () => {
    const a = make(); await a.handle({ on: true }); await a.beat(); const g = added();
    later(EVERY - min); await a.beat(); expect(f.cat(g)).toEqual([null]);
    later(min); await a.beat(); expect(f.cat(g)).toEqual(['Dining']);
    expect(lines).toEqual(['Filed 1 transaction by habit']);
  });
  it('is still on after a restart, and looks sooner while the app is used', async () => {
    await make().handle({ on: true }); const a = make(); await a.beat(); const g = added();
    a.seen(); later(WHILE_USED); await a.beat(); expect(f.cat(g)).toEqual(['Dining']);
  });
  it('waits for Firefly to come up, and says a failure once', async () => {
    f.prefs.set('money_filing', JSON.stringify({ on: true, since: new Date(f.now).toISOString() })); const g = added(), a = make();
    f.refuse = () => 502; for (let i = 0; i < 5; i++) { await a.beat(); later(min); }
    expect(lines).toEqual(['Filing by habit: Firefly answered 502. It tries again by itself.']);
    f.refuse = () => undefined; await a.beat(); expect(f.cat(g)).toEqual(['Dining']);
  });
});

describe('/api/money-filing', () => {
  let srv: Server, url: string, cookie: string;
  beforeAll(async () => {
    const root = mkdtempSync(join(tmpdir(), 'gw-')); mkdirSync(join(root, 'assets')); writeFileSync(join(root, 'index.html'), '<p>app</p>');
    const fetchImpl = (async (u: string, init: RequestInit) => {
      const x = new URL(u); if (!x.pathname.startsWith('/api/v1/')) return new Response('', { status: 404 });
      expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
      const r = await f.send(init.method!, x.pathname.slice(7), x.search.slice(1), String(init.body || '')); return new Response(r.text, { status: r.status, headers: { Date: r.date } });
    }) as unknown as typeof fetch;
    srv = createGateway({ firefly: 'http://firefly.test', token: 'tok', password: 'pw', staticRoot: root, dataDir: root, fetchImpl, log: t => lines.push(t) });
    await new Promise<void>(r => srv.listen(0, '127.0.0.1', r)); url = 'http://127.0.0.1:' + (srv.address() as { port: number }).port;
    cookie = (await fetch(url + '/api/money-session', { method: 'POST', body: '{"password":"pw"}' })).headers.get('set-cookie')!.split(';')[0];
  });
  afterAll(() => new Promise(r => { srv.closeAllConnections(); srv.close(r); }));
  const ask = (body?: unknown, headers: Record<string, string> = { Cookie: cookie, 'X-Money': '1' }, method = body === undefined ? 'GET' : 'POST') => fetch(url + '/api/money-filing', { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  it('needs a session and X-Money', async () => {
    expect([(await ask(undefined, {})).status, (await ask({ on: true }, { Cookie: cookie })).status, (await ask({}, undefined, 'DELETE')).status]).toEqual([401, 403, 405]);
    expect(f.calls).toEqual([]);
  });
  it('switches on, files, undoes and answers with the list', async () => {
    expect(await (await ask()).json()).toEqual({ on: false, since: '', log: [], no: [] });
    expect(await (await ask({ on: true })).json()).toMatchObject({ on: true });
    const g = f.add('Bean There', null, 0, { created: new Date(f.now).toISOString() });
    expect(await (await ask({ run: true })).json()).toMatchObject({ filed: 1, log: [{ g: g.id, c: 'Dining' }] });
    expect(await (await ask({ undo: [g.id + '0'] })).json()).toMatchObject({ undone: 1, log: [], no: [g.id + '0'] });
    expect(f.cat(g)).toEqual([null]); expect(lines.some(l => l.endsWith('Filed 1 transaction by habit'))).toBe(true);
  });
  it('asks again when a busy Firefly refuses a read', async () => {
    let n = 0; f.refuse = () => n++ ? undefined : 502;
    expect((await ask({ on: false })).status).toBe(200); expect(n).toBeGreaterThan(1);
  });
  it('turns down nonsense, and says so when Firefly is down', async () => {
    expect([(await ask('{')).status, (await ask('[]')).status, (await ask('null')).status, (await ask({ file: [{ g: '../x' }] })).status]).toEqual([400, 400, 400, 400]);
    f.refuse = () => 503; const r = await ask({ on: true }); expect(r.status).toBe(502); expect((await r.json()).message).toContain('Firefly III didn’t take that');
  });
});
