import { AuthError, api, dropSavedCopies } from './api';
import { SIGN_OUT_FAILED, migrateSavedPassword, rememberedSignIn, showLogin, signIn, signInPasskey, signOut } from './auth';
import { AUTO_OUT_MSG, forgetActive, idleTooLong, noteActive } from './autologout';
import { App, S, el, nowMonth } from './base';
import { startBatching } from './batch';
import { closeDrawer, toast } from './dom';
import { lists } from './lists';
import { hashWith, parseHash, route } from './router';
import { collectTx, newTx, renderTxForm } from '../features/txform';

/* ================= Login / boot ================= */
// Opening on the Overview, its reads go to the server in one request (core/batch.ts)
function firstPage() {
  const done = parseHash().name ? null : startBatching();
  void route().finally(() => done?.());
}
function showApp() {
  S.lastRefresh = S.lastRefresh || Date.now(); el('login').hidden = true; el('app').hidden = false; el('fab').hidden = false; firstPage();
  // What's new waits a moment for the settings: it may have been seen on another device
  void Promise.race([App.syncPrefs?.(), new Promise(r => setTimeout(r, 3000))]).then(() => { if (S.signedIn && App.whatsNew) App.whatsNew(); });
  if (App.startedInit) App.startedInit(); openAddShortcut();
  if (App.reopenKept) void App.reopenKept().catch(() => {}); void aboutServer();
}
// What the server tells only someone signed in: where Firefly is, for "Open Firefly III" in the menu, and whether the password is a short one (Settings → Privacy & devices)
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
async function letIn(btn: HTMLButtonElement, by: (remember: boolean) => Promise<void>) {
  btn.disabled = true;
  try { await by(el<HTMLInputElement>('loginRemember').checked); el<HTMLInputElement>('loginPw').value = ''; noteActive(); showApp(); }
  catch (e) { el('loginErr').hidden = false; el('loginErr').textContent = (e as Error).message; }
  finally { btn.disabled = false; }
}
el('loginForm').onsubmit = ev => {
  ev.preventDefault();
  void letIn((ev.target as HTMLElement).querySelector<HTMLButtonElement>('button[type=submit]')!, keep => signIn(el<HTMLInputElement>('loginPw').value, keep));
};
el('loginBio').onclick = () => void letIn(el<HTMLButtonElement>('loginBio'), signInPasskey);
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
  if (idleTooLong()) { await signOut(); showLogin(AUTO_OUT_MSG); return; }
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
  signOut: async () => { if (await signOut()) { forgetActive(); showLogin(); } else toast(SIGN_OUT_FAILED); },
  // Small steps that markup handlers used to write inline (see events.js)
  go: (h: string) => { location.hash = h; },
  submit: (id: string) => el<HTMLFormElement>(id).requestSubmit(),
  print: () => window.print(),
  removeRow: (b: HTMLElement) => b.closest('.editor-row')!.remove(),
  palBackdrop: (e: Event, box: HTMLElement) => { if (e.target === box) App.closePalette(); },
  nlKey: (e: KeyboardEvent, input: HTMLInputElement) => {
    if (e.isComposing) return;
    const plain = !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey;
    if ((e.key === 'Enter' || e.key === 'Tab') && plain && App.nlAccept(input)) e.preventDefault();      // takes the name offered; the next one saves, or moves on
    else if (e.key === 'Enter') { e.preventDefault(); App.nlParse(input.value, true); }
  },
  linkKey: (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); App.findLink(); } },
  rulesSearch: (f: HTMLFormElement & { q: HTMLInputElement }) => { const q = f.q.value.trim(); location.hash = '#/rules' + (q ? '?q=' + encodeURIComponent(q) : ''); },
  reportsRange: (f: HTMLFormElement & { s: HTMLInputElement, e: HTMLInputElement }) => { location.hash = hashWith({ start: f.s.value, end: f.e.value, preset: '' }); },
  nativeSettings: () => window.webkit.messageHandlers.native.postMessage('settings'),
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module './base' { interface AppApi extends Methods {} }
