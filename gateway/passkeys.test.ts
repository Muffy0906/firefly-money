// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { type Server } from 'node:http';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Options, createGateway } from './gateway.ts';
import { CHALLENGE_LIFE, Passkeys } from './passkeys.ts';
import { Authenticator, type Twist } from '../test/support/authenticator.ts';

const S = { password: 'pw', token: 'tok' }, HOME = 'https://money.example.com', open: Server[] = [];
afterEach(() => { for (const s of open.splice(0)) { s.closeAllConnections(); s.close(); } });
const tmp = () => mkdtempSync(join(tmpdir(), 'gwp-'));
async function start(o: Partial<Options> = {}) {
  const root = tmp(); mkdirSync(join(root, 'assets')); writeFileSync(join(root, 'index.html'), 'app');
  const s = createGateway({ firefly: 'http://127.0.0.1:9', ...S, staticRoot: root, dataDir: tmp(), ...o }); open.push(s);
  return new Promise<string>(r => s.listen(0, '127.0.0.1', () => r('http://127.0.0.1:' + (s.address() as { port: number }).port)));
}
const ask = (base: string, method: string, path: string, body?: unknown, cookie = '') => fetch(base + '/api/' + path, { method, headers: { 'X-Money': '1', cookie }, body: body ? JSON.stringify(body) : undefined });
const cookieOf = (r: Response) => r.headers.get('set-cookie')?.split(';')[0] || '';
const signIn = async (base: string) => cookieOf(await ask(base, 'POST', 'money-session', { password: 'pw' }));
const offer = async (base: string, cookie: string) => (await (await ask(base, 'POST', 'money-passkeys', { password: 'pw' }, cookie)).json()) as { challenge: string, user: string, have: string[] };
const add = async (base: string, cookie: string, a: Authenticator, t?: Twist) => (await ask(base, 'PUT', 'money-passkeys', a.make((await offer(base, cookie)).challenge, t), cookie)).status;
const challenge = async (base: string, at = HOME) => ((await (await ask(base, 'GET', 'money-passkey?at=' + encodeURIComponent(at))).json()) as { challenge?: string }).challenge;
const use = async (base: string, a: Authenticator, t?: Twist) => ask(base, 'POST', 'money-passkey', a.use((await challenge(base))!, t));

describe('signing in with a passkey', () => {
  it('works once set up, also after a restart, with each kind of key a device makes', async () => {
    const dataDir = tmp(), base = await start({ dataDir }), me = await signIn(base), all = (['ec', 'rsa', 'ed25519'] as const).map(k => new Authenticator(HOME, k));
    expect(await challenge(base)).toBeUndefined();      // nothing set up: the sign-in screen has nothing to offer
    for (const a of all) expect(await add(base, me, a)).toBe(204);
    const again = await start({ dataDir });
    for (const a of all) {
      const r = await use(again, a); expect(r.status).toBe(204); expect(r.headers.get('set-cookie')).toMatch(/HttpOnly; SameSite=Strict$/);
      expect((await ask(again, 'GET', 'money-devices', undefined, cookieOf(r))).status).toBe(200);
    }
    const kept = await ask(again, 'POST', 'money-passkey', { ...all[0].use((await challenge(again))!), remember: true }); expect(kept.headers.get('set-cookie')).toContain('Max-Age=2592000');
  });
  it('is offered only at the address it was set up at', async () => {
    const base = await start(), me = await signIn(base); await add(base, me, new Authenticator(HOME));
    expect(await challenge(base)).toBeTruthy(); expect(await challenge(base, HOME + ':8443')).toBeUndefined(); expect(await challenge(base, 'https://other.example.com')).toBeUndefined();
  });
  it('refuses a used or made-up challenge, a changed answer and a stranger’s key', async () => {
    const base = await start(), me = await signIn(base), a = new Authenticator(HOME); await add(base, me, a);
    const c = (await challenge(base))!, good = a.use(c), post = async (b: unknown) => (await ask(base, 'POST', 'money-passkey', b)).status;
    expect(await post({ ...good, signature: a.use(c + 'x').signature })).toBe(401);
    expect(await post({ ...new Authenticator(HOME).use(c), id: good.id })).toBe(401); expect(await post(new Authenticator(HOME).use(c))).toBe(401);
    expect(await post(good)).toBe(204); expect(await post(good)).toBe(401);
    expect(await post(a.use('9999999999.' + 'a'.repeat(22) + '.' + 'b'.repeat(43)))).toBe(401); expect(await post({})).toBe(401); expect(await post([null])).toBe(401);
  });
  it('refuses another site, port or kind of answer, and someone the device didn’t recognize', async () => {
    const base = await start(), me = await signIn(base), a = new Authenticator(HOME); await add(base, me, a);
    for (const t of [{ origin: 'https://evil.example.com' }, { origin: 'https://evil.example.com', host: 'money.example.com' }, { origin: HOME + ':444' }, { flags: 1 }, { flags: 4 }, { type: 'webauthn.create' }, { crossOrigin: true }] as Twist[])
      expect((await use(base, a, t)).status, JSON.stringify(t)).toBe(401);
  });
  it('refuses a copy of a device that counts its uses, and takes ones that never count', async () => {
    const base = await start(), me = await signIn(base), a = new Authenticator(HOME); await add(base, me, a);
    expect((await use(base, a)).status).toBe(204); expect((await use(base, a, { count: 5 })).status).toBe(204);
    expect((await use(base, a, { count: 5 })).status).toBe(401); expect((await use(base, a, { count: 0 })).status).toBe(401); expect((await use(base, a, { count: 6 })).status).toBe(204);
  });
  it('still lets you in while someone is guessing passwords', async () => {
    const base = await start(), me = await signIn(base), a = new Authenticator(HOME); await add(base, me, a);
    for (let i = 0; i < 8; i++) await ask(base, 'POST', 'money-session', { password: 'no' });
    expect((await ask(base, 'POST', 'money-session', { password: 'pw' })).status).toBe(429); expect((await use(base, a)).status).toBe(204);
  });
});

