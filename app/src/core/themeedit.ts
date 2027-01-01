import { buzz } from './haptics';
import { PAGES } from './api';
import { App, S } from './base';
import { toast, vt, VT_OK } from './dom';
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
  if (App.prefChanged) App.prefChanged('moneyTheme');
}
export function setTheme(k: string, save = true) {
  if (k === currentTheme() && shownAs(k) === shownTheme()) return;
  if (save) keep(k);
  const p = S.lastPtr; grow(k, p ? p.x : innerWidth / 2, p ? p.y : innerHeight / 2);      // from where you tapped in the search
}
// A picture of the old theme lies over the page, which is already in the new one, and goes away. (Showing the new theme as a
// picture too, as these transitions usually do, makes Safari draw the whole page again for every frame.)
function under(kind: string, change: () => void) {
  const name = (v: string) => { root.style.setProperty('view-transition-name', v); };
  name(''); const t = vt(kind, () => { change(); if (VT_OK) name('none'); });
  if (!t) name(''); else void t.finished.catch(() => {}).then(() => { if (!S.vtRun || S.vtRun === t) name(''); });
  return t;
}
// The new theme shows through a round hole that grows from x, y until it covers the screen
function grow(k: string, x: number, y: number) {
  const t = under('theme', () => wear(k)); if (!t) return;
  const w = innerWidth, h = innerHeight, r = Math.hypot(Math.max(x, w - x), Math.max(y, h - y)) + 1, n = 72;
  const hole = (q: number) => `polygon(evenodd, 0px 0px, ${w}px 0px, ${w}px ${h}px, 0px ${h}px, 0px 0px, ${Array.from({ length: n + 1 }, (_, i) => `${(x + q * Math.cos(i * 2 * Math.PI / n)).toFixed(1)}px ${(y + q * Math.sin(i * 2 * Math.PI / n)).toFixed(1)}px`).join(', ')}, 0px 0px)`;
  t.ready.then(() => {
    const a = root.animate({ clipPath: [hole(0), hole(r)] }, { duration: 520, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards', pseudoElement: '::view-transition-old(root)' });
    void t.finished.catch(() => {}).then(() => a.cancel());      // (or it would hold its last frame over the next one's picture)
  }).catch(() => {});
}

/* ---------- The frame ----------
   The dark edge with its round corners is a layer of its own over the app (#themeRim), so the app is only scaled and never
   clipped: a rounded clip around everything makes a phone redraw the whole app for each animation in it. Getting in and out
   moves layers too: the app keeps its full height on the way, and what sits at its bottom rides up with the switcher. */
let rim: HTMLElement | null = null;
const ratio = () => { const w = root.clientWidth || innerWidth; return rim && w ? rim.offsetWidth / w || 1 : 1; };
const seat = (s: number) => `translate(${rim!.offsetLeft}px, ${rim!.offsetTop}px) scale(${s.toFixed(5)})`;
// Styles on <body> itself: a variable on <html> would restyle every element on the page
function fit() { if (!rim) return; const s = ratio(), b = document.body.style; b.transform = seat(s); b.height = `calc((100% - var(--te-x) - var(--te-d)) / ${s.toFixed(5)})`; }
// Moves the app into the frame or back out, from wherever it is; `then` runs once it's there
function move(open: boolean, then?: () => void) {
  const now = ++turn, b = document.body, bar = dock!, edge = rim!, side = document.querySelector<HTMLElement>('.side');
  const tall = side && side.offsetHeight > innerHeight / 2, rides = [...document.querySelectorAll<HTMLElement>('.tabwrap, #fab, html.side-bottom .side')];
  const parts = [b, edge, bar, ...rides], was = moves.length ? parts.map(n => getComputedStyle(n).transform) : null, wasTall = was && tall ? getComputedStyle(side).height : '';
  moves.forEach(m => m.cancel()); moves = [];
  root.classList.add('theme-edit'); fit();
  if (still()) { then?.(); return; }
  const s = ratio(), w = edge.offsetWidth, h = edge.offsetHeight, x = edge.offsetLeft, y = edge.offsetTop, full = h + y + bar.offsetHeight, up = h / s - full;
  b.style.height = '100%';
  // (out of the frame, its round corners are just off the screen)
  const none = 'translateY(0px)', out = [none + ' scale(1)', `translate(${-x - 8}px, ${-y - 8}px) scale(${(w + 2 * x + 16) / w}, ${(full + 16) / h})`, 'translateY(100%)', ...rides.map(() => none)];
  const inn = [seat(s), 'translate(0px, 0px) scale(1, 1)', none, ...rides.map(() => `translateY(${up}px)`)];
  const how: KeyframeAnimationOptions = { duration: open ? 460 : 380, easing: 'cubic-bezier(.3,.9,.25,1)', fill: 'both' };
  moves = parts.map((n, i) => n.animate([{ transform: was ? was[i] : open ? out[i] : inn[i] }, { transform: open ? inn[i] : out[i] }], how));
  // The sidebar is as tall as the window: it's small enough to be laid out along the way, so its last links stay above the switcher
  if (tall) { const all = side.offsetHeight, less = all + up; moves.push(side.animate([{ height: wasTall || (open ? all : less) + 'px' }, { height: (open ? less : all) + 'px' }], how)); }
  moves[0].finished.then(() => { if (now !== turn) return; fit(); then?.(); moves.forEach(m => m.cancel()); moves = []; }).catch(() => {});
}
const $tip = () => document.getElementById('tip')!;
function shut() {
  if (dock) dock.inert = true;
  move(false, () => { root.classList.remove('theme-edit'); document.body.style.removeProperty('transform'); document.body.style.removeProperty('height'); dock?.remove(); rim?.remove(); dock = rim = null; $tip().hidden = true; document.body.append($tip()); dispatchEvent(new Event('themeedit')); });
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
    rim = document.createElement('div'); rim.id = 'themeRim'; rim.setAttribute('aria-hidden', 'true');
    root.append(rim, dock);
    dock.addEventListener('keydown', keys);
  }
  root.append($tip());      // a tip inside the shrunken <body> shows behind the switcher, in the wrong place
  dock.inert = false; draw(); move(true); draw();      // (again once it has its size, so the picked theme is in sight)
  dispatchEvent(new Event('themeedit'));
  dock.querySelector<HTMLElement>('[aria-checked=true], .on')?.focus({ preventScroll: true });
}
function tryTheme(k: string) {
  if (!edit) { const was = currentTheme(); editTheme(); edit!.base = was; edit!.pick = k; wear(k); draw(); return; }
  if (k === edit.pick) return;
  edit.pick = k; mark(k); buzz(8); const d = dock!.querySelector(`[data-k="${k}"]`) || dock!; center(d, false);
  const b = d.getBoundingClientRect(); grow(k, b.left + b.width / 2, b.top + b.height / 2);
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
  const t = e.pick !== e.base || own.length ? under('cancel', () => wear(e.base)) : null;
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
