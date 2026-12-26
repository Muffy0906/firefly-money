import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, S } from '../app/src/core/base';
import { CACHE } from '../app/src/core/api';
import { normGroup, txRows } from '../app/src/core/feed';
import { saveParts } from '../app/src/core/save';
import '../app/src/features/bulk';
import '../app/src/features/picker';
import { raw } from './support/raw';

vi.mock('../app/src/core/router', async orig => ({ ...(await orig<typeof import('../app/src/core/router')>()), route: vi.fn(async () => {}) }));

// A split of two parts in a fake Firefly that treats a save like the real one: a part the list leaves out is deleted.
type Part = Record<string, any>;
let parts: Part[], puts: { transactions: Part[], group_title?: string }[];
const part = (jid: string, category: string, tags: string[] = []): Part => ({ transaction_journal_id: jid, type: 'withdrawal',
  date: '2026-12-10T00:00:00+00:00', amount: '20', description: 'Part ' + jid, source_id: '1', source_name: 'Checking', destination_id: '5',
  destination_name: 'Example Mart', category_name: category || null, budget_id: null, tags });
const group = (ps: Part[]) => ({ id: '9', type: 'transactions', attributes: { group_title: 'Store run', transactions: ps } });
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false })); Element.prototype.scrollIntoView = () => {};      // jsdom has neither
  parts = [part('1', 'Groceries', ['food']), part('2', '')]; puts = []; CACHE.clear();
  vi.stubGlobal('fetch', async (u: URL, init: RequestInit) => {
    if (init.method === 'PUT') {
      const b = JSON.parse(String(init.body)); puts.push(b);
      parts = parts.filter(p => b.transactions.some((t: Part) => t.transaction_journal_id === p.transaction_journal_id)).map(p => ({ ...p, ...b.transactions.find((t: Part) => t.transaction_journal_id === p.transaction_journal_id) }));
    }
    const one = String(u).includes('/transactions/9');
    return new Response(JSON.stringify(one ? { data: group(parts) } : { data: [], meta: { pagination: { total_pages: 1 } } }), { headers: { 'Content-Type': 'application/json' } });
  });
  S.lists = { categories: [{ id: '1', name: 'Groceries' }, { id: '2', name: 'Household' }], budgets: [{ id: '3', name: 'Food', active: true }], tags: [], bills: [], own: [], accounts: [] } as unknown as typeof S.lists;
});
afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ''; });
const cats = () => parts.map(p => p.category_name);

describe('saving a change to a split from a filtered list', () => {
  it('keeps the parts the list left out', async () => {
    const before = await saveParts('9', s => s.jid === '2' ? { category_name: 'Household' } : null);
    expect(cats()).toEqual(['Groceries', 'Household']);
    expect(puts[0]).toEqual({ apply_rules: false, group_title: 'Store run', transactions: [{ transaction_journal_id: '1' }, { category_name: 'Household', transaction_journal_id: '2' }] });
    expect(before!.splits.map(s => s.category)).toEqual(['Groceries', '']);      // what it was, for Undo
  });
  it('sends nothing when no part changes', async () => {
    expect(await saveParts('9', () => null)).toBeNull();
    expect(puts).toEqual([]);
  });
  // What a category, tag or search list gives: only the part that matches
  const shown = () => normGroup(raw(group([parts[1]])));
  it('the category chip in a row changes that part only', async () => {
    document.body.innerHTML = '<div id="view"></div><div id="pickpop" hidden></div><div id="toast"></div>';
    document.getElementById('view')!.innerHTML = String(txRows([shown()]));
    App.pick(document.querySelector<HTMLElement>('#view .inl[data-k="category"]')!);
    App.pickFilter('Household'); await App.pickChoose(0);
    expect(cats()).toEqual(['Groceries', 'Household']);
  });
  it('bulk edit changes the selected part only, and counts what it skipped', async () => {
    document.body.innerHTML = '<div id="view"></div><div id="bulkbar" hidden></div><div id="toast"></div>';
    document.getElementById('view')!.innerHTML = String(txRows([shown()], { select: true }));
    document.querySelector<HTMLInputElement>('input[data-sel]')!.checked = true; App.selChanged();
    document.querySelector<HTMLInputElement>('#bk-cat')!.value = 'Household';
    await App.bulk('category');
    expect(cats()).toEqual(['Groceries', 'Household']);
    expect(document.getElementById('toast')!.textContent).toContain('Updated 1 transaction');
  });
  // The rule that keeps this fixed: a transaction from a list is only ever saved through saveParts
  it('no page builds its own save', () => {
    const files = ['core', 'core/data', 'features', 'pages'].flatMap(d => readdirSync('app/src/' + d).filter(f => /\.tsx?$/.test(f)).map(f => d + '/' + f));
    const uses = (re: RegExp) => files.filter(f => re.test(readFileSync('app/src/' + f, 'utf8')));
    expect(uses(/groupUpdate\(/)).toEqual(['core/feed.ts', 'core/save.ts']);
    // txform saves the transaction it just loaded; accounts moves opening balances, which have one part
    expect(uses(/api\('\/transactions\/' \+ [\w.]+, \{ method: 'PUT'/)).toEqual(['core/save.ts', 'features/txform.ts', 'pages/accounts.ts']);
  });
});
