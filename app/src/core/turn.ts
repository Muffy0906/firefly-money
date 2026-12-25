import { ENTER, GLIDE, arrive, flying, launch, still } from './motion';

/* Turning the page: the page you leave stays in its place a moment longer, as a picture over the new one, and fades out while
   the new one's cards rise in, so the screen is never empty in between. Into a deeper page (an account) and back out of it
   both slip sideways too, the way you go. Nothing waits for any of it: the new page counts at once. It comes first in #view,
   so every lookup finds it, and it takes every press. The router keeps the pages (core/router.ts, turnPage). */
export type Way = '' | 'push' | 'pop';
const SLIP = { '': [0, 0], push: [-24, 32], pop: [32, -20] };       // how far the old one goes, and from where the new one comes
const WAIT = 30;       // (ms) the old one is nearly gone when the new one starts to show, so only one is ever readable (--turn in money.css)

// The page on screen and its title row (an account's is in the page itself), not the ones on their way out
export const page = () => document.querySelector<HTMLElement>('#view > .pg');
export const titleRow = () => document.querySelector<HTMLElement>('#view > .head:not(.leaving)');
// On the page and clear of its edges: not scrolled away, nor under the phone's bottom bar
export function inSight(n: Element) {
  const r = n.getBoundingClientRect(), p = n.closest('.pg')?.getBoundingClientRect(), bar = document.getElementById('tabbar')?.getBoundingClientRect();
  return !!p && r.width > 0 && r.top >= p.top && r.bottom <= (bar?.height ? Math.min(bar.top, p.bottom) : p.bottom);
}
// A placeholder: the shape of the page that is coming (router.ts, skeleton)
export const isShape = (n: Element | null) => !!n?.classList.contains('shape');
const leaving = new Map<Node, () => void>();
const deaf = (e: Event) => { e.preventDefault(); e.stopPropagation(); };
export const isLeaving = (n: Node) => leaving.has(n);
// Ends every turn at once: before the page on screen is read and changed in place, or a page still on its way out comes back
export const endTurns = () => leaving.forEach(end => end());

// Takes in where a page (or its title row) stands, before anything is moved, and returns what sends it off. `put` gets it once it is out of sight.
export type Leaver = { n: HTMLElement, x: number, send: (put: (n: HTMLElement) => void) => void };
export function leaver(n: HTMLElement | null, way: Way): Leaver | null {
  if (!n || still() || !n.offsetHeight || n.querySelector('#story')) return null;       // (the year's story covers the screen: that just goes)
  const px = (v: number) => v + 'px', c = getComputedStyle(n), room = parseFloat(getComputedStyle(n, '::before').height) || 0, at = n.getBoundingClientRect();
  const x = c.transform && c.transform !== 'none' ? new DOMMatrixReadOnly(c.transform).m41 : 0;       // (still slipping in itself)
  // (fixed, not absolute: slipping past the screen's edge, an absolute one makes a phone lay the whole app out wider for a moment)
  const stand = { position: 'fixed', flex: 'none', boxSizing: 'border-box', left: px(at.left - x), top: px(at.top), width: px(n.offsetWidth), height: px(n.offsetHeight), paddingTop: px((parseFloat(c.paddingTop) || 0) + room) };
  // a title row that has shrunk with the scroll (html.head-roll) stays that way
  const parts = n.matches('.head') ? [...n.querySelectorAll<HTMLElement>('h1, .sub-slot, .actions > *')].map(k => { const { scale, translate, opacity, visibility } = getComputedStyle(k); return { k, was: k.style.cssText, look: { animation: 'none', scale, translate, opacity, visibility } }; }) : [];
  const send = (put: (n: HTMLElement) => void) => {
    const was = n.style.cssText;
    Object.assign(n.style, stand); n.style.setProperty('margin', '0', 'important'); n.style.setProperty('scroll-timeline', 'none');
    // (its own from here on: the next title row can be taller, and nothing in this page is styled again for that)
    for (const k of ['--hd', '--hn']) n.style.setProperty(k, n.parentElement!.style.getPropertyValue(k));
    parts.forEach(({ k, look }) => Object.assign(k.style, look));
    // (a press on it does nothing. pointer-events would do the same, but the browser then styles everything in the page again)
    n.classList.add('leaving'); n.setAttribute('aria-hidden', 'true'); n.addEventListener('click', deaf, true); if (isShape(n)) n.style.pointerEvents = 'none';
    // (a placeholder stays under what it stood for until that is there, so the cards never blink)
    const a = n.animate([{ opacity: 1, ...(way && { transform: 'none' }) }, { opacity: 0, ...(way && { transform: 'translateX(' + SLIP[way][0] + 'px)' }) }],
      isShape(n) ? { duration: 240, easing: 'linear', fill: 'forwards' } : { duration: 110, easing: ENTER, fill: 'forwards' });
    const end = () => {
      if (!leaving.delete(n)) return;
      a.cancel(); n.classList.remove('leaving', ...PLAYING); n.style.cssText = was; n.removeAttribute('aria-hidden'); n.removeEventListener('click', deaf, true);
      parts.forEach(p => { p.k.style.cssText = p.was; }); put(n);
    };
    leaving.set(n, end);
    a.finished?.then(end, () => {});
  };
  return { n, x, send };
}

