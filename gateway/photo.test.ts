// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Server } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGateway } from './gateway.ts';
import { MAX_PHOTO } from './photo.ts';
import { issue } from './session.ts';

const S = { password: 'pw', token: 'tok' }, JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 200, 10, 13]);
let money: Server, at = '', dir = '';
beforeAll(async () => {
  const root = mkdtempSync(join(tmpdir(), 'photo-')); mkdirSync(join(root, 'assets')); writeFileSync(join(root, 'index.html'), '<p>x</p>'); dir = join(root, 'data');
  money = createGateway({ firefly: 'http://127.0.0.1:1', ...S, staticRoot: root, dataDir: dir });
  at = await new Promise<string>(r => money.listen(0, '127.0.0.1', () => r('http://127.0.0.1:' + (money.address() as { port: number }).port + '/api/money-photo')));
});
afterAll(() => { money.close(); });
const ask = (method = 'GET', body?: Uint8Array<ArrayBuffer>, headers: Record<string, string> = { cookie: issue(S, false, false).split(';')[0], 'X-Money': '1' }) => fetch(at, { method, body, headers });

it('keeps one photo for the devices signed in, byte for byte, until it is dropped', async () => {
  const pic = new Uint8Array(JPEG);
  expect((await ask('GET', undefined, {})).status).toBe(401); expect((await ask('PUT', pic, { cookie: issue(S, false, false).split(';')[0] })).status).toBe(403);
  expect((await ask()).status).toBe(404);
  const { id } = await (await ask('PUT', pic)).json(), r = await ask();
  expect([r.headers.get('x-photo'), r.headers.get('content-type'), r.headers.get('x-content-type-options')]).toEqual([id, 'image/jpeg', 'nosniff']); expect(Buffer.from(await r.arrayBuffer()).equals(JPEG)).toBe(true);
  expect((await (await ask('PUT', pic)).json()).id).toBe(id);
  expect((await ask('PUT', new TextEncoder().encode('<svg onload=1>'))).status).toBe(400); expect((await ask('POST', pic)).status).toBe(405);
  const big = new Uint8Array(MAX_PHOTO + 1); big.set(pic); expect((await ask('PUT', big)).status).toBe(413); expect((await ask()).headers.get('x-photo')).toBe(id);
  expect((await ask('DELETE')).status).toBe(204); expect(existsSync(join(dir, 'photo.jpg'))).toBe(false);
});
