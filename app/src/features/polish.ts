import { html } from '../core/html';
import { api, eachLimited } from '../core/api';
import { withAuth } from '../core/auth';
import { App, S, arr, el, money0, sameName } from '../core/base';
import { toast } from '../core/dom';
import { dropTx, normGroup } from '../core/feed';
import { lists } from '../core/lists';
import { fold, reveal } from '../core/motion';
import { page } from '../core/turn';
import { type RouteInfo, VIEWS, hashWith, parseHash, route, viewFor } from '../core/router';
import { openPalette } from './palette';
import { bindSwipe } from './phone';
import { filling, newTx } from './txform';
import type { FFGroup, Page } from '../core/firefly';

/* Polish: prefetch on hover, after-paint effects, chart tooltips, quick add and keyboard shortcuts,
   payee memory, undo for deletes, instant rules filter. */
export const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- Prefetch a page's data when hovering its link ---------- */
const prefetched: any = {};
function prefetch(name: string) {
  if (!VIEWS[name] || name === (parseHash().name) || Date.now() - (prefetched[name] || 0) < 30000) return;
  prefetched[name] = Date.now();
  viewFor(name).then(view => view({ name, id: '', q: {} }, () => {})).catch(() => {});
}

/* ---------- After every page paint ---------- */
function afterPaint(r: RouteInfo, o: { quiet?: boolean } = {}) {
  if (!o.quiet) countUp();
  bindChart();
  bindSwipe();
  if (App.fillStrip) App.fillStrip();       // Transactions: a month strip that came before its page was on screen
  if (App.afterPaint2) App.afterPaint2(r);
}
// A tab you've seen before comes back from memory without a paint: its numbers count up all the same
function replayIn() { countUp(); }
// Every page you open eases in, first visit or not (playIn, core/turn.ts), and its big numbers count up. Refreshes of the page you're on don't.
function countUp() {
  if (reduceMotion) return;
  page()?.querySelectorAll<HTMLElement>('[data-count]').forEach(node => {
    const target = parseFloat(node.dataset.count!); if (!isFinite(target) || Math.abs(target) < 1) return;
    const t0 = performance.now(), dur = 520;
    node.dataset.cu = String(t0);        // a newer count on this number takes over: two loops never fight
    const step = (now: number) => {
      if (node.dataset.cu !== String(t0)) return;
      const p = Math.min(1, Math.max(0, now - t0) / dur), e = 1 - Math.pow(1 - p, 3);       // (a frame's time can be from before the count began)
      node.textContent = money0(target * e);
      if (p < 1 && node.isConnected) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
const charted = new WeakSet<Element>();       // a chart that stays on screen through a redraw is bound once
function bindChart() {
  document.querySelectorAll<HTMLElement>('#view svg.flowchart').forEach(svg => {
    if (charted.has(svg)) return; charted.add(svg);
    svg.addEventListener('mousemove', e => {
      const hit = (e.target as HTMLElement).closest && (e.target as HTMLElement).closest<HTMLElement>('[data-i]'); const tip = el('tip');
      if (!hit) { tip.hidden = true; return; }
      const d = (S.chartData || [])[Number(hit.dataset.i)]; if (!d) return;
      tip.innerHTML = String(html`<strong>${d.label}</strong><br>Earned ${money0(d.income)}<br>Spent ${money0(d.spend)}<br>Kept ${money0(d.income - d.spend)}`);
      tip.hidden = false;
      // Pin the tip centred above the hovered month rather than at the cursor, so it never covers a neighbour's bars
      const col = (hit.closest('.col')?.querySelector('.band') || hit).getBoundingClientRect(), w = tip.offsetWidth, hgt = tip.offsetHeight;
      tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, col.left + col.width / 2 - w / 2)) + 'px';
      tip.style.top = (col.top - hgt - 8 >= 8 ? col.top - hgt - 8 : col.bottom + 8) + 'px';
    });
    svg.addEventListener('mouseleave', () => { el('tip').hidden = true; });
    svg.addEventListener('click', e => {
      const hit = (e.target as HTMLElement).closest && (e.target as HTMLElement).closest<HTMLElement>('[data-i]'); const d = hit && (S.chartData || [])[Number(hit.dataset.i)];
      if (!d || !d.go) return;
      el('tip').hidden = true;
      const [kind, a, b] = d.go.split(':');
      if (kind === 'month') { S.all = false; S.y = +a; S.m = +b; route(); }
      if (kind === 'report') location.hash = '#/reports?start=' + a + '&end=' + b;
    });
  });
}

/* ---------- Hover tooltips for chart points ---------- */
let touchAt = 0;   // a tap also sends a mousemove; the tap already placed the tip above the finger
let moveRaf = 0, moveEv: MouseEvent | null = null;
document.addEventListener('mousemove', e => {      // at most once a frame: reading the tip's size forces a layout
  moveEv = e;
  if (!moveRaf) moveRaf = requestAnimationFrame(() => { moveRaf = 0; if (moveEv) placeTip(moveEv); });
}, { passive: true });
function placeTip(e: MouseEvent) {
  if (Date.now() - touchAt < 800) return;
  const t = e.target && (e.target as HTMLElement).closest ? (e.target as HTMLElement).closest('[data-tip], [title]:not(.leaflet-marker-icon)') : null, tip = el('tip');
  const title = t?.getAttribute('title');      // the browser's own tip can't be themed: its words move to ours
  if (t && title) {
    if (!t.hasAttribute('aria-label') && !t.textContent?.trim()) t.setAttribute('aria-label', title);
    t.setAttribute('data-tip', title); t.removeAttribute('title');
  }
  if (!t) { if (tip.dataset.src === 'pt') { tip.hidden = true; tip.dataset.src = ''; } return; }
  tip.textContent = t.getAttribute('data-tip'); tip.dataset.src = 'pt'; tip.hidden = false;
  const w = tip.offsetWidth, hgt = tip.offsetHeight;
  tip.style.left = Math.min(innerWidth - w - 8, e.clientX + 14) + 'px';
  tip.style.top = (e.clientY + hgt + 20 > innerHeight ? e.clientY - hgt - 12 : e.clientY + 14) + 'px';
}
document.addEventListener('scroll', () => { const tip = el('tip'); if (tip.dataset.src === 'pt') tip.hidden = true; }, true);
// Activity grid: the parts far to the left are empty (activityPanel, charts.ts) until you scroll near them, or the window gets wider
function near() {
  document.querySelectorAll('.ag-part.far').forEach(p => { const box = p.closest('.ag-scroll')!.getBoundingClientRect(); if (p.getBoundingClientRect().right < box.left - 700) return;
    p.classList.remove('far'); const t = p.querySelector('template'); if (t) t.replaceWith(t.content);
  });
}
document.addEventListener('scroll', e => { if (e.target instanceof Element && e.target.matches('.ag-scroll')) near(); }, { capture: true, passive: true });
addEventListener('resize', near);
// Activity grid: pointing at (or tapping) a trend keeps its days and flattens the rest, in the same frame
document.addEventListener('pointerover', e => {
  const at = e.target instanceof Element ? e.target : null, key = at?.closest<HTMLElement>('[data-hl]')?.dataset.hl, wrap = at?.closest('.ag-wrap') || null;
  document.querySelectorAll('.ag-wrap.hl').forEach(w => { if (w !== wrap || !key) w.classList.remove('hl'); });
  if (!wrap || !key) return;
  wrap.classList.add('hl');
  wrap.querySelectorAll('.ag-c').forEach(c => c.classList.toggle('on', c.classList.contains(key)));
});
// Ring charts: the slice under the pointer stands out, with its row in the list beside it; on a phone a tap on any chart point shows its tip above the finger
let ringT: ReturnType<typeof setTimeout> | undefined;
function ringHot(seg: Element | null) {
  if (seg instanceof HTMLElement && seg.matches('.part[data-cat]')) {
    const d = seg.closest('.share')?.querySelector('.donut');
    seg = d ? [...d.querySelectorAll<HTMLElement>('.seg:not(.tag-seg)')].find(x => x.dataset.cat === (seg as HTMLElement).dataset.cat) || null : null;
  }
  document.querySelectorAll('.donut.hot').forEach(d => { if (!seg || !d.contains(seg)) {
    d.classList.remove('hot'); d.querySelectorAll('.cat-expanded,.tag-show').forEach(x => x.classList.remove('cat-expanded', 'tag-show'));
    d.closest('.share')?.querySelectorAll('.part.hot').forEach(p => p.classList.remove('hot'));
  } });
  if (!seg) return;
  const d = seg.closest('.donut')!;
  d.classList.add('hot'); d.querySelectorAll('.seg:not(.tag-seg)').forEach(x => x.classList.toggle('on', x === seg));
  const cat = (seg as HTMLElement).dataset.cat;
  const tags = [...d.querySelectorAll<HTMLElement>('.tag-seg')].filter(x => !!cat && x.dataset.parent === cat);
  (seg as HTMLElement).classList.toggle('cat-expanded', tags.length > 0);
  d.querySelectorAll<HTMLElement>('.tag-seg').forEach(x => x.classList.toggle('tag-show', !!cat && x.dataset.parent === cat));
  d.closest('.share')?.querySelectorAll<HTMLElement>('.part').forEach(p => p.classList.toggle('hot', p.dataset.cat === cat));
}
document.addEventListener('pointerover', e => {
  if (e.pointerType !== 'mouse') return;
  const target = e.target instanceof Element ? e.target : null;
  if (target?.closest('.donut .tag-seg.tag-show')) return;
  ringHot(target?.closest('.donut .seg:not(.tag-seg)[data-tip], .share .part[data-cat]') || null);
});
document.addEventListener('pointerup', e => {
  if (e.pointerType === 'mouse') return;
  touchAt = Date.now();
  const seg = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-tip]') : null, tip = el('tip');
  if (!seg?.matches('.donut .tag-seg.tag-show')) {
    const category = seg && (seg.matches('.donut .seg:not(.tag-seg), .share .part[data-cat]')) ? seg : null;
    ringHot(category);
  }
  clearTimeout(ringT);
  if (!seg) { if (tip.dataset.src === 'ring' || tip.dataset.src === 'pt') tip.hidden = true; return; }
  tip.textContent = seg.getAttribute('data-tip'); tip.dataset.src = 'ring'; tip.hidden = false;
  const w = tip.offsetWidth, hgt = tip.offsetHeight;
  tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, e.clientX - w / 2)) + 'px';
  tip.style.top = (e.clientY - hgt - 18 >= 8 ? e.clientY - hgt - 18 : e.clientY + 18) + 'px';
  ringT = setTimeout(() => { tip.hidden = true; ringHot(null); }, 2500);
});

