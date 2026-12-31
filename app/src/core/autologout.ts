import { showLogin, signOut } from './auth';
import { App, el } from './base';
import { LS } from './helpers';

/* Signing out by itself after a while without input (Settings → Privacy & devices). Off unless chosen, and per device unless ticked under What syncs.
   The time of the last input is kept in storage, so it counts across tabs and while the app is closed. */
export const AUTO_OUT: [number, string][] = [[0, 'Never'], [5, 'After 5 minutes'], [15, 'After 15 minutes'], [30, 'After 30 minutes'], [60, 'After 1 hour'], [240, 'After 4 hours']];
export const AUTO_OUT_MSG = 'Signed out because the app wasn’t used for a while.';
export const autoOut = () => { const m = +LS.get('autoOut', 0); return AUTO_OUT.some(([v]) => v === m) ? m : 0; };
export const noteActive = () => { if (autoOut()) LS.set('activeAt', Date.now()); };
export const forgetActive = () => LS.set('activeAt', 0);
export function idleTooLong() {
  const m = autoOut(), at = +LS.get('activeAt', 0);
  return !!m && !!at && Date.now() - at >= m * 60000;
}
// The sign-in screen covers the page at once; what floats above it is closed too
function leave() {
  void signOut();      // offline it can't reach the server: the time stays old, so opening the app tries again
  showLogin(AUTO_OUT_MSG);
  if (App.closePalette) App.closePalette();
  document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach(d => { d.dispatchEvent(new Event('cancel', { cancelable: true })); d.close(); });
  document.querySelectorAll('.ctx').forEach(n => n.remove());
  el('toast').textContent = '';
}
// True when this signed the app out
export function checkIdle() {
  if (el('app').hidden || !idleTooLong()) return false;
  leave(); return true;
}
// Input counts only if the time isn't up already: the first touch after a sleeping computer wakes must not restart it
function used() {
  if (el('app').hidden || checkIdle() || !autoOut()) return;
  if (Date.now() - +LS.get('activeAt', 0) >= 5000) noteActive();
}
for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']) document.addEventListener(type, used, { capture: true, passive: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkIdle(); });
addEventListener('pageshow', () => checkIdle());
addEventListener('online', () => { if (el('app').hidden && idleTooLong()) void signOut(); });
setInterval(checkIdle, 15000);
