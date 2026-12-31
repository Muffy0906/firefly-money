import { type Html, html, htmlList } from './html';
import { type ApiError, AuthError, CACHE, CAP, capNote, INFLIGHT, PAGES, dropSavedCopies, netBusy, sleep } from './api';
import { showLogin } from './auth';
import { App, S, type State, el, monthOf, nowMonth, setToday, today } from './base';
import { FOLDED, NAV, drawNav, errText, hubTabs, monthNav, toast, unpick } from './dom';
import { waitNum } from './arrive';
import { aimBack, noteVisit } from './back';
import { lists } from './lists';
import { loadBegin } from './progress';
import { pagedHtml } from './pagescroll';
import { finish, home } from './motion';
import { labelHtml, monthLabel, morph, morphOk, sameLayout, slideLabel, snapshot } from './morph';
import { patchInto, patchView, pinAdded } from './patch';
import { PLAYING, type Way, endTurns, isLeaving, isShape, leaver, nameAt, page, playIn, titleRow, turned } from './turn';
import { kpi } from './ui';

/* ================= Router ================= */
// The placeholder shows the shape of the page that's coming (KPI row, chart, list rows, table), so nothing jumps when it arrives
const SKELETONS: Record<string, string> = {
  '': 'dash', reports: 'dash', year: 'dash', scorecard: 'dash', timeline: 'dash', forecast: 'dash',
  transactions: 'feed', account: 'feed', review: 'feed',
  budgets: 'table', categories: 'table', bills: 'table', accounts: 'table', rules: 'table', loans: 'table', piggy: 'cards',
};
// The pages Focus mode only tidies up (.focus-mode in money.css): they keep their own shape
const FOCUS_PLAIN = new Set(['settings', 'rules', 'cleanup', 'reconcile', 'review']);
// (open: the name pressed to get there, which is its title)
function skeleton(open = '') {
  const bar = (w: string, h: number, extra = '') => html`<div class="sk" style="width:${w};height:${h}px${extra}"></div>`;
  const rows = (n: number) => htmlList(Array.from({ length: n }, () => html`<div class="sk-row">${bar('34px', 34, ';border-radius:50%')}<div class="sk-grow">${bar('55%', 12)}<div style="height:8px"></div>${bar('30%', 10)}</div>${bar('64px', 12)}</div>`));
  const kpis = (n: number) => html`<div class="kpis sk-kpis">${htmlList(Array.from({ length: n }, () => kpi(waitNum(64), waitNum(96))))}</div>`;
  const card = (n: number) => html`<section class="panel">${bar('40%', 14)}<div style="height:18px"></div>${htmlList(Array.from({ length: n }, () => html`${bar('100%', 12)}<div style="height:16px"></div>`))}</section>`;
  const chart = html`<section class="panel">${bar('34%', 14)}<div style="height:16px"></div>${bar('100%', 180, ';border-radius:14px')}</section>`;
  const { name, q } = parseHash(), kind = SKELETONS[name] || 'cards', tabs = hubTabs(name);
  const title = NAV.find(n => n[0] === name)?.[1];
  // Focus mode: the big number with two beside it, its chart, and the short list under it
  if (focusOn() && !FOCUS_PLAIN.has(name)) {
    const num = (w: string, h: number) => html`<div class="fm-num">${bar('96px', 11)}<div style="height:12px"></div>${bar(w, h)}</div>`;
    return html`<div class="head"><div class="head-text">${title ? html`<h1>${title}</h1>` : bar('160px', 26)}<div class="sub-slot"></div></div><div class="actions"></div></div>${tabs}
      <section class="panel fm-top"><div class="fm-nums">${num('210px', 48)}${num('120px', 26)}${num('120px', 26)}</div>${bar('100%', 220, ';border-radius:14px')}</section><div class="fm-lists">${card(5)}${card(4)}</div>`;
  }
  const head = html`<div class="head"><div class="head-text">${title ? html`<h1>${title}</h1>` : bar('200px', 26)}<div class="sub-slot">${bar('280px', 12)}</div></div><div class="actions"></div></div>`;
  if (kind === 'dash') return html`${head}${tabs}${kpis(4)}<div class="cards">${chart}${card(4)}</div>`;
  // (an account's title row is part of the page, so it slips in with its name; see pages/accounts.ts)
  if (name === 'account') return html`<p class="back-row"><span class="back">${waitNum(72)}</span></p><div class="head"><div class="head-text"><h1>${open || waitNum(180)}</h1><div class="sub-slot"><div class="sub">${waitNum(72)}</div></div></div><div class="actions">${
    q.range || q.start ? '' : html`${monthNav(false)}<i data-fold hidden></i>`}</div></div>${bar('260px', 38, ';border-radius:99px;margin-bottom:28px')}${kpis(4)}${chart}<section class="panel flush sk-list">${rows(4)}</section>`;
  if (kind === 'feed') return html`${head}${tabs}${kpis(3)}<section class="panel flush sk-list">${rows(7)}</section>`;
  if (kind === 'table') return html`${head}${tabs}${kpis(3)}<section class="panel flush sk-list">${rows(6)}</section>`;
  if (kind === 'chart') return html`${head}${tabs}${chart}`;
  return html`${head}${tabs}<div class="cards">${card(5)}${card(3)}${card(4)}</div>`;
}
function safeDecode(s: string) { try { return decodeURIComponent(s); } catch { return s; } }
export function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [p, q = ''] = h.split('?');
  const parts = p.split('/');
  return { name: parts[0] || '', id: parts[1] ? safeDecode(parts[1]) : '', q: Object.fromEntries(new URLSearchParams(q)) };
}
export function hashWith(changes: Record<string, string | null | undefined>) {
  const r = parseHash(), q: Record<string, string | null | undefined> = { ...r.q, ...changes };
  Object.keys(q).forEach(k => (q[k] === '' || q[k] == null) && delete q[k]);
  const qs = new URLSearchParams(q as Record<string, string>).toString();
  return '#/' + r.name + (r.id ? '/' + encodeURIComponent(r.id) : '') + (qs ? '?' + qs : '');
}
// Each page module registers its view here by route name. A view draws the page by calling paint with its markup.
export type RouteInfo = ReturnType<typeof parseHash> & { at?: [number, number] };     // at: see viewYM
export type Paint = ((markup: Html | string) => void) & { live?: boolean, month?: boolean, relayout?: boolean, same?: boolean, wait?: number };     // same: this very page is on screen already; wait: how long a first drawing holds for its data (core/arrive.ts)
export type View = (r: RouteInfo, paint: Paint) => Promise<unknown> | void;
export const VIEWS: Record<string, View> = {};
// Pages that few visits need are separate files, fetched the first time the route opens (their module registers its view here)
const LAZY_PAGES = new Set(['settings', 'year', 'rules', 'cleanup', 'timeline', 'review', 'reconcile']);
let lazyLoad: Promise<unknown> | null = null;       // one file for all of them: pages/lazy.ts
// If the file is gone (an update replaced it while this tab was open), reload once to pick up the new build instead of showing an error
const newBuild = (e: unknown) => {
  try { if (navigator.onLine && !sessionStorage.getItem('money-chunk-reload')) { sessionStorage.setItem('money-chunk-reload', '1'); location.reload(); return new Promise<never>(() => {}); } } catch { /* storage blocked: fall through to the error */ }
  throw e;
};
export const loadLazy = () => lazyLoad ||= import('../pages/lazy').catch(e => { lazyLoad = null; return newBuild(e); });
/* Focus mode (Settings, features/focus.ts): the same pages pared down to their key numbers and trends. Those views register
   in FOCUS_VIEWS by the same route names, from a file of their own that is only fetched while the mode is on. A page
   without one is drawn by its usual view. VIEWS itself is never touched, so switching back is only a redraw. */
