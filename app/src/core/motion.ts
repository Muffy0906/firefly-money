/* Motion: the moves every page, sheet and menu shares, so what closes does it as smoothly as what opens. For all of them:
   - The state changes at once (hidden, open, where the focus is) and only the picture takes its time: code, keys and screen
     readers never wait for an animation.
   - A move that is overtaken goes on from where things are on screen, not from its start.
   - Nothing runs at rest, and with Reduce motion on (or no animation support) everything is simply there.
   Small floating things (menus, pickers, tips, the Undo bar) need none of this: money.css opens and closes them from `hidden`. */

const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)');
export const still = () => !!reduce?.matches || !Element.prototype.animate || document.hidden;
// The same curves as in money.css
export const GLIDE = 'cubic-bezier(.32, .72, 0, 1)', ENTER = 'cubic-bezier(.2, .8, .2, 1)';
// A short way takes less time than a long one, within reason
const span = (px: number) => Math.round(Math.min(380, 200 + Math.sqrt(Math.abs(px)) * 8));
type Run = { finished: Promise<unknown>, cancel: () => void };
const after = (a: Run, then: () => void) => { a.finished?.then(then, () => {}); };       // (an animation that was cancelled has been overtaken)
const num = (v: string) => parseFloat(v) || 0;

/* ---------- Opening and closing to a height ---------- */
type Move = { a: Run[], done: () => void };
const moving = new WeakMap<Element, Move>();
// Ends the move an element is in, where it is
function settle(n: Element) {
  const m = moving.get(n); if (!m) return;
  moving.delete(n); m.a.forEach(a => a.cancel()); m.done();
}
function start(n: Element, a: Run[], done: () => void) {
  const m = { a, done }; moving.set(n, m);
  after(a[0], () => { if (moving.get(n) === m) settle(n); });
}
// Nothing past the bottom of the screen needs animating: a long list opens to there and is then simply all there
const inView = (n: Element, h: number, least = 0) => Math.min(h, Math.max(least, innerHeight - n.getBoundingClientRect().top + 80));

const SIDES = ['minHeight', 'paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth', 'marginTop', 'marginBottom'] as const;
const boxOf = (n: Element): Keyframe => { const c = getComputedStyle(n); return { height: c.height, opacity: c.opacity, overflow: 'clip', ...Object.fromEntries(SIDES.map(k => [k, c[k]])) }; };
// The room it takes when shut: none, not even the gap a column leaves before the next thing
function shutBox(n: HTMLElement): Keyframe {
  const p = n.parentElement && getComputedStyle(n.parentElement), gap = p && /flex/.test(p.display) && p.flexDirection.startsWith('column') ? num(p.rowGap) : 0;
  return { height: '0px', opacity: 0, overflow: 'clip', ...Object.fromEntries(SIDES.map(k => [k, '0px'])), marginBottom: -gap + 'px' };
}
// Shows or hides a block, a form row or a list in place (or whichever it isn't now): it opens to its height and what is under it moves along
export function reveal(n: HTMLElement, show = !!n.hidden) {
  if (n.hidden !== show) return;
  const from = moving.has(n) ? boxOf(n) : null, up = !!n.offsetHeight;
  settle(n);
  if (show) {
    n.hidden = false;
    if (still() || !n.offsetHeight) return;
    const to = boxOf(n), h = n.offsetHeight, part = inView(n, h) / h;
    start(n, [n.animate([from || shutBox(n), { ...to, height: num(to.height as string) * part + 'px' }], { duration: span(h), easing: GLIDE })], () => {});
    return;
  }
  if (still() || !up) { n.hidden = true; return; }
  const c = getComputedStyle(n), was = n.style.display, h = n.offsetHeight, at = from || { ...boxOf(n), height: num(c.height) * inView(n, h) / h + 'px' };
  // (hidden from now on; .closing keeps it on screen until it has shut)
  n.style.display = c.display; n.classList.add('closing'); n.hidden = true;
  start(n, [n.animate([at, shutBox(n)], { duration: span(h) * .85, easing: GLIDE, fill: 'forwards' })], () => { n.classList.remove('closing'); n.style.display = was; });
}
// Takes something off the page for good: it shuts first
export function dismiss(n: HTMLElement, then?: () => void) {
  if (still() || !n.offsetHeight) { n.remove(); then?.(); return; }
  reveal(n, false);
  const m = moving.get(n); if (!m) { n.remove(); then?.(); return; }
  const done = m.done; going.add(n); m.done = () => { going.delete(n); done(); n.remove(); then?.(); };
}
// What is still on its way out. A page about to be drawn again, or put away, is without it first
const going = new Set<HTMLElement>();
export const finish = () => going.forEach(settle);
// Takes rows off a list for good: rows that are boxes (display) shut, those of a real table fade while the rest closes up
export function dropRows(list: HTMLElement[]) {
  const flat = list.filter(n => getComputedStyle(n).display.startsWith('table'));
  list.forEach(n => { if (!flat.includes(n)) dismiss(n); });
  if (flat.length) closeUp(flat, () => flat.forEach(n => n.remove()));
}