/* ---------- Drill-down: numbers, labels and slices in charts that open what's behind them ---------- */
// Any element with data-go opens it when clicked: a page (#/transactions?category=…), a month of the Overview
// (month:y:m) or of the page you're on (at:y:m), a day in the list below (day:date), a Reports range (report:start:end) or one transaction (tx:id). On a phone a chart point's first tap shows its tip, with a hint,
// and a second tap on it opens it (so a tip can be read without leaving the page); rows and amounts open at once.
let goArm: { node: Element, at: number } | null = null, lastPointer = 'mouse';
document.addEventListener('pointerdown', e => { lastPointer = e.pointerType || 'mouse'; }, true);
export function drill(go: string) {
  const [kind, a, b] = go.split(':');
  el('tip').hidden = true;
  if (kind === 'month') { S.all = false; S.y = +a; S.m = +b; if (location.hash.replace(/^#\/?/, '') === '') route(); else location.hash = '#/'; return; }
  if (kind === 'at') {      // (a page showing other dates than a month's drops them)
    S.all = false; S.y = +a; S.m = +b;
    const h = hashWith({ start: '', end: '', page: '' }); if (h === hashWith({})) route(); else location.hash = h;
    return;
  }
  if (kind === 'day') { App.txDay(a, true); return; }
  if (kind === 'tx') { App.editTx(a); return; }
  if (kind === 'report') { location.hash = '#/reports?start=' + a + '&end=' + b; return; }
  if (go === location.hash) route(); else location.hash = go;
}
document.addEventListener('click', e => {
  const t = e.target instanceof Element ? e.target.closest<HTMLElement | SVGElement>('[data-go]') : null;
  if (!t || t.closest('svg.flowchart')) return;          // the cash-flow bars have their own handler (bindChart)
  // A link or button inside the row (a category's name) does its own thing
  const inner = (e.target as Element).closest('a[href], button, input, select, label');
  if (inner && t.contains(inner) && inner !== t) return;
  const go = t.getAttribute('data-go'); if (!go) return;
  // On touch, the first tap expands a category into its tags. Keep the chart open so the next tap can inspect a tag;
  // category transactions remain available from the category name in the legend.
  if (lastPointer !== 'mouse' && t.matches('.donut [data-cat].cat-expanded')) { e.preventDefault(); return; }
  if (lastPointer !== 'mouse' && t.hasAttribute('data-tip')) {
    if (!goArm || goArm.node !== t || Date.now() - goArm.at > 2500) {
      goArm = { node: t, at: Date.now() };
      const tip = el('tip'); if (!tip.hidden && !/Tap again/.test(tip.textContent || '')) tip.textContent += '\nTap again to open';
      return;
    }
  }
  goArm = null; e.preventDefault();
  drill(go);
});

/* ---------- Quick add + keyboard shortcuts ---------- */
export async function quickAdd() { await lists(); const r = parseHash(); newTx(r.name === 'account' && r.id ? { account: r.id } : {}); }
export const typing = (e: Event) => { const t = e.target as HTMLElement | null; return t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)); };
document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (!el('app').hidden) openPalette(); return; }
  if (el('app').hidden || typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
  if (el('drawer').classList.contains('open') || !el('palette').hidden || el<HTMLDialogElement>('confirm').open) return;
  if (e.key === 'n' || e.key === 'N') { e.preventDefault(); quickAdd(); }
  if (e.key === '/') { e.preventDefault(); const s = document.querySelector<HTMLInputElement>('#view .search input'); if (s) s.focus(); else openPalette(); }
});

