import { type Html, html, htmlList, raw } from './html';
import { App, S, type State, el, fmtDate, fmtDay, monthRange, nowMonth } from './base';
import { BUZZ_DELETE, buzz } from './haptics';
import { t } from './spanish';

/* ================= UI plumbing ================= */
const ICONS: Record<string, Html> = {
  spark: html`<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/>`,
  overview: html`<path class="p1" d="M3 12l9-8 9 8"/><path d="M5 10v10h14V10"/>`,
  transactions: html`<path class="p1" d="M4 7h13M13 3l4 4-4 4"/><path class="p2" d="M20 17H7M11 13l-4 4 4 4"/>`,
  accounts: html`<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/><path class="p1" d="M7 15h3"/>`,
  budgets: html`<circle cx="12" cy="12" r="9"/><path class="p1" d="M12 3v9l6 5"/>`,
  plus: html`<path d="M12 5v14M5 12h14"/>`,
  more: html`<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>`,
  categories: html`<path class="p1" d="M4 4h7v7H4z"/><path class="p2" d="M13 4h7v7h-7z"/><path class="p3" d="M4 13h7v7H4z"/><path class="p4" d="M13 13h7v7h-7z"/>`,
  bills: html`<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path class="p1" pathLength="1" d="M9 8h6"/><path class="p2" pathLength="1" d="M9 12h6"/>`,
  forecast: html`<path class="p1" pathLength="1" d="M3 17l6-6 4 4 8-8"/><path class="p2" d="M15 7h6v6"/>`,
  loans: html`<path d="M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>`,
  rules: html`<path d="M4 6h10M4 12h16M4 18h7M17 4v4M11 16v4"/>`,
  review: html`<circle cx="12" cy="12" r="9"/><path class="p1" pathLength="1" d="M8 12.5l2.5 2.5L16 9.5"/>`,
  reports: html`<path class="p1" d="M4 20V10"/><path class="p2" d="M10 20V4"/><path class="p3" d="M16 20v-7"/><path d="M22 20H2"/>`,
  settings: html`<circle class="p2" cx="12" cy="12" r="3"/><path class="p1" d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>`,
  piggy: html`<path d="M5 11a7 6 0 0 1 13-2h2v4l-2 1-1 4h-3v-2h-4v2H7l-1-4a5 5 0 0 1-1-3z"/><circle cx="15" cy="11" r=".6"/>`,
  search: html`<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>`,
  scorecard: html`<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 16v-3M12 16V8M16 16v-5"/>`,
  year: html`<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4M12 11.5l1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.3-2.4 1.3.5-2.6-1.9-1.8 2.6-.4z"/>`,
  timeline: html`<path d="M12 2v20"/><circle cx="12" cy="6" r="2.2"/><circle cx="12" cy="14" r="2.2"/><path d="M14.5 6H20M4 14h5.5M14.5 14H18"/>`,
  eye: html`<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle class="p1" cx="12" cy="12" r="3"/>`,
  eyeoff: html`<path class="p1" pathLength="1" d="M3 3l18 18"/><path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6C3.8 8.3 2 12 2 12s3.6 7 10 7c1.6 0 3-.4 4.3-1M9.9 9.9a3 3 0 0 0 4.2 4.2"/>`,
  viewlist: html`<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>`,
  viewcal: html`<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/>`,
  density: html`<path d="M4 6h16M4 10h16M4 14h16M4 18h16"/>`,
  map: html`<path d="M12 21s7-5.6 7-11a7 7 0 1 0-14 0c0 5.4 7 11 7 11z"/><circle class="p1" cx="12" cy="10" r="2.5"/>`,
};
export const icon = (k: string) => html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg>`;
export const NAV = [['', 'Overview', 'overview'], ['forecast', 'Forecast', 'forecast'], ['transactions', 'Transactions', 'transactions'], ['review', 'To do', 'review'],
  ['accounts', 'Accounts', 'accounts'], ['loans', 'Loan planner', 'loans'],
  ['budgets', 'Budgets', 'budgets'], ['categories', 'Categories', 'categories'], ['bills', 'Bills', 'bills'],
  ['piggy', 'Piggy banks', 'piggy'], ['rules', 'Rules', 'rules'], ['year', 'Year in Money', 'year'], ['scorecard', 'Money scorecard', 'scorecard'], ['timeline', 'Timeline', 'timeline'], ['reports', 'Reports', 'reports'], ['settings', 'Settings', 'settings']];
// Pages that share a top-level menu item. The first page of each hub is its menu item; the others are tabs on every page of the hub
// (every address still works, and the search finds each page by name)
export const HUBS: Record<string, [string, string][]> = {
  budgets: [['budgets', 'Budgets'], ['piggy', 'Piggy banks']],
  forecast: [['forecast', 'Forecast'], ['loans', 'Loan planner']],
  reports: [['reports', 'Reports'], ['year', 'Year in Money'], ['timeline', 'Timeline'], ['scorecard', 'Money scorecard']],
  categories: [['categories', 'Categories'], ['rules', 'Rules']],
};
export const hubOf = (r: string) => Object.keys(HUBS).find(h => HUBS[h].some(([p]) => p === r)) || (r === 'account' || r === 'reconcile' ? 'accounts' : r);
// How the sidebar and the phone's More menu group the pages (Settings sits at the bottom of the sidebar)
export const NAV_GROUPS: [string, string[]][] = [['', ['', 'transactions', 'review', 'reports']],
  ['Plan', ['budgets', 'bills', 'forecast']], ['Manage', ['accounts', 'categories']]];
// Pages that became part of another one, and which: their old addresses lead there (router.ts), and so does a tab you had for one
export const FOLDED: Record<string, string> = { inbox: 'review', places: 'review', unusual: 'review', recurring: 'bills', recap: 'reports', map: 'transactions', ask: '' };
// The scorecard page can be switched off in Settings; it then leaves the menus (the address still works)
// Pages you chose to hide from the menus (Settings → Appearance → Menu pages). Overview stays; the address and search still reach a hidden page.
export const navHidden = (): string[] => { try { const v = JSON.parse(localStorage.getItem('money.navHidden') || 'null'); return Array.isArray(v) ? v.filter(x => typeof x === 'string' && x !== '') : []; } catch (e) { return []; } };
// Your own order of the menu pages (Settings → Appearance → Menu pages), applied within each group
export const navOrder = (): string[] => { try { const v = JSON.parse(localStorage.getItem('money.navOrder') || 'null'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []; } catch (e) { return []; } };
// The three pages in the phone's tab bar (the + and More stay)
export const TAB_DEFAULT = ['', 'transactions', 'budgets'];
export const tabPages = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem('money.tabs') || 'null');
    if (Array.isArray(v) && v.length === 3)
      return [...new Set([...v.map(x => FOLDED[x] ?? x).filter(x => NAV.some(n => n[0] === x)), ...TAB_DEFAULT])].slice(0, 3);
  } catch (e) { /* storage blocked */ }
  return TAB_DEFAULT;
};
export const navGroups = (): [string, string[]][] => {
  let off = false; try { off = localStorage.getItem('money.scorecardPage') === 'false'; } catch (e) { /* storage blocked */ }
  const hid = navHidden(); const ord = navOrder();
  return NAV_GROUPS.map(([title, rs]): [string, string[]] => [title ? t(title) : title,
      rs.filter(r => !(off && r === 'scorecard') && !hid.includes(r)).sort((a, b) => (ord.indexOf(a) + 1 || 99) - (ord.indexOf(b) + 1 || 99))])
    .filter(([title, rs]) => rs.length || !title);
};
// A page's address, its name and its icon. The name is the same in the menu, the phone's tab bar, the search and the page's own title
export const navItem = (r: string): string[] => { const n = NAV.find(x => x[0] === r)!; return [n[0], t(n[1]), n[2]]; };
// The tabs across the top of a hub's pages (nothing on a page that stands alone)
export const hubTabs = (on: string) => {
  const t = HUBS[hubOf(on)];
  return t ? html`<div class="tabs" role="tablist" aria-label="${t[0][1]}">${
    htmlList(t.map(([r, label]) => html`<a href="#/${r}" role="tab" class="${r === on ? 'on' : ''}" aria-selected="${r === on ? 'true' : 'false'}">${
      label}</a>`))
    }</div>` : '';
};
// A compact icon toggle for how a page shows its content (list or calendar…), for among the buttons in its title row.
// Its own buttons are viewBtn()s (the markup keeps a literal App.x() handler).
export const viewSwitch = (label: string, buttons: Html) => html`<div class="seg vsw" role="group" aria-label="${label}">${buttons}</div>`;
export const viewBtn = (on: boolean, ic: string, label: string, click: Html) => html`<button type="button" class="${on ? 'on' : ''}" aria-pressed="${on ? 'true' : 'false'}" aria-label="${label}" title="${label}" ${click}>${icon(ic)}</button>`;
// Lights one choice of a tab row or segmented control
export function light(c: Element, at: number) {
  c.querySelectorAll(':scope > :is(button, a)').forEach((x, i) => {
    x.classList.toggle('on', i === at);
    for (const a of ['aria-selected', 'aria-pressed']) if (x.hasAttribute(a)) x.setAttribute(a, String(i === at));
  });
}
// A choice lit ahead of its page (features/pill.ts) goes back before that page is put away, so the copy kept is true
export function unpick(root: Element) {
  [root, ...root.querySelectorAll('[data-picked]')].forEach(c => {
    const at = (c as HTMLElement).dataset?.picked;
    if (at === undefined) return;
    light(c, +at); delete (c as HTMLElement).dataset.picked;
  });
}
// The way back from a page that sits under another: one button, in the same place above the title on every page
export const backLink = (href: string, label: string) => html`<p class="back-row"><a class="back" href="${href}">${ICON_PREV}<span>${label}</span></a></p>`;
export function drawNav(active: string) {
  const on = hubOf(active), cur = NAV.find(n => n[0] === active) || NAV.find(n => n[0] === on);
  document.title = cur && cur[0] ? cur[1] + ' · Money' : 'Money';      // one title per page, for the tab, history and bookmarks
  const a = (r: string) => { const [, label, ic] = navItem(r); return html`<a href="#/${r}" class="${r === on ? 'on' : ''}" title="${label}" data-ic="${ic}" data-onmouseenter="App.prefetch('${r}')">${icon(ic)}<span>${label}</span></a>`; };
  // Drawn once, then only the lit item changes: the links keep their hover, focus and tap state, and nothing under the pointer is replaced
  const nav = el('nav'), foot = el('navFoot'), groups = navGroups();
  const sig = groups.map(([t, rs]) => t + ':' + rs.join(',')).join('|') + '#' + document.documentElement.lang;
  if (nav.dataset.sig !== sig || !nav.firstElementChild) {
    nav.innerHTML = String(htmlList(groups.map(([title, rs]) => html`${title ? html`<div class="nav-h">${title}</div>` : ''}${htmlList(rs.map(a))}`)));
    foot.innerHTML = String(a('settings')); nav.dataset.sig = sig;
  }
  for (const link of [...nav.querySelectorAll('a'), ...foot.querySelectorAll('a')]) {
    const lit = link.getAttribute('href') === '#/' + on || (on === '' && link.getAttribute('href') === '#/');
    link.classList.toggle('on', lit);
  }
  if (window.App && App.drawTabbar) App.drawTabbar(on);
}
let toastTimer: ReturnType<typeof setTimeout> | undefined;
// A message about something that failed stays until it is dismissed (button, tap or Esc); a status message fades by itself
const FAILED = /couldn’t|could not|didn’t|can’t|failed|error|went wrong|not accept|timed out|timeout/i;
export function toast(msg: string, failed = FAILED.test(msg)) {
  const t = el('toast'); t.textContent = msg; clearTimeout(toastTimer);
  t.classList.toggle('sticky', failed);
  t.setAttribute('role', failed ? 'alert' : 'status'); t.setAttribute('aria-live', failed ? 'assertive' : 'polite');   // a failure is announced at once, a status politely
  if (failed) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'toast-x'; b.textContent = 'Dismiss';
    b.onclick = () => t.classList.remove('show', 'sticky'); t.appendChild(b);
  }
  t.classList.add('show');
  if (!failed) toastTimer = setTimeout(() => t.classList.remove('show'), Math.min(8000, 2600 + msg.length * 60));   // longer messages stay long enough to read
}
document.addEventListener('keydown', e => { const t = document.getElementById('toast'); if (e.key === 'Escape' && t && t.classList.contains('sticky')) t.classList.remove('show', 'sticky'); });
export function confirmBox(title: string, text: string, okLabel = 'Delete') {
  return new Promise<boolean>(res => {
    const d = el<HTMLDialogElement>('confirm');
    d.innerHTML = String(html`<h3>${title}</h3><p>${text}</p><div class="btns"><button class="btn" value="no">Cancel</button><button class="btn primary${/^(Delete|Remove|Unlink|Discard)$/.test(okLabel) ? ' danger' : ''}" value="yes">${okLabel}</button></div>`);
    d.querySelectorAll('button').forEach(b => b.onclick = () => { if (b.value === 'yes') buzz(BUZZ_DELETE); d.close(); res(b.value === 'yes'); });
    d.oncancel = () => res(false);
    d.showModal();
  });
}

/* ---------- View Transitions (animated morphs between states) ---------- */
export const VT_OK = !!document.startViewTransition && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
// Run a DOM update inside a view transition. kind sets a class on <html> so CSS can pick the animation.
export function vt(kind: string, update: () => void, setup?: () => void) {
  if (!VT_OK || document.hidden) { update(); return null; }
  const root = document.documentElement;
  if (S.vtRun) { try { S.vtRun.skipTransition(); } catch (e) { /* already done */ } }
  root.classList.add('vt-' + kind);
  if (setup) setup();
  let t: ViewTransition & { kind?: string };
  try { t = document.startViewTransition(update); } catch (e) { root.classList.remove('vt-' + kind); update(); return null; }
  S.vtRun = t;
  // The browser may skip or abort a transition (a newer one starts, the viewport or scrollbar changes size...).
  // The DOM update still happens, so that's expected, not an error. A real error in the update itself still surfaces.
  const quiet = () => {};
  t.ready.catch(quiet);
  t.updateCallbackDone.catch(e => { if (!(e instanceof DOMException)) setTimeout(() => { throw e; }); });
  t.finished.catch(quiet).then(() => { root.classList.remove('vt-' + kind); if (S.vtRun === t) S.vtRun = null; document.querySelectorAll<HTMLElement>('[data-vtn]').forEach(n => { n.style.viewTransitionName = ''; delete n.dataset.vtn; }); });
  return t;
}
// Parts of a transaction row that read the same in the sheet's header (payee, amount), so each can grow into its
// place there and back. A part whose text differs (a description vs. the payee's name) just goes with the row.
const same = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
export function heroParts(row: Element | null | undefined, h: State['drawerHero'] | null | undefined) {
  if (!row || !h) return [];
  const name = row.querySelector<HTMLElement>('.desc'), amt = row.querySelector<HTMLElement>('.amt > span:first-child') || row.querySelector<HTMLElement>('.amt');
  return [[name, 'txname', '.dhero h2', h.name], [amt, 'txamt', '.dhero .dh-amt', h.amount]]
    .filter(([e, , , t]) => e && same((e as HTMLElement).textContent, t as string))
    .map(([e, vtn, sel]) => ({ el: e as HTMLElement, vtn: vtn as string, sel: sel as string }));
}
export const vtName = (node: Element | null | undefined, name: string) => { if (node) { const n = node as HTMLElement; n.style.viewTransitionName = name; n.dataset.vtn = '1'; } };
// Drawer header "hero": the transaction's avatar, payee and amount, so the row can morph into it
function drawerHeroHtml(h: NonNullable<State['drawerHero']>) {
  return html`<div class="dhero" data-id="${h.id}">${h.av}<div class="dh-txt"><div class="eyebrow">${h.kicker}</div><h2>${h.name}</h2><div class="sub-s num"><span class="dh-amt">${h.amount}</span> · ${fmtDate(h.date)}</div></div></div>`;
}
export function openDrawer(title: string, bodyHtml: Html | string, footHtml?: Html | string) {
  const d = el('drawer'), wasOpen = d.classList.contains('open');
  S.drawerTok = (S.drawerTok || 0) + 1;
  let h = S.drawerHero;
  if (h && !(title === 'Loading…' || title === 'Transaction' || (S.form && S.form.id === h.id))) h = S.drawerHero = null;
  const keep = h && wasOpen && d.querySelector('.dhero[data-id="' + h.id + '"]');
  if (keep) {       // same transaction: keep the header node (it may be mid-animation) and swap the rest
    if (title !== 'Loading…') keep.querySelector('.eyebrow')!.textContent = title;
    d.querySelectorAll(':scope > .body, :scope > footer').forEach(n => n.remove());
    d.insertAdjacentHTML('beforeend', String(html`<div class="body" id="drawerBody">${bodyHtml}</div>${footHtml ? html`<footer>${footHtml}</footer>` : ''}`));
    return;
  }
  d.innerHTML = String(html`<div class="grab" aria-hidden="true"></div><header>${
    h ? drawerHeroHtml({ ...h, kicker: title === 'Loading…' ? h.kicker : title }) : html`<h2>${title}</h2>`
    }<button class="round" type="button" data-onclick="App.closeDrawerAsk()" aria-label="Close">${
    ICON_X}</button></header><div class="body" id="drawerBody">${bodyHtml}</div>${footHtml ? html`<footer>${footHtml}</footer>` : ''}`);
  if (!wasOpen) { S.drawerReturn = document.activeElement as HTMLElement | null; d.removeAttribute('data-dirty'); }
  d.setAttribute('aria-label', String(title === 'Loading…' && h ? h.name : title));
  d.classList.add('open'); d.setAttribute('aria-hidden', 'false'); d.inert = false; el('app').inert = true; el('scrim').classList.add('open');      // the page behind can't be tabbed into while the drawer is up
  if (!wasOpen) setTimeout(() => {
    const f = d.querySelector<HTMLElement>('input:not([type=hidden]):not([type=checkbox]):not([type=date]), select');
    if (f && innerWidth > 900) { f.focus(); return; }
    // On a phone the keyboard stays down, but focus still moves in so a screen reader lands on the sheet, not the inert page behind it
    const head = d.querySelector<HTMLElement>('header h2, header .dname, header');
    if (head && d.classList.contains('open')) { head.tabIndex = -1; head.focus({ preventScroll: true }); }
  }, 280);
}
// Typing in any drawer form other than the transaction form marks it, so Esc or a backdrop tap can ask before throwing the edits away
document.addEventListener('input', e => { const t = e.target as HTMLElement; if (t.closest && t.closest('#drawer form') && !t.closest('#txForm')) el('drawer').setAttribute('data-dirty', '1'); });
export const drawerDirty = () => el('drawer').getAttribute('data-dirty') === '1';
export function closeDrawer() {
  const d = el('drawer'), h = S.drawerHero;
  S.form = null; S.drawerHero = null; d.removeAttribute('data-dirty');
  const row = h && d.classList.contains('open') && VT_OK && document.querySelector<HTMLElement>('#view tr[data-gid="' + h.id + '"] .av');
  const my = S.drawerTok = (S.drawerTok || 0) + 1;
  const shut = () => {
    if (S.drawerTok !== my) return;
    d.classList.remove('open'); d.setAttribute('aria-hidden', 'true'); el('scrim').classList.remove('open'); el('app').inert = false;
    // Back to where it was opened from, or to its row in the list if a tap on that opened it or the list was drawn again since
    let back = S.drawerReturn; S.drawerReturn = null;
    if (h && (!back?.isConnected || back === document.body)) back = document.querySelector<HTMLElement>('#view tr[data-gid="' + h.id + '"] .open-row');
    if (back && back.isConnected && back.focus && d.contains(document.activeElement)) back.focus({ preventScroll: true });
    d.inert = true;   // off screen, so Tab skips its buttons
  };
  if (!row) return shut();
  // Morph the drawer's avatar back into its row while the drawer slides away
  const parts = heroParts(row.closest('tr'), h).map(p => ({ ...p, hero: d.querySelector<HTMLElement>(p.sel) }));
  vt('drawer-close', () => {
    const dav = d.querySelector<HTMLElement>('.dhero .av'); if (dav) dav.style.viewTransitionName = '';
    parts.forEach(p => { if (p.hero) p.hero.style.viewTransitionName = ''; });
    shut(); vtName(row, 'txav'); parts.forEach(p => { if (p.hero) vtName(p.el, p.vtn); });
  }, () => { vtName(d.querySelector('.dhero .av'), 'txav'); parts.forEach(p => vtName(p.hero, p.vtn)); });
}
export function formError(msg: string) {
  const b = el('drawerBody'); if (!b) return toast(msg);
  let e = b.querySelector('.form-err');
  if (!e) { e = document.createElement('div'); e.className = 'form-err'; b.prepend(e); }
  e.textContent = msg; b.scrollTop = 0;
}
// Icons for small round buttons: drawn, not text glyphs (× ‹ › sit on the font's baseline, so they land a pixel or two
// low, by an amount that depends on the system font)
const svgIcon = (d: string, w = 1.8) => raw(`<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`);
export const ICON_X = svgIcon('M3.5 3.5l9 9M12.5 3.5l-9 9');
export const ICON_PREV = svgIcon('M10 3L5 8l5 5');
export const ICON_NEXT = svgIcon('M6 3l5 5-5 5');
export const ICON_DOWN = svgIcon('M3 6l5 5 5-5');
// Today keeps its place (hidden) in the current month, so the arrows don't jump when you step to another month
// all: whether to offer All time (not on an account's page, which has its own All time tab)
// shown: the month to show whatever is picked (Reports, which counts All time as this month)
// fold: on a phone All time goes into the title row's ⋯ (see head)
export function monthNav(all = true, shown?: ReturnType<typeof monthRange>, fold = false) {
  if (S.all && !shown) return html`<div class="month"><span>All time</span><button class="btn small" style="margin-left:8px" data-onclick="App.thisMonth()">By month</button></div>`;
  const r = shown || monthRange(S.y, S.m), [ny, nm] = nowMonth();
  const ahead = (r.y - ny) * 12 + (r.m - nm);
  const isNow = ahead >= 12;   // allow planning up to a year ahead
  return html`<div class="month"><button class="round" data-onclick="App.shiftMonth(-1)" aria-label="Previous month">${
    ICON_PREV}</button><span title="${fmtDate(r.start)} – ${fmtDate(r.end)}"><i class="ml">${r.label}</i><i class="ms">${r.short} ${r.y}</i>${
    r.start.endsWith('-01') ? '' : html`<small class="cycle">${fmtDay(r.start)} – ${fmtDay(r.end)}</small>`
    }</span><button class="round" data-onclick="App.shiftMonth(1)" aria-label="Next month"${
    isNow ? ' disabled' : ''}>${ICON_NEXT}</button>${
    ahead !== 0 ? html`<button class="btn small go-today" style="margin-left:8px" data-onclick="App.thisMonth()">Today</button>`
      : html`<button class="btn small today-gap" style="margin-left:8px" aria-hidden="true" tabindex="-1" disabled>Today</button>`
    }${
    all ? html`<button class="btn small go-all" style="margin-left:8px"${fold ? raw(' data-fold') : ''} data-onclick="App.allTime()">All time</button>` : ''
    }</div>`;
}
// On a phone the actions marked data-fold live behind a ⋯ beside the title, and the one marked data-add="name" is a plain "New" there:
// the only + on a phone's screen is the round one that adds a transaction
function headTools(actions: string) {
  const add = /data-add="([^"]*)"/.exec(actions), fold = /<[^>]* data-fold[ >]/.test(actions);
  if (!add && !fold) return '';
  return html`<div class="head-tools">${
    fold ? html`<button type="button" class="btn" data-onclick="App.headMore()" aria-label="More actions" aria-haspopup="dialog">${icon('more')}</button>` : ''
    }${
    add ? html`<button type="button" class="btn add" data-onclick="App.headAdd()" aria-label="${raw(add[1])}">New</button>` : ''}</div>`;
}
// A short list to pick from, in the bottom sheet. A pick closes the sheet first, then runs.
type Pick = { label: string, on?: boolean, run: () => void };
let picks: Pick[] = [];
export function openMenu(title: string, groups: { head?: string, items: Pick[] }[]) {
  picks = groups.flatMap(g => g.items);
  let i = 0;
  openDrawer(title, html`${
    htmlList(groups.map(g => html`${g.head ? html`<h3 class="pick-h">${g.head}</h3>` : ''}<div class="pick-list">${
      htmlList(g.items.map(x => html`<button type="button" class="pick-row${x.on ? ' on' : ''}"${
        x.on === undefined ? '' : html` aria-pressed="${String(x.on)}"`} data-onclick="App.menuPick(${i++})">${x.label}</button>`))
      }</div>`))
    }`);
}
function menuPick(i: number) { const p = picks[i]; closeDrawer(); if (p) p.run(); }
const headActions = () => [...document.querySelectorAll<HTMLElement>('#view .head .actions [data-fold]')].filter(b => b.matches('a, button:not(:disabled)'));
function headMore() {
  openMenu(document.querySelector('#view > .head h1')?.textContent || '', [{ items: headActions().map(b => ({ label: b.getAttribute('aria-label') || b.textContent!.trim(), run: () => b.click() })) }]);
}
function headAdd() { document.querySelector<HTMLElement>('#view .head .actions [data-add]')?.click(); }
export const onPhone = () => !!window.matchMedia?.('(max-width: 600px)').matches;
export function head(title: string | Html, sub: string | Html = '', actions: string | Html = '', nav?: Html) {
  // The slot under the title is always there (same height with or without a subtitle), so every page's content starts at the same y.
  // The rate note (features/fxnote.ts, when an account is in another currency) shares the slot
  nav ??= hubTabs(location.hash.replace(/^#\/?/, '').split(/[/?]/)[0]) || undefined;
  // On a phone the page's tabs come first, straight under the title, and its own controls (month, pickers) go under them
  const under = !!nav && onPhone();
  const tools = headTools(String(actions || ''));
  const bar = html`<div class="actions">${actions}</div>`;
  return html`<div class="head"><div class="head-text">${
    tools ? html`<div class="head-row"><h1>${title}</h1>${tools}</div>` : html`<h1>${title}</h1>`}<div class="sub-slot">${
    sub ? html`<p class="sub">${sub}</p>` : ''}${App.fxNote ? App.fxNote() : ''}</div></div>${under ? html`<div class="actions"></div>` : bar}</div>${nav || ''}${under && actions ? html`<div class="under-tabs"><div class="head">${bar}</div></div>` : ''}`;
}
/* ---------- Empty states: a drawn icon, what the page is for, and the one thing to do next ---------- */
const EMPTY_ICONS: Record<string, string> = {
  bills: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  budgets: '<path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/>',
  categories: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.2"/>',
  goals: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/>',
  rules: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  list: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8M8 13h8M8 17h4"/>',
};
export function emptyState(kind: keyof typeof EMPTY_ICONS | string, title: string, text: string, actions?: string | Html) {
  const d = EMPTY_ICONS[kind] || EMPTY_ICONS.list;
  return html`<div class="empty-state"><div class="es-ic" aria-hidden="true">${
    raw(`<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${
      d}</svg>`)
    }</div><h2>${
    title}</h2><p>${text}</p>${actions ? html`<div class="es-act">${actions}</div>` : ''}</div>`;
}
export const opt = (v: string | number, label: string | number, sel: unknown) => html`<option value="${v}"${String(v) === String(sel) ? ' selected' : ''}>${label}</option>`;

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  closeDrawer,
  headAdd,
  headMore,
  menuPick,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module './base' { interface AppApi extends Methods {} }

/* ---------- Tab stays inside a popup ----------
   The search, the confirm box and the category/budget picker sit on top of the page: Tab and Shift+Tab go round
   their own controls instead of walking off into the page behind. (The side sheet does the same, see openDrawer.) */
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
export function popupFocusables(box: Element): HTMLElement[] {
  return [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(n => !n.closest('[hidden]') && (n.offsetParent !== null || getComputedStyle(n).position === 'fixed'));
}
export function trapTab(e: KeyboardEvent, box: Element | null) {
  if (e.key !== 'Tab' || !box) return false;
  const items = popupFocusables(box), first = items[0], last = items[items.length - 1], now = document.activeElement;
  if (!items.length) { e.preventDefault(); return true; }
  if (!box.contains(now)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); return true; }
  if (e.shiftKey && now === first) { e.preventDefault(); last.focus(); return true; }
  if (!e.shiftKey && now === last) { e.preventDefault(); first.focus(); return true; }
  return false;
}
document.addEventListener('keydown', e => {
  if (e.key !== 'Tab') return;
  const c = document.getElementById('confirm') as HTMLDialogElement | null, p = document.getElementById('palette'), k = document.getElementById('pickpop');
  const box = c && c.open ? c : p && !p.hidden ? p.querySelector('.palette-box') : k && !k.hidden ? k : null;
  trapTab(e, box);
}, true);
// What to tell the person about a failure: Firefly's own message, but never a JavaScript error's wording ("Cannot read properties of undefined")
export const errText = (e: unknown) => e instanceof TypeError || e instanceof ReferenceError || e instanceof RangeError || e instanceof SyntaxError ? 'Something went wrong while showing this page.' : (e as Error)?.message || 'Something went wrong.';