/* ---------- Folds (<details>) ---------- */
// WebKit can't animate a fold's own height and shows it open in one jump; this slides every fold the same way in every browser.
// While one shuts, .folding keeps what is in it on screen (money.css).
export function fold(d: HTMLDetailsElement, open = !d.open) {
  if (d.open === open) return;
  const was = d.getBoundingClientRect().height, mid = moving.has(d), inner = [...d.children].filter(c => c.tagName !== 'SUMMARY' && !(c instanceof HTMLElement && c.hidden));
  settle(d);
  d.open = open;
  if (still() || !was) return;
  const all = d.getBoundingClientRect().height, least = Math.min(was, all), from = mid ? was : inView(d, was, least), to = inView(d, all, least);
  if (Math.abs(to - from) < 1) return;
  if (!open) d.classList.add('folding');
  const c = getComputedStyle(d), pad = c.boxSizing === 'border-box' ? 0 : num(c.paddingTop) + num(c.paddingBottom) + num(c.borderTopWidth) + num(c.borderBottomWidth);
  const ms = span(to - from), frame = (h: number) => ({ height: Math.max(0, h - pad) + 'px', overflowY: 'clip' });
  const run: Run[] = [d.animate([frame(from), frame(to)], { duration: ms, easing: GLIDE })];
  // What is in it fades as it goes, unless it is long: the edge that uncovers it says enough
  if (inner.length < 9 && Math.max(was, all) < innerHeight * 1.5) inner.forEach(k => run.push(k.animate([{ opacity: open ? 0 : 1 }, { opacity: open ? 1 : 0 }], { duration: ms * (open ? .8 : .5), easing: 'ease', fill: 'both' })));
  start(d, run, () => d.classList.remove('folding'));
  if (open) follow(d, from, to);
}
// A fold at the bottom of a sheet opens below what shows of it: the sheet scrolls along, as far as the fold's own heading
function follow(d: HTMLElement, from: number, to: number) {
  const box = d.closest<HTMLElement>('.drawer > .body'); if (!box) return;
  const r = d.getBoundingClientRect(), b = box.getBoundingClientRect(), far = Math.min(r.top + to + 16 - b.bottom, r.top - b.top - 8), at = box.scrollTop, m = moving.get(d);
  if (far < 4) return;
  let mine = true; const stop = () => { mine = false; };
  box.addEventListener('touchstart', stop, { once: true, passive: true }); box.addEventListener('wheel', stop, { once: true, passive: true });
  const step = () => {
    if (!mine || !d.isConnected) return;
    const live = moving.get(d) === m;
    box.scrollTop = at + far * (live ? Math.min(1, (d.getBoundingClientRect().height - from) / (to - from)) : 1);
    if (live) requestAnimationFrame(step); else { box.removeEventListener('touchstart', stop); box.removeEventListener('wheel', stop); }
  };
  requestAnimationFrame(step);
}
// (on window: after the page's own handlers for the same press, which still see the fold as it was)
window.addEventListener('click', e => {
  const t = e.target instanceof Element ? e.target : null, s = t?.closest('summary'), d = s?.parentElement;
  if (!t || !s || e.defaultPrevented || !(d instanceof HTMLDetailsElement)) return;
  const own = t.closest('a, button, input, select, textarea, label');
  if (own && s.contains(own)) return;          // a button in the heading does its own thing
  e.preventDefault();
  if (d.classList.contains('foot-more')) flyout(d); else fold(d);
});
// A fold that is a menu (the ⋯ in a form's footer): what it holds floats over the page, so it comes and goes like any menu
export function flyout(d: HTMLDetailsElement, open = !d.open) {
  if (d.open === open) return;
  const menu = d.lastElementChild as HTMLElement, at = getComputedStyle(menu), from = d.open || moving.has(d) ? { opacity: at.opacity, transform: at.transform } : { opacity: 0, transform: 'scale(.96)' };
  settle(d); d.open = open;
  if (still()) return;
  if (!open) d.classList.add('folding');
  start(d, [menu.animate([from, open ? { opacity: 1, transform: 'none' } : { opacity: 0, transform: 'scale(.96)' }], { duration: 150, easing: ENTER, fill: 'both' })], () => d.classList.remove('folding'));
}