/* ---------- Payee memory: fill category/budget from the last time ---------- */
export function payeeFill(i: number, name: string) {
  const p = fillFromPayee(i, name); filling.add(p);
  return p.finally(() => filling.delete(p));
}
async function fillFromPayee(i: number, name: string) {
  const f = S.form; if (!f || !name || !name.trim()) return;
  // This part of the form, unless the form was closed or another name typed since: then the answer is no longer wanted
  const part = () => {
    const card = S.form === f ? document.querySelector<HTMLElement>('#txForm .split[data-i="' + i + '"]') : null, who = card?.querySelector<HTMLInputElement>('[data-k="counter"]')?.value.trim();
    return card && (!who || sameName(who, name)) ? card : null;
  };
  // The category carried over from the last transaction was a guess for an empty form. Now there is a payee it goes: theirs
  // replaces it, and one Money doesn't know starts without.
  if (i === 0 && f.catPre) {
    const cat = part()?.querySelector<HTMLInputElement>('[data-k="category"]');
    if (cat && cat.value === f.catPre) cat.value = f.splits[0].category = '';
    f.catPre = undefined;
  }
  const L = S.lists!, pool = f.type === 'withdrawal' ? L.expense : L.revenue;
  const acc = pool.find(a => sameName(a.name, name)); if (!acc) return;
  try {
    const res = await api<Page<FFGroup>>('/accounts/' + acc.id + '/transactions', { params: { limit: 25, page: 1 } });
    const mine = arr(res).map(normGroup).flatMap(g => g.splits).filter(x => x.source_id === acc.id || x.destination_id === acc.id);
    const s = mine.find(x => x.category) || mine[0];       // most recent one that was categorized
    const tagged = mine.find(x => x.tags.length);          // latest tagged movement for this payee
    const card = part(); if (!card || (!s && !tagged)) return;
    const set = (k: string, v: string) => { const inp = card.querySelector<HTMLInputElement | HTMLSelectElement>('[data-k="' + k + '"]'); if (inp && !inp.value && v) { inp.value = v; inp.classList.add('filled'); f.splits[i][k] = v; return true; } return false; };
    if (s) {
      // The account this payee is usually paid from, while the one the form opened with is untouched
      const usual = f.type === 'withdrawal' ? s.source_id : s.destination_id, sel = el<HTMLSelectElement>('f-main');
      if (!f.id && f.type !== 'transfer' && f.defMain && sel && f.main === f.defMain && sel.value === f.defMain && usual && usual !== f.main && L.own.some(a => a.id === usual) && [...sel.options].some(o => o.value === usual)) { sel.value = usual; f.main = f.src = usual; }
      set('category', s.category);
      if (f.type === 'withdrawal') set('budget', s.budget_id);
      if (!card.querySelector<HTMLInputElement>('[data-k="description"]')!.value) set('description', s.description);
      if (s.native && (!s.cur || s.cur === S.currency) && !s.unconv) set('amount', String(s.native));   // the usual amount for this payee; type over it to change
    }
    if (tagged && set('tags', tagged.tags.join(', '))) {
      const more = card.querySelector<HTMLDetailsElement>('.tx-more');
      // While another field is being typed in ("Describe it" redraws on every key) it just opens: sliding it open
      // scrolls the sheet down to it, and that field out of sight
      if (more && document.activeElement?.matches('input[type=text], textarea') && !more.contains(document.activeElement)) more.open = true;
      else if (more) fold(more, true);
    }
  } catch (e) { /* suggestions are optional */ }
}

