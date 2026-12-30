/* Sign-in sessions: <expiry>.<keep 0|1>.<device id>.<HMAC>, signed with a key made from DASH_PASSWORD and FIREFLY_TOKEN.
   The id lets one device be signed out (devices.ts). Cookies from version 2.9 and older have no id and are still accepted:
   theirs is worked out from the cookie, and the next renewal puts it in. */
import { createHmac, randomBytes } from 'node:crypto';

export const KEEP = 30 * 86400, BRIEF = 12 * 3600;
export const mac = (key: string, s: string) => createHmac('sha256', key).update(s).digest('base64url');
// Both sides go through the same HMAC first, so the comparison takes as long whatever the inputs are
export function same(a: string, b: string) {
  const x = mac('money-compare', a), y = mac('money-compare', b);
  let d = 0; for (let i = 0; i < x.length; i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return d === 0;
}
export type Secrets = { password: string, token: string };
export const signingKey = (s: Secrets) => mac(s.token, 'money-session\n' + s.password);
export const newId = () => randomBytes(12).toString('base64url');
export const makeToken = (s: Secrets, exp: number, keep: boolean, id = '') => { const v = `${exp}.${keep ? 1 : 0}${id ? '.' + id : ''}`; return `${v}.${mac(signingKey(s), v)}`; };
export type Session = { exp: number, keep: boolean, id: string };
export function readSession(s: Secrets, cookie: string | undefined, now = Math.floor(Date.now() / 1000)): Session | null {
  const t = /(?:^|;\s*)money_session=([^;]*)/.exec(cookie || '')?.[1] || '';
  const m = /^(\d{1,12})\.([01])(?:\.([\w-]{16}))?\.[\w-]{43}$/.exec(t);
  if (!m || !s.password || +m[1] <= now || !same(t, makeToken(s, +m[1], m[2] === '1', m[3]))) return null;
  return { exp: +m[1], keep: m[2] === '1', id: m[3] || mac(signingKey(s), 'device\n' + t).slice(0, 16) };
}
export function setCookie(value: string, maxAge: number | undefined, https: boolean) {
  return `money_session=${value}; Path=/api/; HttpOnly; SameSite=Strict${maxAge === undefined ? '' : '; Max-Age=' + maxAge}${https ? '; Secure' : ''}`;
}
export function issue(s: Secrets, keep: boolean, https: boolean, now = Math.floor(Date.now() / 1000), id = newId()) {
  const life = keep ? KEEP : BRIEF;
  return setCookie(makeToken(s, now + life, keep, id), keep ? life : undefined, https);
}
// A fresh cookie for the same device once less than half of the session's time is left, else null
export function renewal(s: Secrets, cookie: string | undefined, https: boolean, now = Math.floor(Date.now() / 1000)) {
  const x = readSession(s, cookie, now);
  return x && x.exp - now < (x.keep ? KEEP : BRIEF) / 2 ? issue(s, x.keep, https, now, x.id) : null;
}
