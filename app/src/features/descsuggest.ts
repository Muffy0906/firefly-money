import { html, htmlList } from '../core/html';
import { api } from '../core/api';
import { App } from '../core/base';
import { score } from './namesearch';

/* ---------- Description: a drop down of earlier ones that match what's typed ----------
   They come from Firefly III, so transactions entered elsewhere count too. The cursor stays in the box all along: the arrow
   keys mark a row, Enter takes the marked one (with none marked it saves, as ever), Esc closes the list and not the form. */
const MOST = 6;
let shown: { input: HTMLInputElement, list: HTMLElement, found: string[], at: number } | null = null;
let ask = 0, wait = 0;
export const descBox = (i: number) => html`<div class="dsugg" id="dsugg-${i}" role="listbox" aria-label="Description" tabindex="-1" data-user-content hidden data-onmousedown="event.preventDefault()"></div>`;

function descClose() {
  ask++; clearTimeout(wait);
  if (!shown) return;
  const { input, list } = shown; shown = null;
  list.hidden = true; list.innerHTML = '';
  input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant');
}
function descType(input: HTMLInputElement) {
  const q = input.value.trim(), mine = ++ask, list = input.closest('.dfield')?.querySelector<HTMLElement>('.dsugg');
  clearTimeout(wait); mark(-1);
  if (!list || q.length < 2) return descClose();
  wait = window.setTimeout(async () => {      // the list from the last key stays until this one's answer, so it doesn't blink
    const rows = await api<{ description: string }[]>('/autocomplete/transactions', { params: { query: q, limit: 30 } }).catch(() => null);
    if (mine !== ask || document.activeElement !== input) return;      // typed on, or gone elsewhere, while it was on its way
    // One row per transaction comes back, so the same words many times. Those that start with what's typed go first
    const once = new Map((Array.isArray(rows) ? rows : []).map(r => [r.description.toLowerCase(), r.description])), low = q.toLowerCase();
    const found = [...once.values()].filter(d => d !== input.value).sort((a, b) => score(b, low) - score(a, low)).slice(0, MOST);
    if (!found.length) return descClose();
    if (shown && shown.input !== input) { descClose(); ask = mine; }
    list.innerHTML = String(htmlList(found.map((d, k) => html`<button type="button" role="option" id="${list.id}-${k}" tabindex="-1" aria-selected="false" data-onclick="App.descPick(${k})">${d}</button>`)));
    list.hidden = false; list.scrollTop = 0; shown = { input, list, found, at: -1 };
    input.setAttribute('aria-expanded', 'true');
    reveal(input, list);
  }, 200);
}
// Scrolls the form so the whole list shows, but never so far that the box itself goes out of sight
function reveal(input: HTMLElement, list: HTMLElement) {
  const body = list.closest<HTMLElement>('.body'); if (!body) return;
  const b = body.getBoundingClientRect(), under = list.getBoundingClientRect().bottom + 8 - b.bottom, room = input.getBoundingClientRect().top - 32 - b.top;
  if (under > 0 && room > 0) body.scrollTop += Math.min(under, room);
}
function mark(at: number) {
  if (!shown) return;
  shown.at = at;
  [...shown.list.children].forEach((row, k) => { row.setAttribute('aria-selected', String(k === at)); if (k === at) row.scrollIntoView({ block: 'nearest' }); });
  if (at < 0) shown.input.removeAttribute('aria-activedescendant'); else shown.input.setAttribute('aria-activedescendant', shown.list.id + '-' + at);
}
function descPick(k: number) {
  if (!shown || !shown.found[k]) return;
  const { input, found } = shown;
  input.value = found[k]; descClose(); input.focus();
}
function descKey(e: KeyboardEvent) {
  if (!shown || e.isComposing) return;
  const n = shown.found.length, { at } = shown;
  if (e.key === 'ArrowDown') mark(at + 1 < n ? at + 1 : -1);
  else if (e.key === 'ArrowUp') mark(at < 0 ? n - 1 : at - 1);
  else if (e.key === 'Enter' && at >= 0) descPick(at);
  else if (e.key === 'Escape') descClose();
  else return;
  e.preventDefault(); e.stopPropagation();
}
// Going to another field, or a tap anywhere else, closes it
for (const type of ['focusin', 'pointerdown'])
  document.addEventListener(type, e => { 
    const field = (e.target as Element).closest?.('.dfield');
    if (!field || (shown && !field.contains(shown.input))) descClose();
  });

const methods = {
  descType,
  descPick,
  descKey,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
