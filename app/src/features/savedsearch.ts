import { html, htmlList } from '../core/html';
import { App } from '../core/base';
import { ICON_X, toast } from '../core/dom';
import { LS } from '../core/helpers';
import { route } from '../core/router';

/* ---------- Saved searches: a row of chips on Transactions (synced like other settings) ----------
   A search or filter you use often, one tap away. The dates aren't part of it: a filter uses the month you're looking at. */
export type SavedSearch = { id: string, name: string, q: string };
const KEYS = ['search', 'category', 'budget', 'tag', 'bill', 'type'], MAX = 12;
export const savedSearches = (): SavedSearch[] => { const v = LS.get('savedSearches', []); return Array.isArray(v) ? (v as SavedSearch[]).filter(s => s && s.id && s.name && s.q) : []; };
// The part of an address that is the search, always in the same order, so the same search is recognised
export function searchKey(q: Record<string, string | undefined>): string {
  const p = new URLSearchParams();
  for (const k of KEYS) if (q[k] && q[k] !== 'all') p.set(k, q[k]!.trim());
  return p.toString();
}
const TYPES: Record<string, string> = { withdrawal: 'Expenses', deposit: 'Income', transfer: 'Transfers' };
// `scope` is a filter's label ("Category: Gas"), empty for a search or no filter at all
export function savedRow(q: Record<string, string>, scope: string) {
  const list = savedSearches(), here = searchKey(q), text = (q.search || '').trim();
  const fresh = !!(text || scope) && !list.some(s => s.q === here);
  if (!list.length && !fresh) return '';
  const name = [text || scope, TYPES[q.type || '']].filter(Boolean).join(' · ');
  return html`<div class="saved-reports saved-searches" role="group" aria-label="Saved searches">${
    fresh ? html`<button type="button" class="btn small" data-q="${here}" data-name="${
      name}" data-onclick="App.saveSearch(this.dataset.q, this.dataset.name)">Save this search</button>` : ''
    }${
    htmlList(list.map(s => html`<span class="chip${s.q === here ? ' on' : ''}"><a href="#/transactions?${s.q}">${
      s.name}</a><button type="button" data-id="${s.id}" aria-label="Remove ${s.name}" data-onclick="App.deleteSearch(this.dataset.id)">${
      ICON_X}</button></span>`))
    }</div>`;
}
const methods = {
  saveSearch: (q: string, name: string) => {
    const list = savedSearches().filter(s => s.q !== q);
    if (list.length >= MAX) return toast('You can keep ' + MAX + ' saved searches. Remove one first.');
    LS.set('savedSearches', [{ id: Date.now().toString(36), name: name.slice(0, 60), q }, ...list]);
    toast('Search saved'); route();
  },
  deleteSearch: (id: string) => { LS.set('savedSearches', savedSearches().filter(s => s.id !== id)); toast('Saved search removed'); route(); },
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
