// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import { type Secrets, issue, makeToken, readSession, renewal, setCookie } from './session.ts';

const S: Secrets = { password: 'correct horse', token: 'tok' }, NOW = 5e6;
const value = (cookie: string) => cookie.split(';')[0];

describe('sessions', () => {
  it('gives a cookie only the API sees, kept for 30 days when asked and marked Secure over HTTPS', () => {
    expect(issue(S, false, false, NOW)).toMatch(/^money_session=[^;]+; Path=\/api\/; HttpOnly; SameSite=Strict$/);
    expect(issue(S, true, false, NOW)).toContain('; Max-Age=2592000');
    expect(issue(S, false, true, NOW)).toMatch(/; Secure$/);
    expect(readSession(S, value(issue(S, false, false, NOW)), NOW)).toMatchObject({ exp: NOW + 12 * 3600, keep: false });
  });
  it('refuses tampered, expired and outdated sessions', () => {
    const c = value(issue(S, false, false, NOW));
    expect(readSession(S, c.replace(/=\d/, d => '=' + (+d[1] + 1) % 10), NOW)).toBeNull();
    for (const x of [undefined, '', 'money_session=', 'money_session=garbage']) expect(readSession(S, x, NOW)).toBeNull();
    expect(readSession(S, c, NOW + 13 * 3600)).toBeNull();
    expect(readSession({ ...S, password: 'new password' }, c, NOW)).toBeNull();
    expect(readSession({ ...S, token: 'new token' }, c, NOW)).toBeNull();
  });
  it('lets nobody in without a DASH_PASSWORD', () => {
    const none = { ...S, password: '' };
    expect(readSession(none, value(issue(none, true, false, NOW)), NOW)).toBeNull();
  });
  it('renews a session once half its time is gone', () => {
    const c = value(issue(S, true, false, NOW)), later = NOW + 16 * 86400;
    expect(renewal(S, c, false, NOW)).toBeNull();
    const fresh = renewal(S, c, false, later)!;
    expect(fresh).toContain('; Max-Age=2592000');
    expect(readSession(S, value(fresh), later)).toMatchObject({ exp: later + 30 * 86400, keep: true, id: readSession(S, c, NOW)!.id });
  });
  it('signs out by replacing the cookie with one that has ended', () => { expect(setCookie('', 0, false)).toMatch(/^money_session=; .*Max-Age=0/); });
  // Whoever signed in on version 2.9 or older stays signed in after the update
  it('still takes the cookies of version 2.9 and older, signed the same way but without a device id', () => {
    const mac = (key: string, s: string) => createHmac('sha256', key).update(s).digest('base64url'), v = `${NOW + 1000}.1`;
    const old = `${v}.${mac(mac(S.token, 'money-session\n' + S.password), v)}`;
    expect(makeToken(S, NOW + 1000, true)).toBe(old);
    expect(readSession(S, 'money_session=' + old, NOW)).toMatchObject({ exp: NOW + 1000, keep: true });
    expect(readSession(S, value(renewal(S, 'money_session=' + old, false, NOW)!), NOW)!.id).toBe(readSession(S, 'money_session=' + old, NOW)!.id);
  });
});
