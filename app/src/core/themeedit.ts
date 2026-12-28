import { buzz } from './haptics';
import { PAGES } from './api';
import { App, S, el } from './base';
import { toast, vt } from './dom';
import { LS } from './helpers';
import { html, htmlList } from './html';
import { still } from './motion';
import { loadLazy } from './router';
import { GROUPS, themeLabel, themeSwatch } from './themepick';
import { applyCustom, autoThemeNow, currentTheme, KEY, PHOTO_KEY, shownAs, shownTheme, wearTheme } from './themevars';

/* ================= Changing the theme =================
   While you pick one, the whole app shrinks into a thin frame (html.theme-edit in money.css) and the switcher sits on the
   frame's bottom edge, outside <body>, so nothing a theme does to the app moves it. The app stays usable in there: browse
   any page, then Save or Cancel. On a computer every group is open in one row that scrolls sideways; on a phone the row
   shows the groups, and picking one shows its colors with a way back. "Custom" swaps the row for your own colors. */
const root = document.documentElement;
// `kept` is your own colors as they were, for Cancel
type Edit = { base: string, pick: string, kept: Record<string, unknown> };
let edit: Edit | null = null, dock: HTMLElement | null = null, inside = '', moves: Animation[] = [], turn = 0;
const CUSTOM = 'custom', OWN = [KEY, PHOTO_KEY];
const phone = window.matchMedia?.('(max-width: 900px)'), small = () => !!phone?.matches;

function wear(k: string) {
  wearTheme(k); applyCustom(k);
  // a Settings page kept for going back would still name the old theme
  [...PAGES.keys()].forEach(p => { if (p.startsWith('settings/')) PAGES.delete(p); });
  if (App.drawThemeCustom) App.drawThemeCustom();
}
// Choosing a theme yourself ends "Change theme by time of day", which would otherwise switch it back within a minute
function keep(k: string) {
  const a = LS.get('autoTheme', null); if (a && a.on) { LS.set('autoTheme', { ...a, on: false }); if (App.drawAutoTheme) App.drawAutoTheme(); }
  try { localStorage.setItem('moneyTheme', k); } catch (e) { /* storage blocked */ }
}
export function setTheme(k: string, save = true) {
  if (k === currentTheme() && shownAs(k) === shownTheme()) return;
  if (save) keep(k);
  const t = vt('theme', () => wear(k)); if (!t) return;
  // Picked from the search: the new theme grows as a circle from where you tapped
  const x = S.lastPtr ? S.lastPtr.x : innerWidth / 2, y = S.lastPtr ? S.lastPtr.y : innerHeight / 2, r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  t.ready.then(() => root.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] }, { duration: 520, easing: 'cubic-bezier(.4,0,.2,1)', pseudoElement: '::view-transition-new(root)' })).catch(() => {});
}

/* ---------- The genie: the app in its new theme pours out of the color you picked and fills the frame ----------
   The browser holds a picture of the app before and after (a view transition). The new one starts as a sliver at the
   swatch: its top edge races up and widens while its foot is still in the bar, so its sides curve in like a funnel, and
   then the foot follows. Each step is a stretch of the picture plus an outline cut from it, worked out here. */
const EASE = (t: number) => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const span = (t: number, a: number, b: number) => EASE(Math.max(0, Math.min(1, (t - a) / (b - a))));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export function genieFrames(w: number, h: number, x: number, y: number, steps = 30, rows = 14): Keyframe[] {
  const r = 6;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps, up = span(t, 0, .72), foot = span(t, .34, 1);
    const top = mix(y - 2 * r, 0, up), bottom = mix(y, h, foot), left = mix(x - r, 0, up), right = mix(x + r, w, up);
    const footL = mix(x - r, 0, foot), footR = mix(x + r, w, foot), wide = right - left;
    const edge = (a: number, b: number) => Array.from({ length: rows + 1 }, (_n, j) => { const v = j / rows; return [(mix(a, b, v * v * (3 - 2 * v)) - left) / wide * 100, v * 100]; });
    const line = [...edge(left, footL), ...edge(right, footR).reverse()].map(([a, b]) => `${a.toFixed(2)}% ${b.toFixed(2)}%`).join(', ');
    return { transform: `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px) scale(${(wide / w).toFixed(4)}, ${((bottom - top) / h).toFixed(4)})`, clipPath: `polygon(${line})`, opacity: Math.min(1, t * 12) };
  });
}
function genie(k: string) {
  const t = vt('theme', () => wear(k)); if (!t) return;
  t.ready.then(() => {
    const b = document.body.getBoundingClientRect(), s = b.width / document.body.offsetWidth || 1, bar = dock!.getBoundingClientRect();
    const d = dock!.querySelector<HTMLElement>(`[data-k="${k}"]`)?.getBoundingClientRect(), x = d && d.left > bar.left && d.right < bar.right ? d.left + d.width / 2 : bar.left + bar.width / 2;
    const y = d ? d.top + d.height / 2 : bar.top + bar.height / 2;
    root.animate(genieFrames(b.width / s, b.height / s, (x - b.left) / s, (y - b.top) / s), { duration: 640, pseudoElement: '::view-transition-new(te-app)' });
  }).catch(() => {});
}

