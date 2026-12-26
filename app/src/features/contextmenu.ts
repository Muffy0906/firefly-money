/* ================= Context menu =================
   Right-click (or touch and hold) opens the app's own menu in place of the browser's, with actions for whatever is
   under the pointer (features/menuitems.ts). Text fields keep the browser's menu (paste, spelling), and Shift + right-click always gives it. */
import { html, htmlList } from '../core/html';
import { el } from '../core/base';
import { buzz } from '../core/haptics';
import { still } from '../core/motion';
import { type Item, menuFor } from './menuitems';

const NATIVE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), dialog';
// Where holding a finger already means something: panning the map, moving a tile, scrubbing a chart
const NO_HOLD = NATIVE + ', .leaflet-container, #dash.editing, .grip, .rsz, .story, .grab, svg.lines, .nw-scrub, .ctx';

/* ---------- The menu itself ---------- */
let layer: HTMLElement | null = null, items: Item[] = [], openedAt = 0, back: HTMLElement | null = null;

export function closeMenu(refocus = false) {
  if (!layer) return;
  const gone = layer; layer = null;
  if (still() || !gone.offsetWidth) gone.remove(); else { gone.classList.add('out'); setTimeout(() => gone.remove(), 160); }      // (it fades: money.css)
  if (refocus && back?.isConnected) back.focus({ preventScroll: true });
}

function openMenu(t: Element, x: number, y: number) {
  closeMenu();
  const groups = menuFor(t);
  if (!groups.length) return;
  items = groups.flat();
  back = document.activeElement as HTMLElement | null;
  layer = document.createElement('div');
  layer.className = 'ctx';
  let n = 0;
  layer.innerHTML = String(html`<div class="ctxmenu" role="menu" aria-label="Actions">${
    htmlList(groups.map(g => html`<div class="ctx-group" role="group">${
      htmlList(g.map(i => html`<button type="button" role="menuitem" data-i="${n++}" class="${i.danger ? 'danger' : ''}">${i.label}</button>`))}</div>`))
    }</div>`);
  document.body.appendChild(layer);
  const menu = layer.firstElementChild as HTMLElement, w = menu.offsetWidth, h = menu.offsetHeight;
  // Beside the pointer, on whichever side has room
  menu.style.left = Math.max(8, x + w + 8 > innerWidth ? x - w : x) + 'px';
  // and clear of the phone's status bar and home bar (the layer's padding is the safe area)
  const safe = getComputedStyle(layer), top = parseFloat(safe.paddingTop) || 0, bottom = parseFloat(safe.paddingBottom) || 0;
  menu.style.top = Math.max(8 + top, Math.min(innerHeight - h - 8 - bottom, y)) + 'px';
  menu.style.transformOrigin = x - menu.offsetLeft + 'px ' + (y - menu.offsetTop) + 'px';      // it opens out of the pointer
  openedAt = Date.now();
  // A keyboard or mouse starts on the first action; a finger shouldn't find one already lit
  if (matchMedia('(pointer: coarse)').matches) { menu.tabIndex = -1; menu.focus({ preventScroll: true }); }
  else menu.querySelector('button')!.focus({ preventScroll: true });

  layer.addEventListener('click', e => {
    e.stopPropagation();
    const b = (e.target as Element).closest<HTMLElement>('button[data-i]');
    if (!b) return (e.target as Element).closest('.ctxmenu') ? undefined : closeMenu(true);
    const pickedItem = items[+b.dataset.i!];
    closeMenu(true);
    pickedItem.run();
  });
  layer.addEventListener('keydown', e => {
    const all = [...menu.querySelectorAll('button')], at = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = e.key === 'ArrowDown' ? at + 1 : e.key === 'ArrowUp' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? -1 : null;
    e.stopPropagation();      // the page's one-letter shortcuts stay quiet while the menu is up
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); return closeMenu(true); }
    if (to === null) return;
    e.preventDefault(); all[at < 0 && e.key === 'ArrowUp' ? all.length - 1 : (to + all.length) % all.length].focus();
  });
}

// The picker chooses on mouse down: not with the right button, which only wants the menu
window.addEventListener('mousedown', e => { if (e.button === 2 && (e.target as Element).closest?.('#pickpop')) e.stopPropagation(); }, true);
document.addEventListener('contextmenu', e => {
  let t = e.target instanceof Element ? e.target : null;
  if (!t || el('app').hidden) return;
  if (e.shiftKey && e.button === 2) return closeMenu();
  if (layer?.contains(t)) {
    e.preventDefault();
    if (t.closest('.ctxmenu') || Date.now() - openedAt < 800) return;    // Android sends one of these for the hold that opened it
    closeMenu(); t = document.elementFromPoint(e.clientX, e.clientY);
    if (!t) return;
  }
  if (t.closest(NATIVE)) return;
  e.preventDefault();
  if (Date.now() - openedAt < 800 && layer) return;
  openMenu(t, e.clientX, e.clientY);
});

/* ---------- Touch and hold (iOS sends no contextmenu event) ---------- */
let holdT: ReturnType<typeof setTimeout> | undefined, from = [0, 0], held = false, heldUntil = 0;
const cancelHold = () => { clearTimeout(holdT); holdT = undefined; };
document.addEventListener('touchstart', e => {
  cancelHold(); held = false; heldUntil = 0;
  const t = e.target instanceof Element ? e.target : null;
  if (!t || e.touches.length > 1 || el('app').hidden || t.closest(NO_HOLD)) return;
  const { clientX: x, clientY: y } = e.touches[0];
  from = [x, y];
  holdT = setTimeout(() => {
    holdT = undefined; held = true;
    if (Date.now() - openedAt < 800 && layer) return;      // Android got there first
    buzz(10); openMenu(t, x, y);
  }, 500);
}, { passive: true, capture: true });
document.addEventListener('touchmove', e => { if (holdT && Math.hypot(e.touches[0].clientX - from[0], e.touches[0].clientY - from[1]) > 10) cancelHold(); }, { passive: true, capture: true });
// Lifting the finger after a hold must not also tap what was held
const lift = (e: TouchEvent) => { cancelHold(); if (!held) return; held = false; heldUntil = Date.now() + 500; if (e.cancelable) e.preventDefault(); };
document.addEventListener('touchend', lift, { capture: true, passive: false });
document.addEventListener('touchcancel', () => { cancelHold(); held = false; }, { capture: true, passive: true });
window.addEventListener('click', e => { if (Date.now() < heldUntil) { heldUntil = 0; e.preventDefault(); e.stopImmediatePropagation(); } }, true);

addEventListener('scroll', () => { cancelHold(); closeMenu(); }, { passive: true });
addEventListener('wheel', e => { if (!(e.target as Element).closest?.('.ctxmenu')) closeMenu(); }, { passive: true });
addEventListener('resize', () => closeMenu());
addEventListener('hashchange', () => { cancelHold(); closeMenu(); });
