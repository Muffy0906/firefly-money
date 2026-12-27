import { App } from './base';
import { LS } from './helpers';

/* Haptics: a light tap you feel when you save, delete, change tab or flip a switch. What a web page can reach:
   - Android: navigator.vibrate.
   - iPhone: no vibrate, but a <input type="checkbox" switch> ticks when it flips. iOS 18 to 26.4 did that for a script's
     label.click() too; since iOS 26.5 only a finger's own tap on the switch's label counts. So a press on a button puts a
     see-through label over it (cover) for as long as the press lasts. The tap lands on the label, what was pressed gets
     a copy of the click, and if that asked for a buzz() the label goes on to flip its switch; if not, it is stopped.
     So on iPhone only taps can be felt: not a swipe, a hold, or an answer that comes later. One tap, one strength.
   - Mac trackpads: no browser lets a page do this yet. navigator.playHaptics (the Web Haptics proposal) is used once one does.
   A form marked data-haptic="saved" (the transaction form) taps when Firefly confirms the save, and on iPhone as you press Save.
   Settings → Appearance → Haptics turns them off on this device. */
export const hapticsOn = () => LS.get('haptics', true) !== false;
const isPhone = () => typeof navigator.vibrate !== 'function' && /iPhone|iPod/.test(navigator.userAgent);
// Whether a tap has to reach the page as the browser's own click to be felt (phone.ts answers some touches itself)
export const needsRealTap = () => isPhone() && hapticsOn();

let last = 0, flip: HTMLInputElement | undefined, lid: HTMLLabelElement | undefined;
function makeLid() {
  flip = document.createElement('input'); flip.type = 'checkbox'; flip.tabIndex = -1;
  flip.setAttribute('switch', ''); flip.setAttribute('form', '');           // (in no form, so it is never sent or checked)
  // Never under the finger itself: Safari takes a touch on a switch for its own, and the page couldn't be scrolled from there
  flip.style.cssText = 'position:absolute;width:1px;height:1px;margin:0;visibility:hidden';
  lid = document.createElement('label'); lid.className = 'haptic-lid'; lid.setAttribute('aria-hidden', 'true'); lid.appendChild(flip);
  // WebKit sends one more of these up to the button, which would submit its form a second time
  lid.addEventListener('DOMActivate', e => { e.preventDefault(); e.stopPropagation(); });
  return lid;
}
// iOS up to 26.4, where a script's click is enough
let ticking = false;
function tick() { ticking = true; try { (lid || makeLid()).click(); } finally { ticking = false; } }

/* ---------- iPhone: the tap itself flips the switch ---------- */
let pressed: Element | null = null, placed: HTMLElement | null = null, asked = false, tapping = false, off: ReturnType<typeof setTimeout> | undefined;
function uncover() {
  clearTimeout(off); lid?.remove(); pressed = null;
  if (placed) { placed.style.position = ''; placed = null; }
}
const BOX = 'input[type=checkbox], input[type=radio]';
function cover(t: Element) {
  const box = t.closest<HTMLInputElement>(BOX), host = t.closest<HTMLElement>('button, label, ' + TAPS) || box;
  if (!host || host.matches(':disabled') || (host.matches('label') && !(host as HTMLLabelElement).control?.matches(BOX))) return;
  if (!hapticsOn() && !box?.matches('[data-haptic-switch]')) return;        // (turning them on is the one tap to feel while they are off)
  const home = host === box ? box.parentElement : host; if (!home) return;
  const l = lid || makeLid();
  if (getComputedStyle(home).position === 'static' && !home.style.position) { home.style.position = 'relative'; placed = home; }
  l.style.cssText = 'all:unset;position:absolute;z-index:9;border-radius:inherit;touch-action:manipulation;-webkit-tap-highlight-color:transparent;'
    + (host === box ? `left:${box.offsetLeft}px;top:${box.offsetTop}px;width:${box.offsetWidth}px;height:${box.offsetHeight}px` : 'inset:-4px');       // (as far as the small buttons' own reach goes)
  home.appendChild(l); pressed = t;
}
document.addEventListener('touchstart', e => {
  if (!isPhone()) return;
  uncover();
  if (e.touches.length === 1 && e.target instanceof Element) cover(e.target);
}, { capture: true, passive: true });
// (the click comes after touchend; a press that became a scroll sends none)
document.addEventListener('touchend', () => { clearTimeout(off); if (pressed) off = setTimeout(uncover, 700); }, { capture: true, passive: true });
document.addEventListener('touchcancel', uncover, { capture: true, passive: true });
// First in line, so nothing else in the app ever sees the label's click or the switch flipping
for (const type of ['click', 'input', 'change']) window.addEventListener(type, e => {
  if (flip && e.target === flip) { e.stopImmediatePropagation(); return; }
  if (type !== 'click' || !lid || e.target !== lid || ticking) return;
  e.stopImmediatePropagation();
  const to = pressed; asked = false; tapping = true;
  try { if (to) to.dispatchEvent(new PointerEvent('click', e as PointerEvent)); } finally { tapping = false; }
  if (!asked) e.preventDefault();
  // Off to a place of its own: a month from memory redraws its button before the browser gets to the switch
  else { lid.style.inset = '0 auto auto 0'; document.body.appendChild(lid); }
  clearTimeout(off); off = setTimeout(uncover);
}, true);

// ms, or a pattern like navigator.vibrate's: [on, off, on, …]. iPhone has one strength, and a tap there is felt once.
export function buzz(p: number | number[] = 8) {
  if (!hapticsOn()) return;
  const now = Date.now();
  if (now - last < 60) return;             // one action that triggers two buzzes (a switch that also calls buzz) taps once
  last = now;
  try {
    if (typeof navigator.vibrate === 'function') navigator.vibrate(p);
    else if (tapping) asked = true;
    else if (isPhone()) tick();
    else navigator.playHaptics?.(Array.isArray(p) ? 'success' : 'tick');
  } catch (e) { /* not supported */ }
}
export const BUZZ_SAVE = 10, BUZZ_DELETE = [12, 80, 12];

// Every form submit (saving a budget, bill, rule…), every checkbox or switch you flip, and what moves you around:
// the bottom bar, the +, tabs, segmented buttons and the month arrows
const TAPS = ':is(.tabbar, .tabs, .seg, .month) > :is(a, button), .tabbar .half > :is(a, button), .fab';
document.addEventListener('submit', e => { if (tapping || !(e.target instanceof HTMLElement && e.target.dataset.haptic === 'saved')) buzz(BUZZ_SAVE); }, true);
document.addEventListener('change', e => {
  const t = e.target;
  if (t instanceof HTMLInputElement && (t.type === 'checkbox' || t.type === 'radio')) buzz(8);
}, true);
document.addEventListener('click', e => { if (e.target instanceof Element && e.target.closest(TAPS)) buzz(6); }, true);

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  buzz,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module './base' { interface AppApi extends Methods {} }