/* ---------- The frame ---------- */
const PROPS = ['--te-x', '--te-s', '--te-h'];
function fit() {
  if (!dock) return;
  const x = small() ? 8 : 12, w = root.clientWidth || innerWidth, s = (w - 2 * x) / w;
  root.style.setProperty('--te-x', x + 'px'); root.style.setProperty('--te-s', s.toFixed(5)); root.style.setProperty('--te-h', Math.round((dock.offsetTop - x) / s) + 'px');
}
const pose = () => { const c = getComputedStyle(document.body); return { transform: c.transform === 'none' ? 'matrix(1, 0, 0, 1, 0, 0)' : c.transform, height: c.height, borderRadius: c.borderRadius }; };
// Moves the app into the frame or back out, from wherever it is; `then` runs once it's there
function move(open: boolean, then?: () => void) {
  const now = ++turn, on = root.classList.contains('theme-edit'), full = { transform: 'matrix(1, 0, 0, 1, 0, 0)', height: '', borderRadius: '0px' };
  const from = on ? pose() : { ...full, height: el('app').offsetHeight + 'px' }, bar = dock!, low = on ? getComputedStyle(bar).transform : 'translateY(100%)';
  moves.forEach(m => m.cancel()); moves = [];
  if (open) { root.classList.add('theme-edit'); fit(); }
  if (still()) { then?.(); return; }
  if (!open) { root.classList.remove('theme-edit'); full.height = el('app').offsetHeight + 'px'; root.classList.add('theme-edit'); }
  const how = { duration: open ? 460 : 380, easing: 'cubic-bezier(.3,.9,.25,1)', fill: open ? 'none' : 'forwards' } as KeyframeAnimationOptions;
  moves = [document.body.animate([from, open ? pose() : full], how), bar.animate([{ transform: low === 'none' ? 'translateY(0)' : low }, { transform: open ? 'translateY(0)' : 'translateY(100%)' }], how)];
  moves[0].finished.then(() => { if (now !== turn) return; then?.(); moves.forEach(m => m.cancel()); moves = []; }).catch(() => {});
}
function shut() {
  if (dock) dock.inert = true;
  move(false, () => { root.classList.remove('theme-edit'); PROPS.forEach(p => root.style.removeProperty(p)); dock?.remove(); dock = null; dispatchEvent(new Event('themeedit')); });
}

/* ---------- The switcher ---------- */
const icon = (d: string) => html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const DROP = 'M12 3.5s6.5 6.6 6.5 11a6.5 6.5 0 0 1-13 0c0-4.4 6.5-11 6.5-11zM9 15a3 3 0 0 0 3 3';
const groupOf = (k: string) => GROUPS.find(g => g[1].includes(k))![0];
const dots = (name: string, keys: string[], on: string) => htmlList(keys.map((k, i) => html`<button type="button" role="radio" class="te-dot" data-k="${k}" aria-checked="${k === on ? 'true' : 'false'}" tabindex="${
  k === on || (i === 0 && !keys.includes(on)) ? '0' : '-1'}" aria-label="${themeLabel(k)}" title="${themeLabel(k)}" data-onclick="App.tryTheme('${k}')"><i style="background:${themeSwatch(k)};background-origin:border-box"></i></button>`));