export const FOCUS_VIEWS: Record<string, View> = {};
export const focusOn = () => document.documentElement.classList.contains('focus-mode');
let focusLoad: Promise<unknown> | null = null;
export const loadFocus = () => focusLoad ||= import('../focus/index').catch(e => { focusLoad = null; throw e; });
export async function viewFor(name: string): Promise<View> {
  if (focusOn()) { await loadFocus().catch(newBuild); if (FOCUS_VIEWS[name]) return FOCUS_VIEWS[name]; }
  if (!VIEWS[name] && LAZY_PAGES.has(name)) await loadLazy();
  return VIEWS[name] || VIEWS[''];
}
// Once the first page has settled, fetch the rarely used pages in the background so they work offline too
export function preloadLazyPages() {
  if (mayLoadAhead()) setTimeout(() => (window.requestIdleCallback || setTimeout)(() => { loadLazy().catch(() => {}); }), 6000);
}

/* ---------- Page cache: tabs you've opened come back exactly as you left them ---------- */
const CACHEABLE = new Set(['', 'transactions', 'budgets', 'accounts', 'account', 'categories', 'bills', 'piggy', 'forecast', 'reports', 'loans', 'timeline']);
// Placeholders still waiting for their data (core/arrive.ts). Not the one under the timeline, which waits to be scrolled to
const unfinished = (v: HTMLElement) => [...v.querySelectorAll('.sk, [aria-busy="true"]')].some(n => !n.closest('.tl-more, .leaving'));
// Returns where the nodes of the page on screen are to be kept, or null if it isn't kept
function stashPage(feed: State['feed'], scroll: number) {
  const v = el('view');
  unstepLabel(v); unpick(v);
  if (!S.pageLive || !S.pageKey || !S.pageCacheable || !v.firstChild) return null;
  PAGES.delete(S.pageKey);
  if (unfinished(v)) return null;      // left while loading: what it was waiting for would never fill it in, so it loads again
  const frag = document.createDocumentFragment();
  PAGES.set(S.pageKey, { frag, scroll, feed, html: S.pageHtml, chart: S.chartData });
  while (PAGES.size > 12) PAGES.delete(PAGES.keys().next().value);
  S.pageLive = false;
  return frag;
}
// The next page takes the place of the one on screen, which stays a moment longer to fade out (core/turn.ts) and is kept for when you
// come back to it. way: which way it goes, null: at once. play: the new page's cards rise in. from: the name pressed to open it
function turnPage(v: HTMLElement, next: DocumentFragment, feed: State['feed'], way: Way | null, play = true, from: Element | null = null) {
  const old = page(), row = titleRow(), strip = old?.querySelector<HTMLElement>(':scope > .tabs'), bare = !row?.querySelector<HTMLElement>('.actions')?.offsetHeight, y = scrollY, own = [...next.children].some(n => n.classList.contains('head'));
  const name = way === 'push' ? nameAt(from) : way === 'pop' ? nameAt((row || old)?.querySelector('h1')) : null;
  // (the title row leaves too when the next page brings its own further down)
  const off = way === null ? [] : [leaver(old, way), own ? null : leaver(row, way)].filter(l => l !== null);
  if (way === null) endTurns();
  carryTabs(v, next); carryHead(v, next);
  const frag = stashPage(feed, y), put = (n: ChildNode) => {
    if (!frag) return n.remove();
    if (n instanceof Element) n.querySelectorAll<HTMLDetailsElement>('details[data-shut][open]').forEach(d => { d.open = false; });
    if (n === row) frag.prepend(n); else frag.append(n);
  };
  [...v.childNodes].forEach(n => { if (!isLeaving(n) && !off.some(l => l.n === n)) put(n); });
  const pg = [...next.children].find((n): n is HTMLElement => n.classList.contains('pg')) || null, tabs = pg?.querySelector<HTMLElement>(':scope > .tabs') || null;
  if (play) playIn(pg, way, isShape(old));
  v.prepend(next);
  if (!off.length) return;
  // (a tab strip that went along to the new page: the copy left behind isn't shown)
  const stub = strip && tabs === strip ? old!.querySelector<HTMLElement>(':scope > .tabs') : null;
  if (stub) stub.style.visibility = 'hidden';
  off.forEach(l => l.send(n => { if (stub && n === old) stub.style.visibility = ''; put(n); }));
  queueMicrotask(() => turned(v, way!, y, name, own && !row, bare, tabs === strip ? null : tabs, isShape(old) ? off[0].x : null));       // (after the title row's own observers: how far it can shrink)
}
// Keep "today" current when the app stays open past midnight; if you were on the current month, follow it.
function syncToday() {
  const now = new Date();
  if (now.getFullYear() === today.getFullYear() && now.getMonth() === today.getMonth() && now.getDate() === today.getDate()) return;
  const was = monthOf(today);
  if (S.y === was[0] && S.m === was[1]) [S.y, S.m] = monthOf(now);
  setToday(now); S.freshAfter = Date.now(); PAGES.clear();
}
// The month picker on screen shows the month just picked, its name sliding the way you went (the page's data
// follows when it comes; its own picker then already says the same, so it doesn't slide twice)
let stepped: { s: HTMLElement, html: string, title: string, next: HTMLButtonElement | null, off: boolean, today?: [Element, Element] } | null = null;
function stepLabel(v: HTMLElement, dir: string) {
  const s = v.querySelector<HTMLElement>('.month > span'), was = monthLabel(v);
  if (!s || was == null) return;
  const next = v.querySelector<HTMLButtonElement>('.month > span + button');
  if (!stepped || stepped.s !== s) stepped = { s, html: was, title: s.title, next, off: !!next && next.disabled };
  const tpl = document.createElement('template'); tpl.innerHTML = String(monthNav());
  const now = tpl.content.querySelector('.month > span'); if (!now) return;
  s.querySelectorAll('.mghost').forEach(g => g.remove());
  s.innerHTML = now.innerHTML; s.title = now.getAttribute('title') || '';
  const nb = tpl.content.querySelector('.month > span + button');
  if (next && nb) next.disabled = nb.hasAttribute('disabled');
  // Today shows up (or steps aside) with it
  const today = v.querySelector('.month > .btn.small'), tb = tpl.content.querySelector('.month > .btn.small');
  if (today && tb && today.outerHTML !== tb.outerHTML && !today.contains(document.activeElement)) { today.replaceWith(tb); stepped.today = [stepped.today ? stepped.today[0] : today, tb]; }
  slideLabel(v, was, dir);
}
// A page put away keeps the month it shows: its picker goes back to that month's name. The name on screen (maybe
// still sliding) moves over to the page that replaces it (keepLabel), so a quick answer doesn't cut its slide short.
let liveLab: HTMLElement | null = null;
// The page on screen was patched into its next drawing (core/patch.ts): its picker is already the one to keep
const dropStep = () => { stepped = null; liveLab = null; };
function unstepLabel(v: HTMLElement) {
  if (!stepped) return;
  const { s, html: h, title, next, off, today } = stepped; stepped = null;
  if (!v.contains(s)) return;
  if (today && v.contains(today[1])) today[1].replaceWith(today[0]);
  const old = s.cloneNode(false) as HTMLElement; old.classList.remove('msliding'); old.innerHTML = h; old.title = title;
  s.replaceWith(old); if (next) next.disabled = off;
  liveLab = s.classList.contains('msliding') ? s : null;
}
// A hub's tab strip (Budgets | Piggy banks, Reports | Year in Money…) is the same strip on every page of the hub: when the next page
// has the same one, the strip on screen stays (only its lit tab changes) instead of being replaced; the page put away
// keeps a copy as it was
function carryTabs(v: HTMLElement, next: ParentNode) {
  const was = v.querySelector<HTMLElement>(':scope > .pg > .tabs'), now = next.querySelector<HTMLElement>('.pg > .tabs');
  if (!was || !now || was.getAttribute('aria-label') !== now.getAttribute('aria-label')) return;
  const links = [...was.children].filter(a => !a.matches('.opill')), fresh = [...now.children].filter(a => !a.matches('.opill'));
  if (links.length !== fresh.length || links.some((a, i) => a.getAttribute('href') !== fresh[i].getAttribute('href'))) return;
  const stub = was.cloneNode(true), had = was.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
  unpick(stub as Element); delete was.dataset.picked;
  was.replaceWith(stub);
  links.forEach((a, i) => { a.className = fresh[i].className; a.setAttribute('aria-selected', fresh[i].getAttribute('aria-selected') || 'false'); });
  now.replaceWith(was);
  if (had && !had.contains(document.activeElement)) { setTimeout(() => { if (had.isConnected) had.focus({ preventScroll: true }); }); }
}
// The title row is the same row on every page: the next page's title, subtitle and buttons are patched into it, so
// it never flashes between pages (the page put away keeps a copy as it was)
function carryHead(v: HTMLElement, next: ParentNode) {
  const was = titleRow(), now = [...next.children].find(c => c.classList.contains('head')) as HTMLElement | undefined;
  if (!was || !now || !page()) return;
  const stub = was.cloneNode(true), had = was.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
  was.replaceWith(stub);
  patchInto(was, now);
  now.replaceWith(was);
  if (had && !had.contains(document.activeElement) && had.isConnected) had.focus({ preventScroll: true });
}
function keepLabel(v: HTMLElement) {
  const s = liveLab; liveLab = null;
  const n = s && v.querySelector<HTMLElement>('.month > span');
  if (s && n && s.classList.contains('msliding') && labelHtml(n) === labelHtml(s)) { s.title = n.title; n.replaceWith(s); }
}
// The address of a page that is now part of another one (FOLDED): the page it went to, at the part that took its place
function newAddress({ name, q }: RouteInfo): string {
  if (name === 'recurring') App.jumpTo('#recurring', 4000);
  if (name === 'ask') App.openPalette(q.q || '');      // questions are answered in the search
  return '#/' + FOLDED[name] + (name === 'map' ? '?view=map' : '');
}
// A page may settle its address before it is drawn: a new address, or nothing to keep it
export const SETTLE: Record<string, (r: RouteInfo) => string | void> = {};
function settle() {
  const at = parseHash(), to = Object.hasOwn(FOLDED, at.name) ? newAddress(at) : Object.hasOwn(SETTLE, at.name) ? SETTLE[at.name](at) : undefined;
  if (to !== undefined) history.replaceState(history.state, '', to);
}
const IN_PLACE = new Set(['', 'reports', 'forecast', 'budgets', 'categories', 'bills']);
// Only moves with a direction (into an account, back out) slip sideways
const slip = (dir: string | undefined): Way => dir === 'push' || dir === 'pop' ? dir : '';
// The name that was pressed to get here (login.ts notes it)
const pressed = () => { const f = S.vtFrom; S.vtFrom = null; return f && f.node.isConnected && Date.now() - f.t < 4000 ? f.node : null; };
const broken = () => !!page()?.querySelector(':scope > .error');      // the page on screen says it couldn't be loaded
const SETTLED = 450;       // (ms) a page brought back has finished coming in: work that can wait does, so it takes no frame from that
let swipedBack = false;
addEventListener('popstate', e => { swipedBack = !!(e as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition; });
export async function route(opts: { nav?: boolean, quiet?: boolean, instant?: boolean, relayout?: boolean } = {}) {
  syncToday();
  settle();
  if (focusOn()) S.all = false;      // its pages show one month (or a range a link asks for), never all time
  const r = parseHash(), tok = ++S.tok, v = el('view'), stepped = S.vtDir, startedAt = Date.now();
  // The same page with other options (a report's dates, an account's range, the forecast's horizon): its charts change
  // in place like a month change, when the layout stays the same (see paint below)
  const samePath = !!S.pageKey && S.pageKey.startsWith(r.name + '/' + r.id + '?');
  const sameRoute = IN_PLACE.has(r.name) && samePath;
  S.swr = !!opts.nav;
  const key = r.name + '/' + r.id + '?' + new URLSearchParams(r.q) + '@' + (S.all ? 'all' : S.y + '-' + S.m);
  const cacheable = CACHEABLE.has(r.name) && !S.dashEdit && r.q.view !== 'map';      // (a map isn't put away and brought back)
  const prevFeed = S.feed;
  // Which way are we going? Deeper pages slide in (push), shallower slide back (pop).
  // Back/forward swipes inside the iPhone app were already animated by iOS, so those show instantly.
  let traversal = false;
  const hn = history.state && history.state.n;
  if (hn == null) { S.navN = (S.navN || 0) + 1; try { history.replaceState({ n: S.navN }, ''); } catch (e) { /* ignore */ } }
  else { traversal = hn !== S.curNav; S.navN = Math.max(S.navN || 0, hn); }
  S.curNav = (history.state && history.state.n) || S.navN;
  noteVisit(hn == null, v.querySelector('.head h1')?.textContent || '');
  // (a Settings category is a level deeper on phones, where it opens from the list of them)
  const depth = ({ account: 1, reconcile: 2 })[r.name] || (r.name === 'settings' && r.q.s && innerWidth < 1100 ? 1 : 0);
  if (opts.nav && S.pageDepth != null && !S.vtDir && depth !== S.pageDepth) S.vtDir = depth > S.pageDepth ? 'push' : 'pop';
  S.pageDepth = depth;
  // (a swipe back that the browser itself showed, the page sliding under the finger, isn't shown a second time either: popstate says so)
  const swiped = traversal && swipedBack, instant = opts.instant || swiped || (traversal && !!window.MONEY_NATIVE);
  if (instant) S.vtDir = '';
  drawNav(r.name);
  clearTimeout(S.skelT);
  // A tab you've already opened: put it back instantly, no network, same scroll position.
  const saved = opts.nav && cacheable && key !== S.pageKey && PAGES.get(key);
  if (saved) {
    PAGES.delete(key);
    const dir = S.vtDir; S.vtDir = '';
    if (samePath || dir === 'next' || dir === 'prev' || !saved.frag.querySelector('.pg')) endTurns();
    // another month of a page that keeps its layout: redraw in place from what's on screen (see paint below)
    const snap = (dir === 'next' || dir === 'prev' || (!dir && sameRoute)) && !instant && morphOk() && S.pageLive && v.firstElementChild ? snapshot(v) : null;
    const inPlace = !!snap && sameLayout(snap, saved.frag, dir);
    // Another query of the page on screen (an account's other tab, a report's other dates) is patched into it like a month change
    const patched = !instant && (inPlace || (samePath && !dir)) && S.pageLive && !!v.firstElementChild;
    const swap = () => {
      finish();
      const at = scrollY, lab = monthLabel(v);
      if (patched) {
        const marks = { added: [] as Element[] };
        page()?.classList.remove(...PLAYING);     // (what a patch adds must not replay the page's entrance)
        patchView(v, saved.frag, marks); dropStep(); if (!inPlace) pinAdded(marks);
        if (dir) slideLabel(v, lab, dir);
      } else {
        turnPage(v, saved.frag, S.feed, instant ? null : slip(dir), !swiped, pressed());     // the same entrance as a first visit (the elements are new here, so it plays by itself)
        keepLabel(v); if (!instant) slideLabel(v, lab, dir);
      }
      S.pageKey = key; S.pageHtml = saved.html; S.pageCacheable = true; S.pageLive = true;
      S.feed = saved.feed; S.kIdx = -1; if (saved.chart) S.chartData = saved.chart;
      aimBack(v);
      scrollTo(0, inPlace ? at : saved.scroll);
      if (inPlace) morph(v, snap!, dir);
      else if (!patched && !swiped && window.App && App.replayIn) App.replayIn();
      else if (patched && window.App && App.afterPaint) App.afterPaint(r, { quiet: true });
      if (window.App && App.fillStrip) App.fillStrip();     // put away before its month strip came: fill it in now
      if (v.querySelector('input[data-sel]:checked')) App.selChanged();
      if (saved.stale) setTimeout(revalidate, SETTLED);
      warmMonths(r, tok, stepped);
    };
    return swap();
  }
  S.feed = null; S.kIdx = -1;
  const endLoad = opts.quiet ? () => {} : loadBegin();      // the loading bar (features/loadbar.ts) follows the requests until the view is done
  // Opening a deeper page (an account) keeps the list on screen a little longer, so a quick answer slides straight
  // in; a slow one slides in its placeholder right away and fills it when the data comes.
  const pushing = S.vtDir === 'push' && !instant;
  if (samePath || S.vtDir === 'next' || S.vtDir === 'prev') endTurns();
  // Another month: keep this one up (dimmed) a little longer, so the page can redraw in place when the data comes
  const month = (S.vtDir === 'next' || S.vtDir === 'prev') && !instant && morphOk();
  // The same page again (an account's other tab, a filter, a refresh after an edit): it stays up as it is, and changes
  // in place when the data comes; no placeholder (and no dimming) in between
  const hold = !month && !instant && !opts.quiet && samePath && S.pageLive && S.painted && !!v.firstElementChild && !S.vtDir && !broken();
  let painted = false;
  // A refresh of a page that is still loading fills it in like a first visit, and says so if it can't
  const quiet = !!opts.quiet && !(S.pageLive && unfinished(v));
  // The month's name changes as soon as you press, so the picker answers at once even when the data takes a moment
  if (month && !opts.quiet) stepLabel(v, S.vtDir || '');
  if (month && !opts.quiet) S.dimT = setTimeout(() => { if (tok === S.tok && !painted) v.classList.add('stale'); }, 140);
  // (another month never swaps the page for a placeholder: it stays up, dimmed, and changes in place when the data comes)
  if (!opts.quiet && !month && !hold) S.skelT = setTimeout(() => {
    if (tok !== S.tok) return;
    v.classList.remove('stale');
    // a skipped slide still runs its update later, so the placeholder must not land on top of a page that already painted
    const show = () => {
      if (painted || tok !== S.tok) return;
      // the title row and the hub's tab strip stay where they are while the page's shape shows in its place
      const way = pushing && S.vtDir === 'push' ? 'push' : '', from = way ? pressed() : null, shape = pagedHtml(skeleton(from?.textContent?.trim())); if (way) S.vtDir = '';
      shape.querySelector('.pg')!.classList.add('shape');
      turnPage(v, shape, prevFeed, instant ? null : way, true, from);
    };
    show();
  }, pushing ? 350 : month ? 900 : 140);
  const paint: Paint = markup => {
    if (tok !== S.tok) return;
    if (CAP.at >= startedAt && r.name !== 'cleanup' && markup && !String(markup).includes('cap-note')) markup = html`${markup}<p class="sub-s cap-note" role="note">${capNote()}</p>`;
    clearTimeout(S.skelT);
    // things ticked while a quiet redraw of this page was loading: keep them, the next refresh catches up
    if (opts.quiet && key === S.pageKey && anyTicked()) return;
    if (S.vtRun) { S.vtRun.finished.catch(() => {}).then(() => paint(markup)); return; }   // let a change of theme or layout finish first
    const fresh = key !== S.pageKey;
    const from = pressed();
    const dir = S.vtDir; S.vtDir = '';
    if (!fresh) endTurns();
    // What's on screen now, so a redraw in the same layout can move from it: a refresh or edit of this page, or a
    // month change on a page whose cards don't depend on the month (Overview, Budgets…), which then redraws in place
    // instead of sliding (Transactions too: the title, strip and filters stay, and the new rows fill in from the arrow)
    const snap = morphOk() && S.painted && S.pageLive && !instant && v.firstElementChild && (!fresh || dir === 'next' || dir === 'prev' || (!dir && sameRoute)) ? snapshot(v) : null;
    let frag: DocumentFragment | null = null, inPlace = false;
    if (snap && fresh) {
      frag = pagedHtml(markup);
      inPlace = sameLayout(snap, frag, dir);
    }
    // What's on screen becomes the next drawing by patching only what differs (core/patch.ts): the same page redrawn
    // (a refresh, an edit), another month or range in the same layout, or another query of this page. The title row, tab
    // strip, filters and the cards that didn't change stay the very same elements.
    const live = S.painted && S.pageLive && !instant && !!v.firstElementChild && !broken();
    const sameQuery = fresh && !inPlace && live && !dir && samePath && !S.dashEdit;
    const patched = live && (inPlace || !fresh || sameQuery) && !String(markup).includes('class="error"');
    const swap = () => {
      painted = true; clearTimeout(S.dimT); v.classList.remove('stale'); finish();
      const keep = fresh && !inPlace ? 0 : scrollY, hold = S.hold, eye = hold instanceof HTMLElement ? home(hold).top : 0; S.hold = null;
      const lab = monthLabel(v);           // (before the page is put away)
      const next = frag || pagedHtml(markup);
      if (patched && v.firstElementChild) {
        const marks = { added: [] as Element[] };
        if (fresh) page()?.classList.remove(...PLAYING);     // (the same page as its data comes in goes on playing in)
        patchView(v, next, marks); dropStep(); if (window.App && App.layDash) App.layDash();
        if (!inPlace) pinAdded(marks);
      } else {
        const quiet = instant || opts.quiet;
        if (fresh) turnPage(v, next, prevFeed, quiet ? null : slip(dir), !opts.quiet && !swiped, from); else { endTurns(); v.replaceChildren(next); }
        keepLabel(v);
      }
      if (!instant) slideLabel(v, lab, dir);
      aimBack(v);
      S.sel = new Set();          // the new rows start unticked
      S.pageKey = key; S.pageHtml = markup; S.pageCacheable = cacheable && !broken(); S.pageLive = true;
      // new pages start at the top; a refresh (or a month redrawn in place) keeps your place, or what you just moved in its place
      scrollTo(0, hold === 'top' ? 0 : keep);
      if (hold instanceof HTMLElement && hold.isConnected) { const by = home(hold).top - eye; if (by) scrollBy(0, by); }
      if (snap && (inPlace || !fresh)) morph(v, snap, inPlace ? dir : '');
      if (window.App && App.afterPaint) App.afterPaint(r, { quiet: opts.quiet || swiped || !fresh || inPlace || sameQuery });
      if (S.bootStale) { S.bootStale = false; S.warmed = true; setTimeout(() => refreshAll(), 60); }     // opened from saved data: update quietly (and then warm the tabs)
      else if (!S.warmed) { S.warmed = true; warmTabs(); }    // first page after signing in: get the other tabs ready too
    };
    S.painted = true;
    swap();
  };
  paint.live = true; paint.month = month; paint.relayout = !!opts.relayout; paint.same = key === S.pageKey && !!S.pageLive;
  // What is on screen stays up until its next drawing is whole (a quiet refresh) or nearly so (another month, a redraw after an edit)
  paint.wait = quiet ? Infinity : month || hold || opts.relayout ? 2500 : 250;
  try {
    await (await viewFor(r.name))(r, paint);
    netFails = 0;
    if (S.staleTok === tok && tok === S.tok) setTimeout(revalidate, SETTLED);
    warmMonths(r, tok, stepped);
  } catch (e) {
    if (e instanceof AuthError) return showLogin(e.message);
    const onError = broken();
    if (quiet && S.pageLive && !onError) { toast('Couldn’t refresh: ' + errText(e)); return; }
    if ((e as ApiError).network) {
      paint(html`<div class="error" role="alert"><strong>Couldn’t load this page.</strong><br>${errText(e)}<br>Trying again by itself…<br><br><button class="btn small" data-onclick="App.reload()">Try again now</button></div>`);
      if (tok === S.tok) retryWhenBack(tok);
      return;
    }
    paint(html`<div class="error" role="alert"><strong>Couldn’t load this page.</strong><br>${errText(e)}<br><br><button class="btn small" data-onclick="App.reload()">Try again</button></div>`);
  } finally { endLoad(); }
}
// The server couldn't be reached: try the page again after a short wait (longer each time, up to 30 s),
// or straight away when the device comes back online or the tab is shown again. Stops once you go elsewhere.
// A server message is worth showing; a JavaScript error ("Cannot read properties of undefined…") is not
let netFails = 0, netTimer: ReturnType<typeof setTimeout> | undefined;
function retryWhenBack(tok: number) {
  const go = () => {
    clearTimeout(netTimer); removeEventListener('online', go); document.removeEventListener('visibilitychange', vis);
    if (tok === S.tok) route({ quiet: true });
  };
  const vis = () => { if (document.visibilityState === 'visible') go(); };
  clearTimeout(netTimer);
  netTimer = setTimeout(go, Math.min(30000, 2000 * 2 ** netFails++));
  addEventListener('online', go); document.addEventListener('visibilitychange', vis);
}
// The page on screen was drawn from out-of-date data: fetch what it needs again and redraw only if it changed.
async function revalidate() {
  const r = parseHash(), key = S.pageKey, tok = S.tok; let markup: Html | string | null = null;
  S.swrOff = (S.swrOff || 0) + 1;
  try { await (await viewFor(r.name))(r, h => { markup = h; }); }
  catch (e) { if (e instanceof AuthError) showLogin(e.message); return; }
  finally { S.swrOff--; }
  if (tok === S.tok && key === S.pageKey && markup !== null && markup !== S.pageHtml && !busyHere()) route({ quiet: true });
}
// Something on the page is in use (an open drawer or picker, ticked rows, or something typed into the page itself,
// like a what-if or a budget amount), so a quiet redraw would wipe it
export function busyHere() {
  const typed = [...(page() || el('view')).querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input:not([type=checkbox]):not([type=radio]), textarea')].some(i => i.value !== i.defaultValue);
  return el('drawer').classList.contains('open') || anyTicked() || !el('pickpop').hidden || typed;
}
// Rows ticked for bulk edit, or items ticked in Clean up
function anyTicked() { return !!(S.sel && S.sel.size) || !!el('view').querySelector('.cleanup input:checked'); }
/* Fetch everything again. visible: show it right away (pull to refresh).
   Otherwise quietly re-fetch the current page and only redraw if something actually changed. */
export async function refreshAll(opts: { visible?: boolean } = {}) {
  if (S.refreshing) return S.refreshing;
  S.refreshing = (async () => {
    S.freshAfter = Date.now(); S.lastRefresh = Date.now(); S.listsAt = 0; PAGES.clear();
    const endLoad = opts.visible ? loadBegin() : () => {};      // pull to refresh: the loading bar follows it
    try {
      if (opts.visible) { S.settledAfter = Date.now(); await route({ quiet: true }); return; }
      const r = parseHash(), key = S.pageKey, tok = S.tok;
      let markup: Html | string | null = null;
      try { await (await viewFor(r.name))(r, h => { markup = h; }); }
      catch (e) { if (e instanceof AuthError) showLogin(e.message); return; }
      if (tok === S.tok && key === S.pageKey && markup !== null && markup !== S.pageHtml && !busyHere()) await route({ quiet: true });
    } finally {
      endLoad();
      S.refreshing = null;
      warmTabs();
    }
  })();
  return S.refreshing;
}
// Recalculate: throw away every number this app has kept (responses in memory, saved pages, the account/category
// lists) and redraw from Firefly III.
async function recalcAll(btn?: HTMLButtonElement) {
  if (S.recalcing) return;
  S.recalcing = true;
  const endLoad = loadBegin();
  const label = btn ? btn.textContent : null; if (btn) { btn.disabled = true; btn.textContent = 'Recalculating…'; }
  try {
    CACHE.clear(); INFLIGHT.clear(); PAGES.clear();
    S.lists = null; S.listsAt = 0; S.linkTypes = null; S.dirtyAt = 0; S.freshAfter = Date.now(); S.lastRefresh = Date.now();
    await dropSavedCopies();
    await lists(true);
    await route({ quiet: true });
    toast('Recalculated everything from Firefly III');
  } catch (e) {
    if (e instanceof AuthError) return showLogin(e.message);
    toast('Couldn’t recalculate: ' + errText(e));
  } finally {
    S.recalcing = false; endLoad();
    if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = label; }
  }
}
/* ---------- Loading ahead: other tabs and the months either side, while nothing else is going on ---------- */
// Only while the app is on screen and online, and not when the device asks to save data (Data Saver; iOS doesn't say).
const mayLoadAhead = () => document.visibilityState === 'visible' && navigator.onLine && !S.refreshing &&
  !(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
// Waits for a quiet moment: no requests going, and (where the browser has it) an idle frame. False: give up for now.
export async function quiet(stillWanted: () => boolean) {
  for (let i = 0; netBusy() && i < 50; i++) await sleep(200);
  if (netBusy() || !stillWanted() || !mayLoadAhead()) return false;
  const ric = window.requestIdleCallback;
  await new Promise(res => ric ? ric(res, { timeout: 1500 }) : setTimeout(res, 50));
  return stillWanted() && mayLoadAhead();
}
// After a refresh, quietly load the main tabs (this month) so opening them is instant.
const WARM_TABS = ['', 'transactions', 'budgets', 'accounts', 'categories', 'bills', 'piggy', 'forecast'];
async function warmTabs() {
  preloadLazyPages();
  const cur = parseHash().name, at: [number, number] | undefined = S.all ? undefined : [S.y, S.m];
  await sleep(1200);
  for (const name of WARM_TABS) {
    if (name === cur || !VIEWS[name]) continue;
    if (!await quiet(() => !S.refreshing)) return;
    try { await (await viewFor(name))({ name, id: '', q: {}, at }, () => {}); } catch (e) { /* optional */ }
  }
}
// On a page that shows one month, load the month before and the one after, so stepping either way is instant.
// After stepping back it starts with the month before (and after stepping forward, the one after), so going on
// in the same direction is ready first. Stops as soon as you go somewhere else.
const MONTH_PAGES = new Set(['', 'transactions', 'budgets', 'categories', 'bills', 'account']);
async function warmMonths(r: RouteInfo, tok: number, stepped?: string) {
  if (!MONTH_PAGES.has(r.name) || S.all || r.q.search || (r.name === 'account' && r.q.range && r.q.range !== 'month')) return;
  const [y, m] = [S.y, S.m], [ny, nm] = nowMonth();
  await sleep(300);
  for (const d of stepped === 'next' ? [1, -1] : [-1, 1]) {
    const x = new Date(y, m + d, 1), at: [number, number] = [x.getFullYear(), x.getMonth()];
    if ((at[0] - ny) * 12 + at[1] - nm > 12) continue;      // the month picker stops a year ahead
    if (r.name === 'transactions' && (at[0] - ny) * 12 + at[1] - nm > 0) continue;      // a month that hasn't started has no transactions: nothing to load ahead
    if (!await quiet(() => tok === S.tok)) return;
    try { await (await viewFor(r.name))({ ...r, at }, () => {}); } catch (e) { /* optional */ }
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !el('app').hidden && S.signedIn && Date.now() - (S.lastRefresh || 0) > 5 * 60 * 1000) refreshAll();
});
// Tapping the tab you're already on scrolls back to the top.
document.addEventListener('click', e => {
  const a = (e.target as HTMLElement).closest && (e.target as HTMLElement).closest('.tabbar a, .nav a'); if (!a) return;
  const h = a.getAttribute('href'), cur = location.hash || '#/';
  if (h === cur || (h === '#/' && cur === '#')) { e.preventDefault(); scrollTo({ top: 0, behavior: 'smooth' }); }
  else if (a.closest('.tabbar') && document.documentElement.classList.contains('shell')) S.tabNav = true;   // app-style: tabs switch instantly
});

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  recalcAll,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module './base' { interface AppApi extends Methods {} }
