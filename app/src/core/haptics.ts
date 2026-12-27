import { App } from './base';
import { LS } from './helpers';

/* Haptics: a light tap you feel when you save, delete, change tab or flip a switch. What a web page can reach:
   - Android: navigator.vibrate.
   - iPhone: no vibrate, but a <input type="checkbox" switch> ticks when it flips. iOS 18 to 26.4 did that for a script's
     label.click() too; since iOS 26.5 only a finger's own tap on the switch's label counts. So what can tick has a
     see-through label over it, a "lid". The tap lands on the lid, what is under it gets a copy of the click, and if that
     asked for a buzz() the lid goes on to flip its switch; if not, it is stopped. The lid has to be there before the
     finger is: one added as the touch begins makes iOS drop the tap (tried on a real iPhone, 27 Dec 2026).
     So on iPhone only taps can be felt: not a swipe, a hold, or an answer that comes later. One tap, one strength.
   - Mac trackpads: no browser lets a page do this yet. navigator.playHaptics (the Web Haptics proposal) is used once one does.
   A form marked data-haptic="saved" (the transaction form) taps when Firefly confirms the save, and on iPhone as you press Save.
   Settings → Appearance → Haptics turns them off on this device. */
export const hapticsOn = () => LS.get('haptics', true) !== false;
const isPhone = () => typeof navigator.vibrate !== 'function' && /iPhone|iPod/.test(navigator.userAgent);
// Whether a tap has to reach the page as the browser's own click to be felt (phone.ts answers some touches itself)
export const needsRealTap = () => isPhone() && hapticsOn();

let last = 0;
function makeLid() {
  const lid = document.createElement('label'), flip = document.createElement('input');
  flip.type = 'checkbox'; flip.tabIndex = -1;
  flip.setAttribute('switch', ''); flip.setAttribute('form', '');           // (in no form, so it is never sent or checked)
  lid.className = 'haptic-lid'; lid.setAttribute('aria-hidden', 'true'); lid.appendChild(flip);
  return lid;
}
// iOS up to 26.4, where a script's click is enough
let ticking = false, old: HTMLLabelElement | undefined;
function tick() { ticking = true; try { (old ||= makeLid()).click(); } finally { ticking = false; } }

/* ---------- iPhone: the tap itself flips the switch ---------- */
// What moves you around: the bottom bar, the +, tabs, segmented buttons and the month arrows
const TAPS = ':is(.tabbar, .tabs, .seg, .month) > :is(a, button), .tabbar .half > :is(a, button), .fab';
// What gets a lid. (Not a submit button outside the confirm box: were it ever pressed twice, so would the form be.)
const LIDS = TAPS + ', button.btn[type=button], #confirm button, .swacts button, .themes button', SWITCH = 'input.switch';
let anchors = 0;
function cover(n: HTMLElement) {
  if (n.matches(SWITCH)) {          // it can't hold anything, so its lid stands beside it and is placed over it (money.css)
    if (n.nextElementSibling?.matches('.haptic-lid') || n.closest('label') || !CSS.supports('anchor-name', '--a')) return;
    const lid = makeLid(), name = '--lid' + ++anchors;
    n.style.setProperty('anchor-name', name); lid.style.setProperty('position-anchor', name); lid.classList.add('over');
    n.after(lid);
  } else if (!n.querySelector(':scope > .haptic-lid')) { n.setAttribute('data-lid', ''); n.appendChild(makeLid()); }
}
// Turning haptics on is the one tap to feel while they are off
const wanted = () => hapticsOn() ? LIDS + ', ' + SWITCH : '[data-haptic-switch]';
function coverIn(root: Element) {
  const sel = wanted();
  if (root.matches(sel)) cover(root as HTMLElement);
  root.querySelectorAll<HTMLElement>(sel).forEach(cover);
}
let watch: MutationObserver | undefined;
export function hapticLids() {
  if (!isPhone()) return;
  if (!hapticsOn()) document.querySelectorAll('.haptic-lid').forEach(l => { if (!l.previousElementSibling?.matches('[data-haptic-switch]')) l.remove(); });
  coverIn(document.documentElement);
  // (what is drawn later, and a button whose words were replaced, lid and all)
  watch ||= new MutationObserver(list => {
    const seen = new Set<Element>();
    for (const m of list) {
      for (const n of m.addedNodes) if (n instanceof HTMLElement && !n.matches('.haptic-lid')) seen.add(n);
      if (m.target instanceof HTMLElement && m.target.matches('[data-lid]')) seen.add(m.target);
    }
    seen.forEach(n => { if (n.isConnected) coverIn(n); });
  });
  watch.observe(document.documentElement, { childList: true, subtree: true });
}
const under = (lid: Element) => lid.matches('.over') ? lid.previousElementSibling : lid.parentElement;
// First in line, so nothing else in the app ever sees a lid's click or its switch flipping
let asked = false, tapping = false;
// (DOMActivate: WebKit sends one more of these up to the button, which would press it a second time)
for (const type of ['click', 'input', 'change', 'DOMActivate']) window.addEventListener(type, e => {
  const t = e.target instanceof Element ? e.target : null, lid = t?.closest('.haptic-lid');
  if (!t || !lid) return;
  if (type === 'DOMActivate') { e.preventDefault(); e.stopImmediatePropagation(); return; }
  if (t !== lid) { e.stopImmediatePropagation(); return; }
  if (type !== 'click' || ticking) return;
  e.stopImmediatePropagation();
  const to = under(lid); asked = false;
  if (to && !to.matches(':disabled')) {
    tapping = true;
    try { to.dispatchEvent(new PointerEvent('click', e as PointerEvent)); } finally { tapping = false; }
  }
  if (!asked) { e.preventDefault(); return; }
  // The button may be drawn anew before the browser gets to the switch, so this lid steps out of it and a new one takes its place
  (lid as HTMLElement).style.inset = '0 auto auto 0'; document.body.appendChild(lid); setTimeout(() => lid.remove());
  if (to?.isConnected) cover(to as HTMLElement);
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

// Every form submit (saving a budget, bill, rule…), every checkbox or switch you flip, and what moves you around
document.addEventListener('submit', e => { if (tapping || !(e.target instanceof HTMLElement && e.target.dataset.haptic === 'saved')) buzz(BUZZ_SAVE); }, true);
document.addEventListener('change', e => {
  const t = e.target;
  if (t instanceof HTMLInputElement && (t.type === 'checkbox' || t.type === 'radio')) buzz(8);
}, true);
document.addEventListener('click', e => { if (e.target instanceof Element && e.target.closest(TAPS)) buzz(6); }, true);

hapticLids();

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  buzz,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module './base' { interface AppApi extends Methods {} }
