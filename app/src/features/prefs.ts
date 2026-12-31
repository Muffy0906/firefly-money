import { html } from '../core/html';
import { App, S, locale } from '../core/base';
import { icon, toast, vt } from '../core/dom';
import { buzz } from '../core/haptics';
import { LS } from '../core/helpers';
import { focusOn } from '../core/router';
import { menuIsBar } from '../core/themevars';

/* ---------- Privacy mode & density ---------- */
function applyPrefs() {
  const r = document.documentElement;
  r.classList.toggle('privacy', !!LS.get('privacy', false));
  r.classList.toggle('compact', !!LS.get('compact', false));
  markAmounts();
  drawToggles();
}
/* Amounts also sit inside sentences ("$641 on Health") and on buttons, which no list of classes can keep up with. While
   amounts are hidden, any element whose own words hold money is marked .hasamt, as soon as it is drawn or changed, and
   money.css blurs it with the rest. */
let watching: MutationObserver | null = null, moneyKey = '', moneyRe = /\p{Sc}/u;
// Money as this app writes it: a number next to a currency sign, or next to the code or letters ("CHF", "kr") of a currency in use
function isMoney(text: string) {
  const codes = [...new Set([S.currency, ...(S.lists?.foreign || []).map(c => c.code)])], key = locale() + codes.join();
  if (key !== moneyKey) {
    moneyKey = key;
    const signs = codes.flatMap(c => { try { return [c, ...(['symbol', 'narrowSymbol'] as const).map(d => new Intl.NumberFormat(locale(), { style: 'currency', currency: c, currencyDisplay: d }).formatToParts(1).find(p => p.type === 'currency')?.value || c)]; } catch (e) { return [c]; } });
    const sign = '(?:\\p{Sc}|' + [...new Set(signs)].map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')';
    moneyRe = new RegExp(sign + '\\s?[-−+]?\\d|\\d\\s?' + sign, 'u');
  }
  return moneyRe.test(text);
}
function markOne(e: Element) {
  const on = !/^(SCRIPT|STYLE|OPTION|TEXTAREA)$/.test(e.tagName) && [...e.childNodes].some(n => n.nodeType === 3 && isMoney(n.nodeValue || ''));
  if (e.classList.contains('hasamt') !== on) e.classList.toggle('hasamt', on);
}
const markAll = (n: Node) => { if (n.nodeType !== 1) return void (n.parentElement && markOne(n.parentElement)); markOne(n as Element); (n as Element).querySelectorAll('*').forEach(markOne); };
function markAmounts() {
  if (!document.documentElement.classList.contains('privacy')) { watching?.disconnect(); watching = null; return; }
  if (watching) return;
  markAll(document.body);
  // (class changes count too: a component that redraws an element writes its classes afresh)
  watching = new MutationObserver(list => list.forEach(m => { if (m.type === 'attributes') markOne(m.target as Element); else if (m.type === 'childList') m.addedNodes.forEach(markAll); else markAll(m.target); }));
  watching.observe(document.body, { childList: true, characterData: true, attributes: true, attributeFilter: ['class'], subtree: true });
}
export function drawToggles() {
  const p = !!LS.get('privacy', false), c = !!LS.get('compact', false);
  document.querySelectorAll<HTMLElement>('[data-tg=privacy]').forEach(b => { b.classList.toggle('on', p); b.innerHTML = String(html`${icon(p ? 'eyeoff' : 'eye')}<span>${p ? 'Show amounts' : 'Hide amounts'}</span>`); b.title = 'Hide or show amounts (P)'; b.dataset.ic = p ? 'eyeoff' : 'eye'; });
  document.querySelectorAll<HTMLElement>('[data-tg=compact]').forEach(b => { b.classList.toggle('on', c); b.innerHTML = String(html`${icon('density')}<span>${c ? 'Comfortable view' : 'Compact view'}</span>`); });
  // the switches on the Settings page
  document.querySelectorAll<HTMLInputElement>('input[data-pref]').forEach(i => { i.checked = i.dataset.pref === 'privacy' ? p : c; });
}
export function togglePrivacy() {
  const on = !LS.get('privacy', false); LS.set('privacy', on);
  vt('prefs', applyPrefs); buzz(8);
  toast(on ? 'Amounts hidden · press P or hover to peek' : 'Amounts visible');
}
/* ---------- Hide amounts while the app is in the background (opt-in) ----------
   iOS takes the app-switcher snapshot as the page goes to the background, so the blur goes on synchronously, with no
   transition (.priv-snap), from visibilitychange / pagehide, and comes off when the page is back. A page already in privacy mode stays so. */
