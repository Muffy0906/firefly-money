import { html } from './html';
import { AuthError, PAGES, api, dropSavedCopies } from './api';
import { SIGN_OUT_FAILED, migrateSavedPassword, rememberedSignIn, showLogin, signIn, signOut } from './auth';
import { App, S, el, nowMonth } from './base';
import { startBatching } from './batch';
import { closeDrawer, toast, vt } from './dom';
import { lists } from './lists';
import { hashWith, parseHash, route } from './router';
import { applyCustom, autoThemeNow, currentTheme, shownAs, shownTheme, wearTheme } from './themevars';
import { LS } from './helpers';
import { THEMES, themeButtons, rememberAccent, tryRows } from './themepick';
import { collectTx, newTx, renderTxForm } from '../features/txform';

/* ================= Login / boot ================= */
// Opening on the Overview, its reads go to the server in one request (core/batch.ts)
function firstPage() {
  const done = parseHash().name ? null : startBatching();
  void route().finally(() => done?.());
}
function showApp() {
  S.lastRefresh = S.lastRefresh || Date.now(); el('login').hidden = true; el('app').hidden = false; el('fab').hidden = false; firstPage();
  if (App.syncPrefs) App.syncPrefs(); if (App.whatsNew) App.whatsNew(); if (App.startedInit) App.startedInit(); openAddShortcut();
  if (App.reopenKept) void App.reopenKept().catch(() => {}); void aboutServer();
}
// What the server tells only someone signed in: where Firefly is, for "Open Firefly III" in the menu, and whether the password is a short one (Settings → Devices)
async function aboutServer() {
  try {
    const r = await fetch('/api/money-about', { cache: 'no-store', headers: { 'X-Money': '1' } }); if (!r.ok) return;
    const x: { firefly?: string, shortPassword?: boolean } = await r.json(), a = el('ffLink');
    S.shortPassword = !!x.shortPassword;
    if (/^https?:\/\//.test(x.firefly || '')) { a.setAttribute('href', x.firefly!); a.hidden = false; }
  } catch { /* can't be reached: no link this time */ }
}
// The Home Screen shortcut "Add expense" opens /?add=1: straight to a blank new expense with the quick-add field focused
function openAddShortcut() {
  if (!/[?&]add=1\b/.test(location.search)) return;
  history.replaceState(null, '', location.pathname + location.hash);
  void lists().then(() => { newTx(); const q = el<HTMLInputElement>('nlq'); if (q) q.focus(); }).catch(() => {});
}
el('loginForm').onsubmit = async ev => {
  ev.preventDefault();
  const btn = (ev.target as HTMLElement).querySelector<HTMLButtonElement>('button[type=submit]')!;
  btn.disabled = true;
  try { await signIn(el<HTMLInputElement>('loginPw').value, el<HTMLInputElement>('loginRemember').checked); el<HTMLInputElement>('loginPw').value = ''; showApp(); }
  catch (e) { el('loginErr').hidden = false; el('loginErr').textContent = (e as Error).message; }
  finally { btn.disabled = false; }
};
export { THEMES, themeButtons };
// The theme picker on the Settings page (the focus goes back to the chosen theme after it's redrawn)
function drawThemes() {
  document.querySelectorAll('.tpick').forEach(t => {
    const had = t.contains(document.activeElement);
    t.outerHTML = String(themeButtons());
    if (had) document.querySelector<HTMLElement>('.tpick .tp.on')?.focus();
  });
}
// Choosing a theme yourself ends "Change theme by time of day", which would otherwise switch it back within a minute
function autoOff() { const a = LS.get('autoTheme', null); if (a && a.on) { LS.set('autoTheme', { ...a, on: false }); if (App.drawAutoTheme) App.drawAutoTheme(); } }
export function setTheme(k: string, save = true) {
  if (k === currentTheme() && shownAs(k) === shownTheme()) return;
  if (save) { rememberAccent(currentTheme()); rememberAccent(k); autoOff(); }
  const apply = () => {
    wearTheme(k);
    applyCustom(k);
    drawThemes();
    // a Settings page kept for going back would still show the old theme's picker
    [...PAGES.keys()].forEach(p => { if (p.startsWith('settings/')) PAGES.delete(p); });
    if (App.drawThemeCustom) App.drawThemeCustom();
  };
  if (save) try { localStorage.setItem('moneyTheme', k); } catch (e) { /* storage blocked */ }
  const t = vt('theme', apply);
  if (t) {           // reveal the new theme as a circle growing from where you tapped
    const x = S.lastPtr ? S.lastPtr.x : innerWidth / 2, y = S.lastPtr ? S.lastPtr.y : innerHeight / 2;
    const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    t.ready.then(() => document.documentElement.animate({ clipPath: ['circle(0 at ' + x + 'px ' + y + 'px)', 'circle(' + r + 'px at ' + x + 'px ' + y + 'px)'] },
      { duration: 520, easing: 'cubic-bezier(.4,0,.2,1)', pseudoElement: '::view-transition-new(root)' })).catch(() => {});
  }
}
/* ---------- Try a theme on: browse any page in it, then Save or Cancel ----------
   The picker previews without saving (a reload also drops it). The bar stays on every page until you choose. */
let tryBase: string | null = null;
const savedTheme = () => { try { return localStorage.getItem('moneyTheme') || 'auto'; } catch (e) { return 'auto'; } };
const themeLabel = (k: string) => k === 'auto' ? 'Auto' : (THEMES.find(t => t[0] === k) || [k, k])[1];
function tryBar(on: boolean, cur = currentTheme()) {
  let b = document.getElementById('themeTry');
  if (!on) { if (b) b.remove(); return; }
  if (!b) { b = document.createElement('div'); b.id = 'themeTry'; b.setAttribute('role', 'region'); b.setAttribute('aria-label', 'Theme preview'); document.body.appendChild(b); }
  // Redrawn on every pick: each row keeps its scroll, the chosen chip stays in sight and keeps the focus
  const keep = [...b.querySelectorAll('.tt-sw')].map(r => r.scrollLeft), had = b.querySelector('.tt-sw')?.contains(document.activeElement) ? 0 : b.querySelectorAll('.tt-sw')[1]?.contains(document.activeElement) ? 1 : -1;
  b.innerHTML = String(html`<div class="tt-row"><span class="tt-msg"><strong>${
    themeLabel(cur)
    }</strong><span>Preview. Browse, then save.</span></span><button type="button" class="btn small" data-onclick="App.cancelTheme()">Cancel</button><button type="button" class="btn small primary" data-onclick="App.saveTheme()">Save</button></div>${
    tryRows(cur)}`);
  b.querySelectorAll<HTMLElement>('.tt-sw').forEach((r, i) => {
    r.scrollLeft = keep[i] || 0;
    const on = r.querySelector<HTMLElement>('.on');
    on?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (i === had) on?.focus();
  });
}
function tryTheme(k: string) {
  if (tryBase === null) tryBase = savedTheme();
  if (k === tryBase) { cancelTheme(); return; }
  setTheme(k, false); tryBar(true, k);
}
function saveTheme() {
  const k = currentTheme(); tryBase = null; tryBar(false);
  rememberAccent(k); autoOff(); try { localStorage.setItem('moneyTheme', k); } catch (e) { /* storage blocked */ }
  toast('Theme saved');
}
function cancelTheme() { const k = tryBase; tryBase = null; tryBar(false); if (k !== null) setTheme(k, false); }
// Time-of-day theme: checked every minute (and when the app comes back), never while you are trying a theme on
function autoTick() { const k = autoThemeNow(); if (k && tryBase === null && k !== currentTheme()) setTheme(k, false); }
setInterval(autoTick, 60000); document.addEventListener('visibilitychange', () => { if (!document.hidden) autoTick(); }); setTimeout(autoTick, 0);
// Soft on Auto turns with the device (checked again when the app comes back, in case it changed while it was away)
function followDevice() { if (currentTheme() === 'soft-auto') setTheme('soft-auto', false); }
try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', followDevice); } catch (e) { /* an old browser: only when the app comes back */ }
document.addEventListener('visibilitychange', () => { if (!document.hidden) followDevice(); });
document.addEventListener('pointerdown', e => { S.lastPtr = { x: e.clientX, y: e.clientY }; }, true);
// Remember which account name was clicked: it grows into the next page's title (core/turn.ts)
document.addEventListener('click', e => {
  const src = (e.target as HTMLElement).closest && (e.target as HTMLElement).closest('a[href^="#/account/"], tr[data-onclick*="#/account/"]');
  const node = src && (src.matches('.name, .nm, a.desc') ? src : src.querySelector('.name, .nm, a.desc'));
  S.vtFrom = node ? { node, t: Date.now() } : null;
}, true);
window.addEventListener('hashchange', () => { const instant = S.tabNav; S.tabNav = false; if (!el('app').hidden) route({ nav: true, instant }); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && el('drawer').classList.contains('open') && !el<HTMLDialogElement>('confirm').open) { e.preventDefault(); App.closeDrawerAsk ? App.closeDrawerAsk() : closeDrawer(); } });
(async function boot() {
  await migrateSavedPassword();
  S.remember = rememberedSignIn(); S.signedIn = false;      // the saved flag only says how long to stay in: the server says whether you are
  dropSavedCopies();      // left by versions that kept a copy of your data on the device
  try { await api('/about'); S.signedIn = true; showApp(); }
  catch (e) { if (e instanceof AuthError) showLogin(S.remember ? 'Please sign in again.' : ''); else { showApp(); addEventListener('online', () => { api('/about', { fresh: true }).then(() => { S.signedIn = true; void aboutServer(); }, () => {}); }, { once: true }); } }
})();

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  reload: route,
  newTx: async () => { await lists(); newTx(); },
  newTxFor: async (id: string) => { await lists(); newTx({ account: id }); },
  newTxWith: async (preset: Parameters<typeof newTx>[0]) => { await lists(); newTx(preset); },
  txType: (t: string) => { collectTx(); S.form.type = t; if (t === 'transfer' && !S.form.dst) S.form.src = S.form.main; renderTxForm(); },
  search: (q: string) => { location.hash = hashWith({ search: q.trim(), page: '' }); },
  allTime: () => { S.all = true; route({ nav: true }); },
  // An account's range buttons; "Month" also leaves All time in the month selector
  pickRange: (h: string) => { if (h.includes('range=month')) S.all = false; if (location.hash === h) route(); else location.hash = h; },
  thisMonth: () => { if (S.all) { S.all = false; return route({ nav: true }); } const [y, m] = nowMonth(); S.vtDir = (S.y - y) * 12 + S.m - m > 0 ? 'prev' : 'next'; S.y = y; S.m = m; route(); },
  // (Reports shows this month while All time is picked, so stepping from there leaves All time)
  shiftMonth: (d: number) => { if (S.all) { S.all = false; [S.y, S.m] = nowMonth(); } S.vtDir = d > 0 ? 'next' : 'prev'; S.m += d; const x = new Date(S.y, S.m, 1); S.y = x.getFullYear(); S.m = x.getMonth(); route({ nav: true }); },
  setTheme,
  tryTheme,
  saveTheme,
  cancelTheme,
  signOut: async () => { if (await signOut()) showLogin(); else toast(SIGN_OUT_FAILED); },
  // Small steps that markup handlers used to write inline (see events.js)
  go: (h: string) => { location.hash = h; },
  submit: (id: string) => el<HTMLFormElement>(id).requestSubmit(),
  print: () => window.print(),
  removeRow: (b: HTMLElement) => b.closest('.editor-row')!.remove(),
  palBackdrop: (e: Event, box: HTMLElement) => { if (e.target === box) App.closePalette(); },
  nlKey: (e: KeyboardEvent, input: HTMLInputElement) => { if (e.key === 'Enter') { e.preventDefault(); App.nlParse(input.value, true); } },
  linkKey: (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); App.findLink(); } },
  rulesSearch: (f: HTMLFormElement & { q: HTMLInputElement }) => { const q = f.q.value.trim(); location.hash = '#/rules' + (q ? '?q=' + encodeURIComponent(q) : ''); },
  reportsRange: (f: HTMLFormElement & { s: HTMLInputElement, e: HTMLInputElement }) => { location.hash = hashWith({ start: f.s.value, end: f.e.value, preset: '' }); },
  nativeSettings: () => window.webkit.messageHandlers.native.postMessage('settings'),
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module './base' { interface AppApi extends Methods {} }