/* ---------- Undo for deleting transactions ---------- */
const UNDO_MS = 10000;
// Hovering or focusing the bar pauses the countdown (someone reaching for Undo, or a keyboard user who Tabbed to it)
let undoArm: (() => void) | null = null;
{
  const box = el('undo');
  const hold = () => { if (S.undoCommit) { clearTimeout(S.undoT); box.classList.add('held'); } };
  const release = () => { if (S.undoCommit && undoArm && !box.matches(':hover, :focus-within')) { box.classList.remove('held'); undoArm(); } };
  box.addEventListener('pointerenter', hold); box.addEventListener('focusin', hold);
  box.addEventListener('pointerleave', release); box.addEventListener('focusout', () => setTimeout(release, 0));
}
// more: what the bar says instead, and what else Undo has to take back (a transfer made of the two that are going, pages/review.ts)
function softDeleteTx(ids: string[], more: { said?: string, undo?: () => Promise<unknown> } = {}) {
  ids.forEach(id => S.pendingDel.add(id));
  dropTx(ids);
  S.sel = new Set(); if (el('bulkbar')) reveal(el('bulkbar'), false);
  const box = el('undo'); clearTimeout(S.undoT);
  let undone = false;
  const commit = async (leaving = false) => {
    if (box.contains(document.activeElement)) el('view').focus();      // focus must not fall back to the page's start when the bar goes
    box.hidden = true; box.classList.remove('held');
    if (undone) return;
    let failed = 0;
    await eachLimited(ids, 4, async id => { try { await api('/transactions/' + id, { method: 'DELETE', keepalive: leaving }); } catch (e) { failed++; } S.pendingDel.delete(id); });
    if (failed) toast(failed + ' couldn’t be deleted');
    if (['', 'transactions', 'account', 'review'].includes(parseHash().name)) route();
  };
  if (S.undoCommit) S.undoCommit();              // finish any earlier pending delete first
  S.undoCommit = (leaving?: boolean) => { clearTimeout(S.undoT); S.undoCommit = null; commit(leaving === true); };
  box.innerHTML = String(html`<span>${more.said || (ids.length === 1 ? 'Transaction deleted' : ids.length + ' transactions deleted')}</span><button type="button">Undo</button><span class="bar"></span>`);
  box.hidden = false;
  box.querySelector('button')!.onclick = () => {
    undone = true; clearTimeout(S.undoT); S.undoCommit = null; box.classList.remove('held'); box.hidden = true; el('view').focus();
    ids.forEach(id => S.pendingDel.delete(id));
    void withAuth(async () => { try { if (more.undo) await more.undo(); toast('Restored'); } finally { route(); } });
  };
  undoArm = () => { clearTimeout(S.undoT); S.undoT = setTimeout(() => S.undoCommit && S.undoCommit(), UNDO_MS); };
  undoArm();
}
// Closing the tab, or an iPhone putting the app away, must not bring the row back: send the deletes now, with
// keepalive so the browser finishes them after the page is gone. (pagehide and a hidden page cover what
// beforeunload misses on iOS.)
const commitOnExit = () => { if (S.undoCommit) S.undoCommit(true); };
window.addEventListener('beforeunload', commitOnExit);
window.addEventListener('pagehide', commitOnExit);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') commitOnExit(); });

/* ---------- Rules: instant filter while typing ---------- */
function liveRuleFilter(q: string) {
  q = q.trim().toLowerCase();
  document.querySelectorAll<HTMLDetailsElement>('.rulegroup').forEach(g => {
    let shown = 0;
    g.querySelectorAll<HTMLElement>('td[data-text]').forEach(td => { const ok = !q || td.dataset.text!.includes(q); td.parentElement!.hidden = !ok; if (ok) shown++; });
    g.hidden = Boolean(q && !shown && !g.querySelector('summary')!.textContent.toLowerCase().includes(q));
    if (q && shown) g.open = true;
  });
}

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  prefetch,
  afterPaint,
  replayIn,
  quickAdd,
  payeeFill,
  softDeleteTx,
  liveRuleFilter,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