// One thing takes another's place: it fades in there while the box they are in goes to its height. The first one opens, the last one shuts.
export function swap(was: HTMLElement | null | undefined, now: HTMLElement | null | undefined) {
  if (was === now) return;
  if (!was || !now) return was ? reveal(was, false) : now ? reveal(now, true) : undefined;
  stretch(now.parentElement!, () => { settle(was); settle(now); was.hidden = true; now.hidden = false; });
  arrive(now, 0);
}
// A box goes to the height that `change` gives it, unless neither edge can be seen
const edge = (box: Element, a: number, b: number) => { const t = box.getBoundingClientRect().top; return Math.abs(a - b) > 1 && t + Math.min(a, b) < innerHeight && t + Math.max(a, b) > 0; };
// (a card that fills its place in a row does so again once it is there)
const tall = (h: number): Keyframe => ({ height: h + 'px', minHeight: '0px', flexGrow: 0, flexShrink: 0, flexBasis: 'auto', overflowY: 'clip' });
function stretch(box: HTMLElement | null, change: () => void) {
  if (!box) return change();
  const from = box.offsetHeight; settle(box); change();
  const to = box.offsetHeight;
  if (!still() && from && edge(box, from, to)) start(box, [box.animate([tall(from), tall(to)], { duration: 300, easing: GLIDE })], () => {});
}

/* ---------- Things that change places ---------- */
// How far along a move is, on the curve above
const curve = (p: number) => { let lo = 0, hi = 1, t = p; for (let i = 0; i < 20; i++) { t = (lo + hi) / 2; const x = 3 * (1 - t) ** 2 * t * .32 + t ** 3; if (x < p) lo = t; else hi = t; } return 3 * (1 - t) ** 2 * t * .72 + 3 * (1 - t) * t ** 2 + t ** 3; };
// Carries something from one offset to another (from its own place, in px). On a sharp screen, as every phone has, the
// browser does it off the main thread at the display's full rate. On an ordinary monitor Chrome blurs text while an
// animation moves it, so there it goes in whole pixels, a step a frame.
type XY = [number, number];
const dots = () => devicePixelRatio || 1;
function carry(n: HTMLElement, from: XY, to: XY, ms: number, stay = false): Run {
  const at = ([x, y]: XY) => x + 'px ' + y + 'px';
  if (dots() >= 1.5) return n.animate([{ translate: at(from) }, { translate: at(to) }], { duration: ms, easing: GLIDE, fill: stay ? 'forwards' : 'none' });
  let raf = 0; const t0 = performance.now(), d = dots(), put = (k: number) => { n.style.translate = at(from.map((v, i) => Math.round((v + (to[i] - v) * k) * d) / d) as XY); };
  put(0);
  const finished = new Promise<void>(done => {
    const step = (now: number) => { const p = Math.min(1, Math.max(0, (now - t0) / ms)); put(curve(p)); if (p < 1 && n.isConnected) { raf = requestAnimationFrame(step); return; } if (!stay) n.style.translate = ''; done(); };
    raf = requestAnimationFrame(step);
  });
  return { finished, cancel: () => { cancelAnimationFrame(raf); n.style.translate = ''; } };
}
const seen = (a: DOMRect, b: DOMRect) => Math.min(a.top, b.top) < innerHeight + 80 && Math.max(a.bottom, b.bottom) > -80;       // (on screen before or after)
const gliding = new WeakMap<Element, Run>();
export const letGo = (n: Element) => { const m = gliding.get(n); gliding.delete(n); m?.cancel(); };       // (before measuring where it belongs)
function travel(n: Element, runs: Run[], done = () => {}) {
  const m = { finished: Promise.all(runs.map(r => r.finished)), cancel: () => { runs.forEach(r => r.cancel()); done(); } };
  gliding.set(n, m); after(m, () => { if (gliding.get(n) === m) letGo(n); });
}
export const moveFrom = (n: HTMLElement, from: XY, ms = 300) => travel(n, [carry(n, from, [0, 0], ms)]);

