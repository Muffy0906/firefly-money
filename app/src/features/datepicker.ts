import { Html, html, htmlList } from '../core/html';
import { el, fmtD, isoDate, leadDays, parseIso, todayIso, weekOrder } from '../core/base';
import { ICON_NEXT, ICON_PREV } from '../core/dom';
import { growFrom } from '../core/motion';

/* ---------- Date picker ---------- */
let calInput: HTMLInputElement | null = null, calView = { y: 0, m: 0 };
function openCal(input: HTMLInputElement) {
  if (calInput) closeCal();
  calInput = input;
  const v = input.value || todayIso(), d = parseIso(v);
  calView = { y: d.getFullYear(), m: d.getMonth() };
  drawCal();
  const box = el('calpop'), r = input.getBoundingClientRect();
  box.hidden = false;
  const top = r.bottom + 6 + box.offsetHeight > innerHeight ? r.top - box.offsetHeight - 6 : r.bottom + 6;
  box.style.top = Math.max(8, top) + 'px'; box.style.left = Math.min(innerWidth - box.offsetWidth - 8, Math.max(8, r.left)) + 'px';
  growFrom(box, r);
}
function drawCal() {
  const { y, m } = calView, first = new Date(y, m, 1), startDow = leadDays(first);
  const input = calInput!, sel = input.value, tIso = todayIso();
  let cells: Html | string = '';
  for (let i = 0; i < 42; i++) {
    const d = new Date(y, m, 1 - startDow + i, 12), iso = isoDate(d);
    if (i >= 35 && d.getMonth() !== m) break;
    cells = html`${cells}<button type="button" class="d${d.getMonth() !== m ? ' out' : ''}${iso === tIso ? ' today' : ''}${iso === sel ? ' sel' : ''}" data-d="${iso}">${d.getDate()}</button>`;
  }
  el('calpop').innerHTML = String(html`<div class="ch"><button type="button" data-nav="-1" aria-label="Previous month">${ICON_PREV}</button><span>${
    fmtD(first, { month: 'long', year: 'numeric' })}</span><button type="button" data-nav="1" aria-label="Next month">${
    ICON_NEXT}</button></div><div class="grid7">${
    htmlList(weekOrder(['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']).map(x => html`<span class="dow">${x}</span>`))}${
    cells}</div><div class="cf"><button type="button" class="link" data-d="${tIso}">Today</button>${
    input.required ? '' : html`<button type="button" class="link" data-d="">Clear</button>`}</div>`);
}
function closeCal() {
  const input = calInput, box = el('calpop');
  box.hidden = true; box.classList.remove('timepop'); calInput = null;
  // A time is told once the clock closes: a setting that redraws itself would take the box away halfway
  if (input && picked) { picked = false; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); }
}
/* ---------- Time picker: the same pop-up, with a column each for hours, minutes and AM/PM ---------- */
let picked = false;
const pad = (n: number) => String(n).padStart(2, '0');
const uses12 = () => !!new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12;
function openClock(input: HTMLInputElement) {
  if (calInput) closeCal();
  calInput = input;
  const [h, m] = (input.value || '12:00').split(':').map(Number), half = uses12(), box = el('calpop'), r = input.getBoundingClientRect();
  const col = (k: string, label: string, list: [number, string][], on: number) => html`<div class="tcol" role="listbox" aria-label="${label}">${
    htmlList(list.map(([v, t]) => html`<button type="button" role="option" data-t="${k}" data-v="${v}" aria-selected="${String(v === on)}">${t}</button>`))}</div>`;
  box.innerHTML = String(html`${
    col('h', 'Hour', [...Array(half ? 12 : 24)].map((_, i) => half ? [(i + 11) % 12 + 1, pad((i + 11) % 12 + 1)] : [i, pad(i)]), half ? h % 12 || 12 : h)}${
    col('m', 'Minute', [...Array(60)].map((_, i) => [i, pad(i)]), m)}${
    half ? col('p', 'AM or PM', [[0, 'AM'], [1, 'PM']], h < 12 ? 0 : 1) : ''}`);
  box.classList.add('timepop'); box.hidden = false;
  const top = r.bottom + 6 + box.offsetHeight > innerHeight ? r.top - box.offsetHeight - 6 : r.bottom + 6;
  box.style.top = Math.max(8, top) + 'px'; box.style.left = Math.min(innerWidth - box.offsetWidth - 8, Math.max(8, r.left)) + 'px';
  box.querySelectorAll<HTMLElement>('.tcol').forEach(c => { const on = c.querySelector<HTMLElement>('[aria-selected="true"]'); if (on) c.scrollTop = on.offsetTop - c.offsetTop - 4; });
  growFrom(box, r);
}
function pickTime(b: HTMLElement) {
  const box = el('calpop');
  b.parentElement!.querySelectorAll('button').forEach(x => x.setAttribute('aria-selected', String(x === b)));
  const of = (k: string) => box.querySelector<HTMLElement>(`[data-t="${k}"][aria-selected="true"]`)?.dataset.v;
  const p = of('p'), h = Number(of('h') ?? 0);
  calInput!.value = pad(p === undefined ? h : h % 12 + 12 * Number(p)) + ':' + pad(Number(of('m') ?? 0));
  picked = true;
}
el('calpop').addEventListener('mousedown', e => e.preventDefault());
el('calpop').addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest('button'); if (!b || !calInput) return;
  if (b.dataset.t) { pickTime(b); return; }
  if (b.dataset.nav) { calView.m += +b.dataset.nav; const d = new Date(calView.y, calView.m, 1); calView = { y: d.getFullYear(), m: d.getMonth() }; drawCal(); return; }
  if (b.dataset.d !== undefined) {
    calInput.value = b.dataset.d;
    calInput.dispatchEvent(new Event('input', { bubbles: true })); calInput.dispatchEvent(new Event('change', { bubbles: true }));
    closeCal();
  }
});
document.addEventListener('click', e => {
  const t = e.target as HTMLElement;
  if (t && t.matches && t.matches('input[type=date], input[type=time]') && !('ontouchstart' in window)) {
    e.preventDefault();
    if (calInput === t && !el('calpop').hidden) closeCal(); else if ((t as HTMLInputElement).type === 'time') openClock(t as HTMLInputElement); else openCal(t as HTMLInputElement);
    return;
  }
  if (!el('calpop').hidden && !el('calpop').contains(t)) closeCal();
}, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !el('calpop').hidden) { e.stopPropagation(); closeCal(); } }, true);
window.addEventListener('scroll', e => { if (!el('calpop').hidden && !el('calpop').contains(e.target as Node)) closeCal(); }, true);
// Typing in the box takes over from the pop-up
document.addEventListener('keydown', e => { if (e.target === calInput && e.key !== 'Escape') { picked = false; closeCal(); } });