export const privacyBgOn = () => !!LS.get('privacyBg', false);
let snapped = false;
export function snapPrivacy(away: boolean) {
  const r = document.documentElement;
  if (away) { if (!privacyBgOn() || snapped) return; snapped = true; r.classList.add('priv-snap', 'privacy'); markAmounts(); }
  else { if (!snapped) return; snapped = false; r.classList.remove('priv-snap'); r.classList.toggle('privacy', !!LS.get('privacy', false)); markAmounts(); }
}
addEventListener('visibilitychange', () => snapPrivacy(document.visibilityState === 'hidden'));
addEventListener('pagehide', () => snapPrivacy(true));
addEventListener('pageshow', () => snapPrivacy(document.visibilityState === 'hidden'));
// Control Center and the switcher gesture blur the window before the page is hidden; touch devices only, so clicking into dev tools doesn't blur a desktop
addEventListener('blur', () => { if (matchMedia('(hover: none)').matches) snapPrivacy(true); });
addEventListener('focus', () => snapPrivacy(false));
function togglePrivacyBg(on: boolean) { LS.set('privacyBg', !!on); buzz(8); toast(on ? 'Amounts hide when you leave the app' : 'Amounts stay as they are when you leave'); }
// Fold the sidebar down to its icons for more room, or open it again. Kept per device unless ticked under What syncs: a laptop and a big screen differ.
// Focus mode starts with it folded and keeps its own choice, so the usual layout's sidebar is as you left it when you go back.
const sideKey = () => focusOn() ? 'focusSide' : 'sideMini';
const sideMini = () => !!LS.get(sideKey(), focusOn());
const sideLabels = (on: boolean) => document.querySelectorAll<HTMLElement>('.side-tg').forEach(b => { b.title = (on ? 'Expand' : 'Collapse') + ' the sidebar ([)'; b.setAttribute('aria-label', (on ? 'Expand' : 'Collapse') + ' the sidebar'); });
sideLabels(sideMini());
// The page is laid out once at its new width, then slid there with a transform, which the compositor draws at the
// screen's frame rate without laying out or repainting the page. (Animating the grid column relaid out every card and
// chart on each frame.) Only the rail's own width is animated, with the same duration and easing, so the page's left
// edge stays on the rail's edge. .side-glide clips sideways overflow for the length of the slide.
const GLIDE: KeyframeAnimationOptions = { duration: 350, easing: 'cubic-bezier(.32, .72, 0, 1)' };     // --dur-slow, --ease-glide
let slides: Animation[] = [];
export function toggleSide() { const on = !sideMini(); LS.set(sideKey(), on); foldSide(on); buzz(8); }
export function foldSide(on = sideMini()) {
  const root = document.documentElement, side = document.querySelector<HTMLElement>('.side'), page = document.getElementById('view');
  const glide = !!side && !!page && !!side.animate && innerWidth > 900 && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  // where things are now, part way through a slide if one is running
  const from = glide ? { w: side.offsetWidth, page: page.getBoundingClientRect() } : null;
  slides.forEach(a => a.cancel()); slides = [];
  root.classList.toggle('side-glide', glide); root.classList.toggle('side-mini', on && !menuIsBar()); sideLabels(on);
  const done = () => { root.classList.remove('side-glide'); dispatchEvent(new Event('resize')); };
  if (!from) { setTimeout(done); return; }
  const w = side!.offsetWidth, to = page!.getBoundingClientRect();
  if (w === from.w) { setTimeout(done); return; }     // the menu is a bar at the top or bottom
  slides.push(side!.animate([{ width: from.w + 'px' }, { width: w + 'px' }], GLIDE));
  const dx = from.page.left - to.left;
  // with the menu on the right the page's left edge stays put, so its right edge follows the rail instead
  if (dx) slides.push(page!.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], GLIDE));
  else if (to.width > from.page.width) slides.push(page!.animate([{ clipPath: `inset(0 ${to.width - from.page.width}px 0 0)` }, { clipPath: 'inset(0 0 0 0)' }], GLIDE));
  slides[0].finished.then(done, () => {});     // rejects when a newer slide takes over
}
function toggleDensity() { LS.set('compact', !LS.get('compact', false)); vt('prefs', applyPrefs); buzz(8); }
applyPrefs();

/* ---------- While scrolling: lets CSS pause expensive effects (the glass theme's moving light) ---------- */
(function scrollFlag() {
  const root = document.documentElement; let t = 0;
  // only Glass with Moving light on uses it: a class change on <html> restyles the whole page, which stutters at the start of a scroll
  addEventListener('scroll',
    () => {
      if ((root.dataset.theme !== 'glass' || root.style.getPropertyValue('--glass-motion') !== 'running') && !t) return;
      if (!t) root.classList.add('scrolling'); clearTimeout(t); t = window.setTimeout(() => { root.classList.remove('scrolling'); t = 0; }, 160);
    },
    { passive: true, capture: true });
})();

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  drawPrefs: applyPrefs,
  foldSide: () => foldSide(),
  togglePrivacy,
  togglePrivacyBg,
  toggleSide,
  toggleDensity,
  drawToggles,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