// Where things are on screen before a change (outer ones before what is in them), and what holds them
export type Places = Map<HTMLElement, { at: DOMRect, up: Element | null }>;
export const places = (list: Iterable<HTMLElement>): Places => new Map(still() ? [] : [...list].map(n => [n, { at: n.getBoundingClientRect(), up: n.parentElement }]));
// From there they go to where the change has put them. All are measured first and then moved, so the page is laid out twice however many
// there are, and what is in something that moves only moves by what is left. size: a card also takes its new size on the way, and one
// that is no longer on the page fades where it stood.
export function resettle(was: Places, list = [...was.keys()], { ms = 0, size = true } = {}) {
  if (!was.size || still()) return;
  list.forEach(letGo);
  const now = list.map(n => n.isConnected ? n.getBoundingClientRect() : null), by = new Map<Element, XY>();
  const margins = list.map((n, i) => { const a = was.get(n)?.at, b = now[i]; return size && a && b && grows(n, a, b) ? getComputedStyle(n) : null; }).map(c => c && [num(c.marginRight), num(c.marginBottom)] as XY);
  // Of what moves: how far at most (a long way takes longer, for all of them), and where the first of them was (from far below the screen they start at its edge)
  let most = 0, first = Infinity;
  list.forEach((n, i) => { const a = was.get(n)?.at, b = now[i]; if (!a || !b || !a.width || !b.width || !seen(a, b) || Math.abs(a.top - b.top) < 1) return; most = Math.max(most, Math.abs(a.top - b.top)); first = Math.min(first, a.top); });
  const far = first > innerHeight && most ? first - innerHeight : 0; ms ||= most - far > innerHeight * .6 ? 420 : 320;
  const held = (e: Element | null): XY => { for (; e; e = e.parentElement) { const d = by.get(e); if (d) return d; } return [0, 0]; };
  list.forEach((n, i) => {
    const a = was.get(n)?.at, b = now[i]; if (!b) return;
    const up = held(n.parentElement), d: XY = a && a.width && b.width && seen(a, b) ? [a.left - b.left, a.top - b.top - (a.top > innerHeight ? far : 0)] : up, x = d[0] - up[0], y = d[1] - up[1];
    const goes = Math.abs(x) + Math.abs(y) >= 1 && Math.abs(y) < innerHeight * 2.5, m = margins[i], runs: Run[] = [];
    by.set(n, goes ? d : up);
    if (goes) runs.push(carry(n, [x, y], [0, 0], ms));
    if (m) { n.classList.add('sizing'); runs.push(resize(n, a!, b, m, ms)); }
    if (runs.length) travel(n, runs, m ? () => n.classList.remove('sizing') : undefined);
  });
  if (size) was.forEach(({ at, up }, n) => { if (!n.isConnected && at.width && up?.isConnected && seen(at, at)) leave(n, at, up); });
}
// Only a card's edge shows that it grows. (not: tiles on the freeform grid, which are placed by their height, and what draws itself to its width)
const grows = (n: HTMLElement, a: DOMRect, b: DOMRect) => !!a.width && !!b.width && seen(a, b) && Math.abs(a.width - b.width) + Math.abs(a.height - b.height) >= 2 &&
  n.matches('.w, .panel:not(.daycards), .kpi, .insight, .hero, tbody.day') && !n.matches('.cards.grid > *') && !n.querySelector('.sankey, .leaflet-container');