const group = (name: string, keys: string[], on: string, label: boolean) => html`<div class="te-group" role="radiogroup" aria-label="${name}">${label ? html`<span aria-hidden="true">${name}</span>` : ''}${dots(name, keys, on)}</div>`;
function row(on: string) {
  const back = html`<button type="button" class="te-round te-back" aria-label="Back" data-onclick="App.themeGroup('')">${icon('M15 5l-7 7 7 7')}</button>`;
  if (inside === CUSTOM) return html`${back}<div class="te-scroll te-own" role="group" aria-label="Custom colors"></div>`;
  if (!small()) return html`<div class="te-scroll">${htmlList(GROUPS.map(([n, keys]) => group(n, keys, on, true)))}</div>`;
  const g = GROUPS.find(x => x[0] === inside);
  return g ? html`${back}<div class="te-scroll">${group(g[0], g[1], on, false)}</div>`
    : html`<div class="te-scroll"><div class="te-pill" role="group" aria-label="Theme">${
      htmlList(GROUPS.map(([n]) => html`<button type="button"${n === groupOf(on) ? html` class="on" aria-current="true"` : ''} data-g="${n}" data-onclick="App.themeGroup('${n}')">${n}</button>`))}</div></div>`;
}
function draw() {
  if (!dock || !edit) return;
  const tiny = small();
  dock.innerHTML = String(html`<button type="button" class="te-act" data-onclick="App.cancelTheme()"${tiny ? html` aria-label="Cancel"` : ''}>${tiny ? icon('M6 6l12 12M18 6L6 18') : 'Cancel'}</button>
<div class="te-mid">${row(edit.pick)}</div>
${inside === CUSTOM ? '' : html`<button type="button" class="te-act te-custom" data-onclick="App.themeGroup('custom')" title="Custom colors" aria-label="Custom colors">${icon(DROP)}${tiny ? '' : html`<span>Custom</span>`}</button>`}
<button type="button" class="te-act te-save" data-onclick="App.saveTheme()"${tiny ? html` aria-label="Save"` : ''}>${tiny ? icon('M5 12.5l5 5 9-10') : 'Save'}</button>`);
  const s = dock.querySelector<HTMLElement>('.te-scroll')!;
  s.addEventListener('scroll', () => ends(s), { passive: true });
  // A mouse wheel only goes up and down: it moves the row sideways
  s.addEventListener('wheel', e => { if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || s.scrollWidth <= s.clientWidth) return; e.preventDefault(); s.scrollLeft += e.deltaY * (e.deltaMode ? 30 : 1); }, { passive: false });
  if (inside === CUSTOM) void loadLazy().then(() => { App.drawThemeCustom(); ends(s); }).catch(() => {});
  center(s.querySelector('[aria-checked=true], .on')); ends(s);
}
// The row fades out on the side where there is more of it
function ends(s: HTMLElement) { s.classList.toggle('more-l', s.scrollLeft > 4); s.classList.toggle('more-r', s.scrollLeft < s.scrollWidth - s.clientWidth - 4); }
function center(n: Element | null, always = true) {
  const s = n?.closest<HTMLElement>('.te-scroll'); if (!n || !s) return;
  const a = n.getBoundingClientRect(), b = s.getBoundingClientRect(); if (!always && a.left > b.left + 32 && a.right < b.right - 32) return;
  s.scrollLeft += a.left - b.left - (b.width - a.width) / 2;
}
function mark(k: string) {
  dock?.querySelectorAll<HTMLElement>('.te-group').forEach(g => {
    const all = [...g.querySelectorAll<HTMLElement>('.te-dot')], has = all.some(d => d.dataset.k === k);
    all.forEach((d, i) => { const on = d.dataset.k === k; d.setAttribute('aria-checked', String(on)); d.tabIndex = on || (!has && !i) ? 0 : -1; });
  });
}
function themeGroup(name: string) {
  const was = inside; inside = name; draw(); buzz(8);
  const to = name ? dock?.querySelector<HTMLElement>('[aria-checked=true], .te-dot, .te-back') : dock?.querySelector<HTMLElement>(was === CUSTOM ? '.te-custom' : `[data-g="${was}"]`);
  to?.focus({ preventScroll: true });
}
function editTheme() {
  if (edit) return;
  const k = currentTheme(); edit = { base: k, pick: k, kept: Object.fromEntries(OWN.map(x => [x, LS.get(x, null)])) }; inside = '';
  if (!dock) {
    dock = document.createElement('div'); dock.id = 'themeDock'; dock.setAttribute('role', 'region'); dock.setAttribute('aria-label', 'Theme preview');
    root.append(dock);
    dock.addEventListener('keydown', keys);
  }
  dock.inert = false; draw(); move(true); draw();      // (again once it has its size, so the picked theme is in sight)
  dispatchEvent(new Event('themeedit'));
  dock.querySelector<HTMLElement>('[aria-checked=true], .on')?.focus({ preventScroll: true });
}
function tryTheme(k: string) {
  if (!edit) { const was = currentTheme(); editTheme(); edit!.base = was; edit!.pick = k; wear(k); draw(); return; }
  if (k === edit.pick) return;
  edit.pick = k; mark(k); buzz(8); center(dock!.querySelector(`[data-k="${k}"]`), false); genie(k);
}
const ownChanged = (e: Edit) => OWN.filter(x => JSON.stringify(LS.get(x, null)) !== JSON.stringify(e.kept[x]));
function saveTheme() {
  const e = edit; if (!e) return;
  edit = null;
  const other = e.pick !== e.base; if (other) keep(e.pick);
  if (other || ownChanged(e).length) toast('Theme saved');
  if (App.drawAutoTheme) App.drawAutoTheme();
  shut();
}
function cancelTheme() {
  const e = edit; if (!e) return;
  edit = null; if (dock) dock.inert = true;
  const own = ownChanged(e); own.forEach(x => LS.set(x, e.kept[x] ?? (x === KEY ? {} : '')));
  const t = e.pick !== e.base || own.length ? vt('cancel', () => wear(e.base)) : null;
  if (t) void t.finished.catch(() => {}).then(() => { if (!edit) shut(); }); else shut();
}
// Leaving the page while editing drops your own colors too, like the theme
addEventListener('pagehide', () => { if (edit) { const e = edit; ownChanged(e).forEach(x => LS.set(x, e.kept[x] ?? (x === KEY ? {} : ''))); } });
// Arrow keys move through a group and pick the theme you land on; Tab leaves it. Escape goes back a step, then cancels
function keys(e: KeyboardEvent) {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (inside) themeGroup(''); else cancelTheme(); return; }
  const t = e.target instanceof Element ? e.target.closest<HTMLElement>('.te-dot') : null;
  if (!t || e.altKey || e.ctrlKey || e.metaKey) return;
  const all = [...t.closest('.te-group')!.querySelectorAll<HTMLElement>('.te-dot')], i = all.indexOf(t);
  const to = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (i + 1) % all.length : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (i + all.length - 1) % all.length
    : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : -1;
  if (to < 0) return;
  e.preventDefault(); e.stopPropagation(); all[to].focus({ preventScroll: true }); all[to].click();
}
addEventListener('resize', () => { if (dock && edit) { fit(); const s = dock.querySelector<HTMLElement>('.te-scroll'); if (s) ends(s); } });
phone?.addEventListener?.('change', () => { if (edit) { inside = inside === CUSTOM ? CUSTOM : ''; draw(); fit(); } });

// Time-of-day theme: checked every minute (and when the app comes back), never while you are choosing one
function autoTick() { const k = autoThemeNow(); if (k && !edit && k !== currentTheme()) setTheme(k, false); }
setInterval(autoTick, 60000); document.addEventListener('visibilitychange', () => { if (!document.hidden) autoTick(); }); setTimeout(autoTick, 0);
// Soft on Auto turns with the device (checked again when the app comes back, in case it changed while it was away)
function followDevice() { if (currentTheme() === 'soft-auto') setTheme('soft-auto', false); }
try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', followDevice); } catch (e) { /* an old browser: only when the app comes back */ }
document.addEventListener('visibilitychange', () => { if (!document.hidden) followDevice(); });
const methods = { setTheme, editTheme, tryTheme, themeGroup, saveTheme, cancelTheme };
Object.assign(App, methods);
type Methods = typeof methods;
declare module './base' { interface AppApi extends Methods {} }