// The new page's own entrance: cards rise one after another, lines draw, bars grow, rings sweep round (money.css, under .anim). While
// the whole page slips in, or takes the place of its placeholder, only the charts do (.calm): cards rising on top of that read as a stutter.
export const PLAYING = ['enter', 'anim', 'calm'];
const playing = new WeakMap<Element, number>();
export function playIn(p: HTMLElement | null, way: Way | null, fill = false) {
  if (!p || still()) return;
  // (--i: how long after the first one, 30 ms each at the start and less and less further down, so a big card low on the screen doesn't keep it empty)
  p.querySelectorAll<HTMLElement>('.hero, .kpi, .panel, .insight').forEach((n, i) => n.style.setProperty('--i', (3.7 * (1 - .73 ** i)).toFixed(2)));
  p.classList.toggle('enter', way === ''); p.classList.toggle('calm', !!way || fill || isShape(p)); p.classList.toggle('anim', !isShape(p));
  // (all of them go together: without .anim the page's own fade-in would play a second time)
  clearTimeout(playing.get(p)); playing.set(p, window.setTimeout(() => p.classList.remove(...PLAYING), 2600));
}

// A name on its way between a list and the title of the page it opens: what it says, where, and how big
export type Name = { node: HTMLElement, text: string, box: DOMRect, size: number, one: boolean };
export function nameAt(n: Element | null | undefined): Name | null {
  if (!(n instanceof HTMLElement) || still()) return null;
  const r = document.createRange(); r.selectNodeContents(n);
  const box = r.getBoundingClientRect?.(); if (!box?.width || box.bottom < 0 || box.top > innerHeight) return null;
  return { node: n, text: n.textContent!.trim(), box, size: parseFloat(getComputedStyle(n).fontSize), one: box.height < parseFloat(getComputedStyle(n).fontSize) * 1.9 };
}
// The name you press grows into the title, and shrinks back into its row on the way back
const FONT = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontStretch', 'fontVariantNumeric', 'fontFeatureSettings', 'fontVariationSettings', 'letterSpacing', 'color'] as const;
function carryName(from: Name, way: Way, gone: boolean) {
  const to = nameAt(way === 'push' ? headOf()?.querySelector('h1') : [...page()!.querySelectorAll('.nm, .name, a.desc')].find(n => n.textContent!.trim() === from.text && inSight(n)));
  if (!to || to.text !== from.text || !to.one || !from.one) return false;
  const big = way === 'push' ? to : from, c = getComputedStyle(big.node), copy = document.createElement('div');
  copy.textContent = from.text;
  for (const k of FONT) copy.style[k] = c[k];
  copy.style.lineHeight = '1'; copy.style.whiteSpace = 'nowrap';
  const pose = (n: Name): [number, number, number] => [n.box.left, n.box.top + (n.box.height - n.size) / 2, n.size / big.size];
  launch(copy, pose(from), pose(to), { duration: way === 'push' ? 360 : 300, easing: GLIDE }, [to.node, ...(gone ? [from.node] : [])]);
  return true;
}
const headOf = () => titleRow() || page()?.querySelector<HTMLElement>('.head');

// The rest of the turn, once the new page is on screen and the title row has its new words. y: how far the old page was scrolled.
// name: the one that was pressed, or the old title. lone: the title row wasn't there before. bare: it had no buttons. strip: nor was the hub's tab strip.
// fill: it takes the place of its placeholder, which was that far (px) from where it was slipping to.
export function turned(v: HTMLElement, way: Way, y: number, name: Name | null, lone: boolean, bare: boolean, strip: HTMLElement | null, fill: number | null) {
  const p = page(), head = titleRow(); if (!p || still()) return;
  const h1 = head?.querySelector<HTMLElement>('h1'), sub = head?.querySelector<HTMLElement>('.sub-slot'), acts = head?.querySelector<HTMLElement>('.actions');
  if (!way) {
    if (fill) p.animate([{ transform: 'translateX(' + fill + 'px)' }, { transform: 'none' }], { duration: 220, easing: ENTER });
    if (fill !== null) { const title = nameAt(headOf()?.querySelector('h1')); if (title && flying(title.text)) carryName(title, 'push', false); [sub, acts].forEach(n => { if (n) arrive(n, 0); }); return; }
    if (strip) arrive(strip, WAIT);
    if (lone) [h1, sub, acts].forEach(n => { if (n) arrive(n, WAIT); }); else { if (bare && acts) arrive(acts, WAIT); roll(v, y, p.scrollTop, h1, sub, acts); }
    return;
  }
  const on = name && carryName(name, way, lone || !head);
  [p, sub, acts, on && way === 'push' ? null : h1].forEach(n => n?.animate([{ opacity: 0, transform: 'translateX(' + SLIP[way][1] + 'px)' }, { opacity: 1, transform: 'none' }], { duration: 340, delay: WAIT, easing: ENTER, fill: 'backwards' }));
}
// On a phone the title row shrinks as the page scrolls (html.head-roll): from a page scrolled down to one that isn't, and back, it goes
// there instead of jumping
type Part = HTMLElement | null | undefined;
function roll(v: HTMLElement, y0: number, y1: number, h1: Part, sub: Part, acts: Part) {
  if (y0 === y1 || !document.documentElement.classList.contains('head-roll')) return;
  const hd = parseFloat(v.style.getPropertyValue('--hd')) || 1, at = (y: number, far: number) => Math.min(1, Math.max(0, y) / far);
  const go = (n: Element | null | undefined, far: number, look: (k: number) => Keyframe) => { const a = at(y0, far), b = at(y1, far); if (n && Math.abs(a - b) > .02) n.animate([look(a), look(b)], { duration: 260, easing: ENTER }); };
  go(h1, 78, k => ({ scale: String(1 - .28 * k) }));
  go(sub, 24, k => ({ opacity: 1 - k, translate: '0 ' + -12 * k + 'px', visibility: 'visible' }));
  [...(acts?.children || [])].forEach(n => go(n, hd, k => ({ translate: '0 ' + -hd * k + 'px', visibility: 'visible' })));
}