// Its room on the page is its new one from the start (the margins make up the difference), so what is around it moves only once
function resize(n: HTMLElement, a: DOMRect, b: DOMRect, [right, bottom]: XY, ms: number): Run {
  const most = Math.max(0, innerHeight + 200 - Math.min(a.top, b.top)), wide = Math.abs(a.width - b.width) >= 1;       // (past the bottom of the screen nobody sees it)
  const box = (w: number, h: number): Keyframe => ({ ...tall(Math.min(h, most)), marginBottom: bottom + b.height - Math.min(h, most) + 'px', ...(wide ? { width: w + 'px', minWidth: '0px', maxWidth: 'none', marginRight: right + b.width - w + 'px' } : {}) });
  return n.animate([box(a.width, a.height), box(b.width, b.height)], { duration: ms, easing: GLIDE });
}
// Puts something that was just taken off the page back where it stood, under what takes its place, to fade there
function leave(n: HTMLElement, at: DOMRect, up: Element) {
  n.removeAttribute('id'); delete n.dataset.w; n.inert = true; n.setAttribute('aria-hidden', 'true'); n.classList.add('gone');
  n.style.cssText += ';position:absolute;left:0;top:0;margin:0;width:' + at.width + 'px;height:' + at.height + 'px';
  up.prepend(n);
  const r = n.getBoundingClientRect(); n.style.left = at.left - r.left + 'px'; n.style.top = at.top - r.top + 'px';
  going.add(n); start(n, [n.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 130, easing: 'ease', fill: 'forwards' })], () => { going.delete(n); n.remove(); });
}
// Everything in `list` goes from where it is to where `change` puts it
export function glide(list: Iterable<HTMLElement>, change: () => void, ms = 300) { const was = places(list); finish(); change(); resettle(was, undefined, { ms, size: false }); }
// ... and cards among them that change size, or go, do that as smoothly
export function rearrange(list: Iterable<HTMLElement>, change: () => void) { const was = places(list); finish(); change(); resettle(was); }
// What comes after `n`, on every level up to the box it is in (or the page, or the sheet): what moves when `n` takes or gives up room
function below(n: Element, box: Element | null = null) {
  const out: HTMLElement[] = [];
  for (let p: Element | null = n; p && p !== box && !p.matches('.pg, .body'); p = p.parentElement)
    for (let s = p.nextElementSibling; s; s = s.nextElementSibling) if (s instanceof HTMLElement && !s.hidden) out.push(s);
  return out;
}
// Rows of a table and tiles of a grid can't be squeezed to a height. New ones (put there by `put`) fade in while what is
// under them makes room; the card around them grows along.
const CARD = '.panel:not(.daycards)';
export function roomFor(list: HTMLElement[], put: () => void) {
  const last = list[list.length - 1]; if (!last) return put();
  const box = last.closest<HTMLElement>(CARD);
  stretch(box, () => glide(below(last, box), put));
  list.forEach((n, i) => arrive(n, 40 + Math.min(i, 8) * 25));
}
// Ones that go fade while the rest closes up over them. `gone` takes them away once that is done: until then they still take
// their room, so nothing jumps, but nothing on them can be pressed.
export function closeUp(list: HTMLElement[], gone: () => void) {
  const here = still() ? [] : list.filter(n => n.offsetHeight), first = here[0];
  if (!first) return gone();
  const box = first.closest<HTMLElement>(CARD), rest = [...new Set(here.flatMap(n => below(n, box)))].filter(n => !list.includes(n));
  const eye = rest.map(n => n.getBoundingClientRect()), tall0 = box ? box.offsetHeight : 0;
  finish(); rest.forEach(letGo); if (box) settle(box);      // (another one still closing up: go on from there)
  const sc = first.closest<HTMLElement>('.pg, .body'), y0 = sc ? sc.scrollTop : 0;
  const was = rest.map(n => n.getBoundingClientRect()), css = list.map(n => n.style.display);
  list.forEach(n => { n.style.display = 'none'; });
  // (at the bottom of the page the browser scrolls up with what is left of it: that is undone here, and happens as the rest moves)
  const y1 = sc ? sc.scrollTop : 0, now = rest.map(n => { const r = n.getBoundingClientRect(); return new DOMRect(r.left, r.top + y1 - y0, r.width, r.height); }), tall1 = box ? box.offsetHeight : 0;
  list.forEach((n, i) => { n.style.display = css[i]; n.inert = true; });
  if (sc && y1 !== y0) { sc.scrollTop = y0; if (!box) scrollAlong(sc, y0, y1, 280); }
  const run: Run[] = here.map(n => n.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, easing: 'ease', fill: 'forwards' }));
  if (box && edge(box, tall0, tall1)) run.unshift(box.animate([tall(tall0), tall(tall1)], { duration: 280, easing: GLIDE, fill: 'forwards' }));
  // (what moves takes what is in it along: that only moves by the difference)
  const by = new Map<Element, XY[]>(), none: XY[] = [[0, 0], [0, 0]], less = (a: XY, b: XY): XY => [a[0] - b[0], a[1] - b[1]];
  rest.map((n, i) => ({ n, i })).sort((a, b) => a.n.compareDocumentPosition(b.n) & 4 ? -1 : 1).forEach(({ n, i }) => {
    if (!seen(eye[i], now[i])) return;
    const from: XY = [eye[i].left - was[i].left, eye[i].top - was[i].top], to: XY = [now[i].left - was[i].left, now[i].top - was[i].top];
    let p = n.parentElement; while (p && !by.has(p)) p = p.parentElement;
    const up = p ? by.get(p)! : none, a = less(from, up[0]), b = less(to, up[1]);
    if (![...a, ...b].some(v => Math.abs(v) >= 1)) return;
    by.set(n, [from, to]); run.unshift(carry(n, a, b, 280, true));
  });
  going.add(first);
  start(first, run, () => { going.delete(first); list.forEach(n => { n.inert = false; }); gone(); });
}
// Scrolls in step with what moves
function scrollAlong(sc: HTMLElement, from: number, to: number, ms: number) {
  const t0 = performance.now(); let at = from;
  const step = (now: number) => { if (Math.abs(sc.scrollTop - at) > 2) return; const p = Math.min(1, Math.max(0, (now - t0) / ms)); sc.scrollTop = at = from + (to - from) * curve(p); at = sc.scrollTop; if (p < 1) requestAnimationFrame(step); };       // (a finger takes over)
  requestAnimationFrame(step);
}
// Scrolls there smoothly, and says when it has arrived (or was stopped on the way)
export function scrollOver(sc: HTMLElement, top: number, then: () => void) {
  if (still()) { sc.scrollTop = top; return then(); }
  let last = -1, same = 0;
  const look = () => { const y = sc.scrollTop; same = y === last ? same + 1 : 0; last = y; if (Math.abs(y - top) < 1 || same > 8) then(); else requestAnimationFrame(look); };
  sc.scrollTo({ top, behavior: 'smooth' }); requestAnimationFrame(look);
}
// Shows or hides rows that are on the page already. (parts: what is in them, when they are boxes without a layout of their own)
export function revealRows(rows: HTMLElement[], show = rows.some(r => r.hidden), parts = rows) {
  const list = rows.filter(r => r.hidden === show); if (!list.length) return;
  finish();
  if (show) return roomFor(parts, () => list.forEach(r => { r.hidden = false; }));
  if (!still() && parts.some(r => r.offsetHeight)) list.forEach(r => { r.style.display = getComputedStyle(r).display; r.classList.add('closing'); });
  list.forEach(r => { r.hidden = true; });
  closeUp(parts, () => list.forEach(r => { r.classList.remove('closing'); r.style.display = ''; }));
}
// Where something belongs, leaving out a move it is in the middle of
export function home(n: Element) {
  const r = n.getBoundingClientRect(), [x, y = 0] = (getComputedStyle(n).translate || '').split(' ').map(num);
  return new DOMRect(r.left - x, r.top - y, r.width, r.height);
}
// New ones among them fade in as the rest make room
export const arrive = (n: Element, delay = 60) => { if (!still()) n.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250, delay, easing: ENTER, fill: 'backwards' }); };
// A popup opens out of what was pressed, and shuts back into it (money.css scales it from here)
export function growFrom(box: HTMLElement, r: DOMRect) {
  const x = Math.max(0, Math.min(box.offsetWidth, (r.left + r.right) / 2 - box.offsetLeft));
  box.style.transformOrigin = x + 'px ' + (box.offsetTop >= r.top ? '0' : '100%');
}

