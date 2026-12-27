import { html, htmlList, raw } from '../core/html';
import { App, S, el } from '../core/base';
import { LS } from '../core/helpers';
import { BUZZ_DELETE, buzz, needsRealTap } from '../core/haptics';
import { closeDrawer, icon, navGroups, navItem, openDrawer, tabPages } from '../core/dom';
import { dismiss } from '../core/motion';
import { refreshAll } from '../core/router';
import { page, titleRow } from '../core/turn';
import { newTx } from './txform';

/* ---------- Phone: tab bar, More sheet, swipe to delete ---------- */
function drawTabbar(active: string) {
  const tb = el('tabbar'); tb.hidden = false;
  const tabs = tabPages(), moreOn = !tabs.includes(active);      // on a page behind More, More is the lit tab
  // Drawn once, then only the current tab changes, so the pill behind it (Frosted glass) can slide across
  const sig = tabs.join('|') + document.documentElement.lang;
  if (tb.dataset.sig !== sig) { tb.innerHTML = ''; tb.classList.remove('pill-ready'); tb.dataset.sig = sig; }
  if (tb.querySelector('.tab-pill')) {
    tb.querySelectorAll('a').forEach(a => { const on = a.getAttribute('href') === '#/' + active; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    const mb = tb.querySelector('button.more'); if (mb) { mb.classList.toggle('on', moreOn); if (moreOn) mb.setAttribute('aria-current', 'page'); else mb.removeAttribute('aria-current'); }
    return movePill();
  }
  const t = (r: string) => { const [, label, ic] = navItem(r); return html`<a href="#/${r}" class="${r === active ? 'on' : ''}"${r === active ? raw(' aria-current="page"') : ''}>${icon(ic)}<span>${label}</span></a>`; };
  tb.innerHTML = String(html`<i class="tab-pill" aria-hidden="true"></i><span class="half">${
    t(tabs[0])}${
    t(tabs[1])
    }</span><button type="button" class="plus" data-onclick="App.quickAdd()" aria-label="Add transaction"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button><span class="half">${
    t(tabs[2])}<button type="button" class="more${moreOn ? ' on' : ''}"${moreOn ? raw(' aria-current="page"') : ''} data-onclick="App.moreSheet()">${
    icon('more')}<span>More</span></button></span>`);
  movePill();
  barSize?.observe(tb);
  tapThrough(tb); tapThrough(el('fab'));
  requestAnimationFrame(() => tb.classList.add('pill-ready'));     // no slide in from the edge the first time
}
// While the page is still gliding from a flick, iOS spends the first tap on stopping it and sends no click, so you'd
// have to tap twice. The tab bar and the corner + answer the touch themselves: a short tap that didn't move clicks
// at once (and the browser's own click is cancelled, so it never counts twice). With the page at rest an iPhone's own click
// is left alone, because only that one can be felt (core/haptics.ts).
let scrolledAt = 0;
addEventListener('scroll', () => { scrolledAt = Date.now(); }, { capture: true, passive: true });
function tapThrough(node: HTMLElement) {
  let x = 0, y = 0, t = 0, gliding = false;
  node.addEventListener('touchstart', e => { const p = e.touches[0]; x = p.clientX; y = p.clientY; t = Date.now(); gliding = t - scrolledAt < 150; }, { passive: true });
  node.addEventListener('touchend', e => {
    if (!gliding && needsRealTap()) return;
    const p = e.changedTouches[0], hit = (e.target as Element).closest<HTMLElement>('a, button');
    if (!hit || !node.contains(hit) || e.touches.length || Math.hypot(p.clientX - x, p.clientY - y) > 10 || Date.now() - t > 600) return;
    e.preventDefault(); hit.click();
  });
}
// The labels share one size, the biggest that fits beside the +: 12px, then 11px. Past that the bar shows only the icons
function fitTabs(tb: HTMLElement) {
  const over = () => [...tb.querySelectorAll('.half')].some(h => h.scrollWidth > h.clientWidth);
  tb.classList.remove('snug', 'icons');
  tb.classList.add('measure');
  for (const size of ['snug', 'icons']) if (over()) tb.classList.add(size);
  tb.classList.remove('measure');
}
function movePill() {
  const tb = el('tabbar'), on = tb.querySelector<HTMLElement>('a.on, button.more.on'), pill = tb.querySelector<HTMLElement>('.tab-pill');
  if (!pill) return;
  fitTabs(tb);
  pill.classList.toggle('off', !on || !on.offsetWidth);
  if (on && on.offsetWidth) { pill.style.width = on.offsetWidth + 'px'; pill.style.transform = 'translateX(' + on.offsetLeft + 'px)'; }
}
addEventListener('resize', movePill);
// A theme can change the bar's padding (Soft), which moves the tabs under the highlight
const barSize = typeof ResizeObserver === 'function' ? new ResizeObserver(movePill) : null;
/* Scrolling down the page folds the tab bar away into the + button at the bottom right (#fab) and slides the title bar
   and search button up out of sight (html.scroll-down, phones only in CSS); scrolling back up, or reaching the top, brings them back */
(function foldOnScroll() {
  let last = scrollY, folded = false;
  const fold = (on: boolean) => {
    if (on === folded) return;
    folded = on; document.documentElement.classList.toggle('scroll-down', on);
    const tb = el('tabbar'), mini = on && !tb.hidden && !!tb.offsetWidth;     // not on desktop, or with the native app's own tabs
    tb.classList.toggle('mini', mini); el('fab').classList.toggle('on', mini);
  };
  addEventListener('scroll', () => {
    const y = scrollY, dy = y - last;
    if (y < 60) fold(false);
    else if (dy > 6) fold(true);
    else if (dy < -6) fold(false);
    else return;     // small jitters (rubber banding, momentum ends) keep the last position as the reference
    last = y;
  }, { passive: true });
  addEventListener('hashchange', () => { last = 0; fold(false); });
})();
/* On a phone the page title shrinks to a slim bar in step with the scroll, like an iPhone large title (html.head-roll, money.css): the page
   scrolls under the title row, which only needs to know how far it can shrink (--hd). Nothing is laid out while scrolling: the CSS runs the
   title on the page's scroll timeline, and a browser without those gets the same progress from here (--hs). */
(function rollHead() {
  if (typeof ResizeObserver !== 'function' || typeof matchMedia !== 'function') return;
  const SLIM = 40, phone = matchMedia('(max-width: 600px)'), root = document.documentElement, view = el('view');
  const linked = typeof CSS !== 'undefined' && CSS.supports('(animation-timeline: --pg) and (timeline-scope: --pg)');
  let head: HTMLElement | null = null, room = 0;
  const follow = () => { if (!linked && head && room) head.style.setProperty('--hs', String(Math.max(0, Math.min(scrollY, room)))); };
  const measure = () => {
    room = head && phone.matches ? Math.max(0, head.offsetHeight - SLIM) : 0;
    root.classList.toggle('head-roll', room > 0);
    if (room) { view.style.setProperty('--hd', room + 'px'); view.style.setProperty('--hn', String(room)); }
    follow();
  };
  const ro = new ResizeObserver(measure);
  const watch = () => {
    const h = titleRow();
    if (h !== head) { ro.disconnect(); head = h; if (h) ro.observe(h); }
    measure();
  };
  new MutationObserver(watch).observe(view, { childList: true });
  phone.addEventListener('change', measure);
  if (!linked) addEventListener('scroll', follow, { passive: true });
  watch();
})();
export function moreSheet() {
  const link = (r: string) => { const [, label, ic] = navItem(r); return html`<a class="row" href="#/${r}" data-onclick="App.closeDrawer()"><span class="name"><span class="ic">${icon(ic)}</span>${label}</span><span class="neutral">›</span></a>`; };
  // the tab bar already has Home, Activity and Budgets
  const groups = navGroups().concat([['', ['settings']]]).map(([t, rs]) => [t, rs.filter(r => !tabPages().includes(r))] as const).filter(g => g[1].length);
  openDrawer('More', html`${App.ffPill ? App.ffPill(true) : ''}${
    htmlList(groups.map(([t, rs]) => html`${t ? html`<div class="eyebrow menu-h">${t}</div>` : ''}<div class="list menu">${htmlList(rs.map(link))}</div>`))
    }<div class="toggles sheet"><button type="button" class="btn" data-tg="privacy" data-onclick="App.togglePrivacy()"></button><button class="btn" data-onclick="App.refreshPage()">Refresh</button><button class="btn" data-onclick="App.closeDrawer();App.recalcAll()">Recalculate everything</button>${
    el('ffLink').hidden ? '' : html`<a class="btn" href="${el('ffLink').getAttribute('href')}" target="_blank" rel="noopener">Open Firefly III ↗</a>`}${
    window.MONEY_NATIVE ? html`<button class="btn" data-onclick="App.nativeSettings()">App settings</button>` : ''
    }<button class="btn" data-onclick="App.signOut()">Sign out</button></div>`);
  if (App.drawToggles) App.drawToggles();
}
// Swipe a row left to show Categorize and Delete behind it, as in Mail; tap anywhere else to put it back
const ACTS = 225;          // how far an open row slides, the width of its two buttons
let openRow: HTMLElement | null = null, swallowTo = 0;
function closeRow(tr = openRow) {
  if (!tr) return;
  tr.classList.remove('swopen'); tr.style.setProperty('--sx', '0px');
  if (openRow === tr) openRow = null;
}
const TAG_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/></svg>';
const BIN_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/></svg>';
const COPY_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>';
// A new expense filled in like this one; anything else (a split, a transfer) just opens
function againTx(gid: string) {
  const m = S.txMeta && S.txMeta[gid], sp = m && m.g.type === 'withdrawal' && m.g.splits.length === 1 ? m.g.splits[0] : null;
  if (!sp) return App.editTx(gid);
  void newTx({ description: sp.description, amount: String(sp.native), counter: sp.destination_name, category: sp.category, budget: sp.budget_id });
}
// The buttons behind a row, added the first time it's swiped
function swipeActions(tr: HTMLElement) {
  if (tr.querySelector('.swacts')) return;
  LS.set('swipeHint', true);
  const td = document.createElement('td'), gid = tr.dataset.gid!;
  td.className = 'swacts';
  const btn = (cls: string, svg: string, label: string, go: () => void) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = cls; b.innerHTML = svg + '<span>' + label + '</span>';
    b.addEventListener('click', e => { e.stopPropagation(); go(); });
    td.appendChild(b);
  };
  btn('sw-cat', TAG_SVG, 'Categorize', () => {
    closeRow(tr);
    const c = tr.querySelector<HTMLElement>('.cat-s.inl');      // a split transaction has no one category: open it instead
    if (c) App.pick(c); else App.editTx(gid);
  });
  btn('sw-copy', COPY_SVG, 'Again', () => { closeRow(tr); againTx(gid); });
  btn('sw-del', BIN_SVG, 'Delete', () => { buzz(BUZZ_DELETE); closeRow(tr); tr.removeAttribute('data-onclick'); App.softDeleteTx([gid]); });
  tr.appendChild(td);
}
export function bindSwipe() {
  if (!('ontouchstart' in window)) return;
  if (!document.documentElement.dataset.swipe) {
    document.documentElement.dataset.swipe = '1';
    // A touch anywhere but the open row closes it, and a tap on another row only closes it (doesn't open that row)
    document.addEventListener('touchstart', e => {
      if (!openRow || openRow.contains(e.target as Node)) return;
      closeRow(); swallowTo = Date.now() + 600;
    }, { passive: true, capture: true });
    document.addEventListener('click', e => {
      if (Date.now() < swallowTo && (e.target as Element).closest('#view tr[data-gid]')) { e.stopPropagation(); e.preventDefault(); }
      swallowTo = 0;
    }, true);
  }
  // Nothing on a row shows that it slides, so say so once, until it is dismissed or the first swipe
  const pg = page(), feed = pg?.querySelector('table.feed');
  if (!feed) pg?.querySelector('.swipe-hint')?.remove();
  else if (!LS.get('swipeHint', false) && !pg!.querySelector('.swipe-hint')) {
    const p = document.createElement('p'); p.className = 'sub-s swipe-hint'; p.textContent = 'Shortcut: swipe a row left for Categorize, Again and Delete (or tap the row). ';
    const b = document.createElement('button'); b.type = 'button'; b.className = 'link'; b.textContent = 'Got it';
    b.onclick = () => { LS.set('swipeHint', true); dismiss(p); };
    p.appendChild(b); feed.before(p);
  }
  pg?.querySelectorAll<HTMLElement>('tr[data-gid]:not([data-sw])').forEach(tr => {
    tr.dataset.sw = '1';
    let x0 = 0, y0 = 0, dx = 0, from = 0, dir = 0;      // dir: 0 not yet known, 1 sideways, 2 scrolling
    tr.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; dir = 0; from = tr.classList.contains('swopen') ? -ACTS : 0; }, { passive: true });
    tr.addEventListener('touchmove', e => {
      if (dir === 2) return;
      dx = e.touches[0].clientX - x0; const dy = e.touches[0].clientY - y0;
      if (!dir) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        dir = Math.abs(dy) > Math.abs(dx) ? 2 : 1;
        if (dir === 2) return;
        swipeActions(tr); tr.classList.add('swiping');
      }
      let x = from + dx;
      if (x > 0) x = 0;
      else if (x < -ACTS) x = -ACTS - Math.sqrt(-ACTS - x) * 4;     // past the buttons it gives a little, then resists
      tr.style.setProperty('--sx', x.toFixed(1) + 'px');
    }, { passive: true });
    const end = () => {
      if (dir !== 1) return;
      dir = 0; tr.classList.remove('swiping');
      const hint = tr.closest('.pg')?.querySelector<HTMLElement>('.swipe-hint'); if (hint) dismiss(hint);       // (now that no finger is on the list it moves)
      if (from + dx < (from ? -ACTS + 40 : -60)) { if (!from) buzz(6); tr.classList.add('swopen'); tr.style.setProperty('--sx', -ACTS + 'px'); openRow = tr; }
      else closeRow(tr);
    };
    tr.addEventListener('touchend', end); tr.addEventListener('touchcancel', end);
    // A tap on an open row closes it instead of opening the transaction
    tr.addEventListener('click', e => {
      if (!tr.classList.contains('swopen') || (e.target as Element).closest('.swacts')) return;
      e.stopPropagation(); e.preventDefault(); closeRow(tr);
    }, true);
  });
}

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  refreshPage() { closeDrawer(); refreshAll({ visible: true }).catch(() => {}); },
  againTx,
  drawTabbar,
  moreSheet,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
