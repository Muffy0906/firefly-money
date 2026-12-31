// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGateway } from './gateway.ts';
import { issue } from './session.ts';

const S = { password: 'pw', token: 'tok' }, listen = (s: Server) => new Promise<number>(r => s.listen(0, '127.0.0.1', () => r((s.address() as { port: number }).port)));
const device = () => issue(S, false, false).split(';')[0];
let firefly: Server, money: Server, base = '', status = 200;
beforeAll(async () => {
  const root = mkdtempSync(join(tmpdir(), 'live-')); mkdirSync(join(root, 'assets')); writeFileSync(join(root, 'index.html'), '<p>x</p>');
  firefly = createServer((req, res) => { req.resume(); req.on('end', () => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end('{}'); }); });
  money = createGateway({ firefly: 'http://127.0.0.1:' + await listen(firefly), ...S, staticRoot: root, dataDir: join(root, 'data') });
  base = 'http://127.0.0.1:' + await listen(money);
});
afterAll(() => { money.close(); firefly.close(); });
// A device's open line: how often it was told, and whether the server let go of it
async function line(cookie: string) {
  const r = await fetch(base + '/api/money-live', { headers: { cookie } }), out = { status: r.status, type: r.headers.get('content-type'), text: '', ended: false, told: () => out.text.split('event: settings').length - 1 };
  if (r.ok) void (async () => { const d = new TextDecoder(); for await (const c of r.body as unknown as AsyncIterable<Uint8Array>) out.text += d.decode(c); out.ended = true; })().catch(() => { out.ended = true; });
  return out;
}
const save = (cookie: string, path = '/api/v1/preferences/money_settings', method = 'PUT') => fetch(base + path, { method, headers: { cookie, 'X-Money': '1', 'Content-Type': 'application/json' }, body: method === 'GET' ? undefined : '{"data":"secret"}' }).then(r => r.text());
const soon = (ok: () => boolean) => expect.poll(ok, { timeout: 3000 }).toBe(true);

describe('telling open devices that settings were saved', () => {
  it('is for someone signed in', async () => {
    expect((await line('')).status).toBe(401);
    expect((await fetch(base + '/api/money-live', { method: 'POST', headers: { cookie: device() } })).status).toBe(405);
  });
  it('tells the others, not the one that saved, and never what', async () => {
    const a = device(), b = device(), la = await line(a), lb = await line(b);
    expect(lb.type).toBe('text/event-stream'); await save(a); await soon(() => lb.told() === 1);
    await save(b, '/api/v1/preferences', 'POST'); await soon(() => la.told() === 1);
    expect(lb.told()).toBe(1); expect(la.text + lb.text).not.toContain('secret');
  });
  it('says nothing about other changes, reads, or a save Firefly refused', async () => {
    const a = device(), l = await line(device());
    await save(a, '/api/v1/transactions', 'POST'); await save(a, '/api/v1/preferences/money_settings', 'GET');
    status = 422; await save(a); status = 200; await save(a); await soon(() => l.told() === 1);
    await new Promise(r => setTimeout(r, 50)); expect(l.told()).toBe(1);
  });
  it('lets go of a device that was signed out, and takes only so many lines from one', async () => {
    const a = device(), l = await line(a); await fetch(base + '/api/money-session', { method: 'DELETE', headers: { cookie: a } });
    await save(device()); await soon(() => l.ended); expect(l.told()).toBe(0);
    const b = device(), codes: number[] = []; for (let i = 0; i < 7; i++) codes.push((await line(b)).status);
    expect(codes).toEqual([200, 200, 200, 200, 200, 200, 503]);
  });
  it('doesn’t keep the server from stopping', async () => {
    const l = await line(device()); await new Promise<void>(r => { money.close(() => r()); }); await soon(() => l.ended);
  });
});