/* ---------- Dialogs ---------- */
// A dialog closes at once, so the page behind it is live again; a copy of it fades where it stood
export function closeDialog(d: HTMLDialogElement) {
  const r = d.open && !still() ? d.getBoundingClientRect() : null;
  if (!r?.width) { d.close(); return; }
  const dim = document.createElement('div'), copy = d.cloneNode(true) as HTMLElement, scroll = [...d.querySelectorAll('*')].map(n => n.scrollTop);
  copy.removeAttribute('id'); copy.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
  copy.classList.add('ghost'); copy.inert = true; copy.setAttribute('aria-hidden', 'true');
  copy.style.cssText = 'left:' + r.left + 'px;top:' + r.top + 'px;width:' + r.width + 'px;height:' + r.height + 'px';
  dim.className = 'ghost-dim';
  d.close();
  document.body.append(dim, copy);
  copy.querySelectorAll('*').forEach((n, i) => { if (scroll[i]) n.scrollTop = scroll[i]; });
  after(dim.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: 'ease', fill: 'forwards' }), () => { dim.remove(); copy.remove(); });
  copy.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(8px) scale(.98)' }], { duration: 150, easing: 'ease-in', fill: 'forwards' });
}

/* ---------- The sheet ---------- */
const onSheet = () => !!window.matchMedia?.('(max-width: 900px)').matches;      // (a panel at the side above that: money.css)
// Where the sheet's top edge is drawn, if any of it shows
export const sheetTop = (d: HTMLElement) => { const t = onSheet() && !still() ? d.getBoundingClientRect().top : 0; return t && t < innerHeight - 1 ? t : null; };
// Its content was just replaced by something taller or shorter: it rises or sinks to its new height from where it was.
// This is the sheet's own transition, so a finger, a close or yet other content can take over at any time.
export function sheetFrom(d: HTMLElement, was: number | null) {
  if (was === null || d.classList.contains('dragging')) return;
  d.style.transition = d.style.transform = 'none';
  const by = was - d.getBoundingClientRect().top;
  if (Math.abs(by) >= 1) {
    d.style.setProperty('--under', Math.max(0, Math.ceil(-by)) + 'px');       // (a shorter one starts too high: the sheet goes on below it)
    d.style.transform = 'translateY(' + by + 'px)'; void d.offsetHeight;
  }
  d.style.transition = d.style.transform = '';
}

