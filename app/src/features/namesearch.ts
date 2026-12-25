import { type Html, html, htmlList } from '../core/html';
import type { Lists } from '../core/lists';
import { amountQuery } from './amountquery';

/* ---------- Names that match what was typed, for the ⌘K box and above a page of search results ---------- */
export function score(label: string, q: string) {
  const l = label.toLowerCase();
  if (!q) return 1;
  if (l.startsWith(q)) return 100 - l.length / 100;
  if (l.includes(' ' + q)) return 80 - l.indexOf(q) / 10;          // start of a later word
  const i = l.indexOf(q); if (i >= 0) return 60 - i;
  let j = 0; for (const w of l.split(/[\s&/(-]+/)) if (w[0] === q[j]) j++;   // first letters of words, e.g. "cc" → "Capital one Credit card"
  return j === q.length && q.length > 1 && !q.includes(' ') ? 20 : 0;
}
// Firefly's search reads only the transactions themselves, so "groceries" doesn't find what is filed under Groceries. The
// categories, budgets and payees of that name are offered above the results.
const MOST = 6;
export function nameRow(search: string, L: Lists): Html | '' {
  const q = amountQuery(search).toLowerCase().replace(/(^|\s)-?[a-z_]+:("[^"]*"|\S+)/g, ' ').trim(); if (q.length < 2) return '';      // (its plain words: not over 100, category:Gas)
  const of = (xs: { id: string, name: string }[], kind: string, go: string) => xs.map(x => ({ name: x.name, kind, go: go + x.id, s: score(x.name, q) }));
  const found = [...of(L.categories, 'Category', '#/transactions?category='), ...of(L.budgets.filter(b => b.active), 'Budget', '#/transactions?budget='), ...of(L.own, 'Account', '#/account/'),
    ...of(L.expense, 'Payee', '#/account/'), ...of(L.revenue, 'Income source', '#/account/'), ...of(L.bills.filter(b => b.active), 'Bill', '#/transactions?bill='), ...of(L.tags, 'Tag', '#/transactions?tag=')]
    .filter(x => x.s > 20).sort((a, b) => b.s - a.s).slice(0, MOST);
  return found.length ? html`<div class="saved-reports saved-searches" role="group" aria-label="Names that match">${htmlList(found.map(x => html`<a class="chip" href="${x.go}"><span class="nm">${x.name}</span> <span class="sub-s">${x.kind}</span></a>`))}</div>` : '';
}