describe('setting one up', () => {
  it('needs a session, X-Money and the password again', async () => {
    const lines: string[] = [], base = await start({ log: x => lines.push(x) }), me = await signIn(base);
    expect((await ask(base, 'GET', 'money-passkeys')).status).toBe(401); expect((await ask(base, 'POST', 'money-passkeys', { password: 'pw' })).status).toBe(401);
    expect((await fetch(base + '/api/money-passkeys', { headers: { cookie: me } })).status).toBe(403);
    expect((await ask(base, 'POST', 'money-passkeys', { password: 'hunter2' }, me)).status).toBe(422);
    await expect.poll(() => lines.join()).toContain('wrong password from 127.0.0.1'); expect(lines.join()).not.toContain('hunter2');
    for (let i = 0; i < 6; i++) await ask(base, 'POST', 'money-passkeys', { password: 'no' }, me);
    expect((await ask(base, 'POST', 'money-passkeys', { password: 'pw' }, me)).status).toBe(429);
  });
  it('takes only what was asked of this session, once', async () => {
    const base = await start(), me = await signIn(base), other = await signIn(base), a = new Authenticator(HOME), put = async (b: unknown, who = me) => (await ask(base, 'PUT', 'money-passkeys', b, who)).status;
    const o = await offer(base, me); expect(o.have).toEqual([]);
    expect(await put(a.make(o.challenge), other)).toBe(400); expect(await put({ ...a.make(o.challenge), id: 'AAAA' })).toBe(400); expect(await put({ ...a.make(o.challenge), key: 'AAAA' })).toBe(400);
    expect(await put(a.make(o.challenge, { flags: 1 | 64 }))).toBe(400); expect(await put(a.make(o.challenge))).toBe(204); expect(await put(a.make(o.challenge))).toBe(400);
    expect((await ask(base, 'POST', 'money-passkey', a.use(o.challenge))).status).toBe(401);
    expect(await put(new Authenticator(HOME).make((await challenge(base))!))).toBe(400);      // (a sign-in's challenge, which anyone can ask for)
    expect(await offer(base, me)).toMatchObject({ have: [a.make('').id], user: o.user });
  });
  it('lists them and removes one for good', async () => {
    const dataDir = tmp(), base = await start({ dataDir }), me = await signIn(base), a = new Authenticator(HOME), b = new Authenticator(HOME); await add(base, me, a); await add(base, me, b); await use(base, a);
    const { passkeys } = await (await ask(base, 'GET', 'money-passkeys', undefined, me)).json() as { passkeys: { id: string, origin: string, used: number }[] };
    expect(passkeys).toHaveLength(2); expect(passkeys.find(p => p.id === a.make('').id)).toMatchObject({ origin: HOME, used: expect.any(Number) }); expect(JSON.stringify(passkeys)).not.toMatch(/key"|seal/);
    expect(await (await ask(base, 'DELETE', 'money-passkeys', { id: a.make('').id }, me)).json()).toEqual({ saved: true }); expect((await ask(base, 'DELETE', 'money-passkeys', { id: a.make('').id }, me)).status).toBe(404);
    const again = await start({ dataDir }); expect((await use(again, a)).status).toBe(401); expect((await use(again, b)).status).toBe(204);
  });
  it('says so before the device makes one when the folder can’t be written to', async () => {
    const base = await start({ dataDir: '/dev/null/money' }); expect((await ask(base, 'POST', 'money-passkeys', { password: 'pw' }, await signIn(base))).status).toBe(507);
  });
});

describe('the file', () => {
  const kept = (dir: string, a: Authenticator, s = S, now?: () => number) => { const p = new Passkeys(dir, s, now); return p.add('me', a.make(p.offer('me').challenge), 'x') === 'saved' && p; };
  it('is no use to who changes it, and ends with the password or the token', () => {
    const dir = tmp(), a = new Authenticator(HOME), b = new Authenticator('https://b.example.com'); expect(kept(dir, a)).toBeTruthy(); expect(new Passkeys(dir, S).all()).toHaveLength(1);
    expect(new Passkeys(dir, { ...S, password: 'new' }).all()).toEqual([]); expect(new Passkeys(dir, { ...S, token: 'new' }).all()).toEqual([]);
    const file = join(dir, 'passkeys.json'), j = JSON.parse(readFileSync(file, 'utf8')), id = Object.keys(j.passkeys)[0]; j.passkeys[id].key = b.make('').key; writeFileSync(file, JSON.stringify(j));
    expect(new Passkeys(dir, S).all()).toEqual([]);
  });
  it('replaces the old one on the device when it is set up again after a new password', () => {
    const dir = tmp(); kept(dir, new Authenticator(HOME)); const user = new Passkeys(dir, S).offer('me').user;
    expect(new Passkeys(dir, { ...S, password: 'new' }).offer('me')).toMatchObject({ user, have: [] });
  });
  it('gives a prompt five minutes', () => {
    let t = 1000; const a = new Authenticator(HOME), p = kept(tmp(), a, S, () => t) as Passkeys, c = p.challenge('sign-in'), d = p.challenge('sign-in');
    t += CHALLENGE_LIFE - 1; expect(p.signIn(a.use(c))).toBe(true); t += 1; expect(p.signIn(a.use(d))).toBe(false);
  });
});