/* ---------- From here to there ---------- */
// One thing travels between a row and what it opens: a picture, or a name. `away` are the ones it stands in for, which are out of
// sight until it lands. from, to: left, top and scale.
type Pose = [number, number, number];
let flyer: { box: HTMLElement, land: (soft?: boolean) => void } | null = null;
export const flying = (text: string) => flyer?.box.textContent === text;
export const landed = () => flyer?.land();       // (what it was on its way to is going away)
export function launch(copy: HTMLElement, from: Pose, to: Pose, how: { duration: number, easing: string }, away: HTMLElement[]) {
  if (flyer) {
    const r = flyer.box.getBoundingClientRect();
    if (flyer.box.textContent === copy.textContent) from = [r.left, r.top, r.width / flyer.box.offsetWidth || 1];       // caught in mid-air: it turns round there
    flyer.land();
  }
  const box = document.createElement('div'), at = ([x, y, k]: Pose) => ({ transform: 'translate(' + x + 'px, ' + y + 'px) scale(' + k + ')' });
  box.className = 'flyer'; box.setAttribute('aria-hidden', 'true'); box.append(copy); document.body.append(box);
  away.forEach(n => { n.style.visibility = 'hidden'; });
  const me = { box, land: (soft?: boolean) => {
    if (flyer === me) flyer = null;
    away.forEach(n => { n.style.visibility = ''; });
    // (the one it lands on may look a little different, a ring around it: it takes over softly)
    if (soft) after(box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, easing: 'ease', fill: 'forwards' }), () => box.remove()); else box.remove();
  } };
  flyer = me;
  after(box.animate([at(from), at(to)], { ...how, fill: 'forwards' }), () => { if (flyer === me) me.land(true); });
}
// The picture of a row into the sheet it opens and back, in step with the sheet (same time, same curve)
export function fly(what: HTMLElement, from: DOMRect, to: DOMRect, d: HTMLElement, away: HTMLElement[]) {
  const w = what.offsetWidth, c = getComputedStyle(d), copy = what.cloneNode(true) as HTMLElement, pose = (r: DOMRect): Pose => [r.left, r.top, r.width / w];
  if (still() || !w || !from.width || !to.width) return landed();
  copy.style.visibility = ''; copy.style.width = w + 'px'; copy.style.height = what.offsetHeight + 'px';
  launch(copy, pose(from), pose(to), { duration: num(c.transitionDuration) * 1000 || 350, easing: /^cubic-bezier\([^)]*\)/.exec(c.transitionTimingFunction)?.[0] || GLIDE }, away);
}
// Where something in the sheet will be once the sheet has come to rest
export function restRect(n: Element, d: HTMLElement) {
  const r = n.getBoundingClientRect(), t = getComputedStyle(d).transform, m = t && t !== 'none' ? new DOMMatrixReadOnly(t) : null;
  return new DOMRect(r.left - (m ? m.m41 : 0), r.top - (m ? m.m42 : 0), r.width, r.height);
}
