import { AuthError, CACHE, PAGES, dropSavedCopies } from './api';
import { App, S, el } from './base';
import { closeDrawer, errText, formError, toast } from './dom';
import { passkeyHere, passkeyLabel, passkeyOffered, passkeyProof, setPasskeyHere } from './passkey';

/* Signing in and out, and what happens when Firefly or the session check says no.
   The server keeps the session in an HttpOnly cookie that scripts can't read (see gateway/session.ts), so the page
   only remembers whether you ticked "Keep me signed in", which decides how long the session lasts. */

const SESSION = '/api/money-session', FLAG = 'moneySignedIn';
export function rememberedSignIn() { try { return localStorage.getItem(FLAG) === '1'; } catch (e) { return false; } }
function setRemembered(on: boolean) { S.remember = on; try { if (on) localStorage.setItem(FLAG, '1'); else localStorage.removeItem(FLAG); } catch (e) { /* storage blocked */ } }
let signingOut: Promise<unknown> = Promise.resolve();
export const signIn = (password: string, remember: boolean) => enter(SESSION, { password }, remember, 'That password isn’t right.');
// With the device's fingerprint, face or PIN (core/passkey.ts)
export async function signInPasskey(remember: boolean) {
  const proof = await passkeyProof();
  try { await enter('/api/money-passkey', proof, remember, 'That no longer works here. Use the password, then set it up again in Settings.'); setPasskeyHere(proof.id); }
  catch (e) { if (e instanceof AuthError) setPasskeyHere(''); throw e; }
}
async function enter(path: string, proof: Record<string, string>, remember: boolean, refused: string) {
  await signingOut;      // or the sign-out's cookie could land after this sign-in's
  const r = await fetch(path, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json', 'X-Money': '1' }, body: JSON.stringify({ ...proof, remember: !!remember }) });
  if (r.status === 401) throw new AuthError(refused);
  if (r.status === 429) throw new Error('Too many sign-in attempts. Wait a minute, then try again.');
  if (!r.ok) throw new Error('Couldn’t sign in (' + r.status + ').');
  S.signedIn = true; setRemembered(!!remember);
}
// Ends the session on the server. Resolves false when that didn't happen (offline, server down): the cookie is
// then still good, so the caller must not pretend you're signed out.
export function signOut(): Promise<boolean> {
  const p = fetch(SESSION, { method: 'DELETE', cache: 'no-store', headers: { 'X-Money': '1' } }).then(r => r.ok, () => false);
  signingOut = p;
  return p;
}
export const SIGN_OUT_FAILED = 'Couldn’t sign out of the server. Try again when online.';
// Up to v1.1 the page kept the password itself (localStorage with "Keep me signed in", else sessionStorage).
// Trade it for a session once and delete it, so updating doesn't sign anyone out. When offline, try again next time.
export async function migrateSavedPassword() {
  let k = '', kept = false;
  try { k = localStorage.getItem('moneyKey') || ''; kept = !!k; k = k || sessionStorage.getItem('moneyKey') || ''; } catch (e) { return; }
  if (!k) return;
  if (kept) setRemembered(true);
  try { await signIn(k, kept); } catch (e) { if (!(e instanceof AuthError)) return; }
  try { localStorage.removeItem('moneyKey'); sessionStorage.removeItem('moneyKey'); } catch (e) { /* ignore */ }
}
// Everything this tab knows (and any copy an earlier version saved) goes when the sign-in screen shows.
function forgetDeviceData() {
  CACHE.clear(); PAGES.clear(); dropSavedCopies(); S.signedIn = false; setRemembered(false);
}
export function showLogin(msg?: string) {
  const kept = !!App.keepTyped && App.keepTyped();
  closeDrawer(); S.lists = null; forgetDeviceData();
  el('app').hidden = true; el('login').hidden = false;
  const e = el('loginErr'); e.hidden = !msg; e.textContent = msg ? msg + (kept ? ' The transaction you were typing is kept.' : '') : '';
  el<HTMLInputElement>('loginPw').value = ''; el<HTMLInputElement>('loginPw').focus();
  void offerPasskey();
}
// The button for it shows when one was set up at this address. Where it was used before it is there at once and focused, so Enter is enough and a phone's keyboard stays away.
async function offerPasskey() {
  const b = el('loginBio'), known = !!passkeyHere();
  b.querySelector('span')!.textContent = passkeyLabel(); b.hidden = !known; if (known) b.focus();
  const on = await passkeyOffered(); b.hidden = !on;
  if (!on && known && !el('login').hidden) el('loginPw').focus();
}
export async function withAuth<T>(fn: () => Promise<T>) { try { return await fn(); } catch (e) { if (e instanceof AuthError) return showLogin(e.message); toast(errText(e), true); } }
export async function busy(btn: HTMLButtonElement | null | undefined, fn: () => Promise<unknown>) {
  if (btn) { btn.disabled = true; btn.dataset.l = btn.textContent; btn.textContent = 'Saving…'; }
  try { await fn(); } catch (e) { if (e instanceof AuthError) return showLogin(e.message); formError(errText(e)); }
  finally { if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = btn.dataset.l!; } }
}
