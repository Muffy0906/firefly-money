import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { amountQuery, plainAmount } from '../app/src/features/amountquery';
import { savedRow, searchKey } from '../app/src/features/savedsearch';
import { deviceRows, reportText } from '../app/src/pages/setserver';
import { agoText } from '../app/src/core/base';
import { SYNCED } from '../app/src/features/sync';

// The real page around the app, since saving redraws the page behind the form
Element.prototype.scrollTo = () => {};
const SHELL = readFileSync('app/index.html', 'utf8').replace(/^[\s\S]*<body[^>]*>/, '');

describe('search by amount', () => {
  it('reads the short ways to write one', () => {
    for (const [q, want] of [['over:100', 'more:100'], ['>100', 'more:100'], ['above: $1,200.50', 'more:1200.50'], ['under:20', 'less:20'], ['<20', 'less:20'], ['53.02', 'amount:53.02'], ['53,02', 'amount:53.02'],
      ['$53', 'amount:53'], ['walmart $53.02', 'walmart amount:53.02'], ['walmart over:50 under:90', 'walmart more:50 less:90'],
      ['over 100', 'more:100'], ['Coffee under 5', 'Coffee less:5'], ['more than $1,200', 'more:1200']]) expect(amountQuery(q)).toBe(want);
  });
  it('leaves everything else alone', () => {
    for (const q of ['amazon', '2460', 'category:Gas', 'over the moon', 'moreover:5', 'more:100', 'iOS 17.2', 'over:abc', '1.2.3', 'date_after:2026-01-01']) expect(amountQuery(q)).toBe(q);
    expect(plainAmount('1.234,50')).toBe('1234.50'); expect(plainAmount('1,2,3')).toBe('');
  });
});

describe('saved searches', () => {
  afterEach(() => localStorage.clear());
  it('knows the same search again, whatever the page or month', () => {
    expect(searchKey({ type: 'all', page: '3', search: ' gas ' })).toBe('search=gas'); expect(searchKey({ type: 'deposit', start: '2026-01-01', category: '4' })).toBe('category=4&type=deposit');
  });
  it('offers to save only a search that is new, and shows nothing when there is nothing', async () => {
    expect(String(savedRow({}, ''))).toBe(''); expect(String(savedRow({ type: 'deposit' }, ''))).toBe('');
    const { App } = await import('../app/src/core/base') as any;
    document.body.innerHTML = SHELL;
    document.body.querySelectorAll('script').forEach(s => s.remove());
    App.saveSearch('search=over%3A100&type=withdrawal', '<b>over:100</b> · Expenses');
    const h = String(savedRow({ search: 'over:100', type: 'withdrawal' }, ''));
    expect(h).toContain('chip on'); expect(h).not.toContain('Save this search'); expect(h).not.toContain('<b>');
    expect(String(savedRow({ search: 'x' }, ''))).toContain('Save this search'); expect(SYNCED).toContain('savedSearches');
  });
});

describe('Settings: times and the report', () => {
  const now = new Date(2026, 11, 22, 12).getTime(), min = 60000;
  it('says how long ago in words', () => {
    expect([10000, 5 * min, 60 * min, 23 * 60 * min, 25 * 60 * min].map(d => agoText(now - d, now))).toEqual(['just now', '5 minutes ago', '1 hour ago', '23 hours ago', 'yesterday']); expect(agoText(now - 9 * 1440 * min, now)).toBe('Dec 13');
    expect(String(deviceRows([{ id: 'b', name: 'iPhone', first: Date.now() / 1000, seen: Date.now() / 1000 - 300, current: false }]))).toContain('Last used 5 minutes ago · Signed in ');
  });
  it('writes the report as plain text', () => {
    expect(reportText({ since: 0, problems: [{ t: 0, method: 'GET', path: '/api/v1/accounts', status: 502, ms: 12, why: 'Firefly: ECONNREFUSED', n: 3 }], slow: [] }, 'v3')).toBe(
      'Money v3\n\nRecent problems:\n1970-01-01T00:00:00Z GET /api/v1/accounts 502 12ms x3 Firefly: ECONNREFUSED\n\nSlowest Firefly III calls:\nnone');
  });
});

describe('adding a transaction', () => {
  let App: any, S: any, calls: [string, string][], fail = '';
  const $ = (s: string) => document.querySelector<HTMLInputElement>(s)!;
  const fill = (d: string, a: string) => { $('[data-k="description"]').value = d; $('[data-k="amount"]').value = a; };
  const save = () => App.saveTx($('#txForm'));
  beforeEach(async () => {
    fail = ''; calls = []; localStorage.clear();
    document.body.innerHTML = SHELL;
    document.body.querySelectorAll('script').forEach(s => s.remove());
    window.matchMedia ||= (() => ({ matches: false, addEventListener() {} })) as any; Element.prototype.scrollIntoView ||= () => {};
    ({ App, S } = await import('../app/src/core/base') as any);
    vi.stubGlobal('fetch', async (u: string, i: RequestInit = {}) => {
      const path = new URL(String(u), 'http://x').pathname.replace('/api/v1', ''), m = i.method || 'GET'; if (m !== 'GET') calls.push([m, path]);
      if (fail && path.includes(fail) && m === 'POST') return new Response('{"message":"No"}', { status: 422, headers: { 'Content-Type': 'application/json' } });
      if (m === 'DELETE') return new Response(null, { status: 204 });
      return new Response(JSON.stringify(m === 'GET' ? { data: path === '/accounts' ? ['Card',
              'Bank'].map((name, k) => ({ id: String(k + 1), type: 'accounts',
                attributes: { name, type: 'asset', active: true, currency_code: 'USD', current_balance: '5' } })) : [],
            meta: { pagination: { total_pages: 1 } } }
          : { data: { id: '77', attributes: { transactions: [{ transaction_journal_id: '78' }] } } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    S.signedIn = true; const own = [{ id: '1', name: 'Card', type: 'asset', currency: 'USD', active: true }, { id: '2', name: 'Bank', type: 'asset', currency: 'USD', active: true }];
    S.lists = { own, accounts: own, byId: { 1: own[0], 2: own[1] }, expense: [], revenue: [], budgets: [], bills: [], categories: [], tags: [], currencies: [], foreign: [] };
    (await import('../app/src/features/txform')).newTx({ account: '2', date: '2026-12-01' });
  });
  afterEach(() => { vi.unstubAllGlobals(); S.form = null; S.lists = null; clearTimeout(S.undoT); });
  const pick = (...files: File[]) => App.txFiles({ files, value: '' });
  it('offers View and Undo, and Undo deletes it', async () => {
    fill('Lunch', '12'); await save();
    expect($('#undo').hidden).toBe(false); expect($('#undo [data-act="view"]')).toBeTruthy(); expect(S.form).toBeNull();
    $('#undo [data-act="undo"]').click(); await vi.waitFor(() => expect(calls).toContainEqual(['DELETE', '/transactions/77'])); expect($('#undo').hidden).toBe(true);
  });
  it('sends the picked files once it is saved, and keeps them out of drafts', async () => {
    fill('Lunch', '12'); pick(new File(['a'], 'a.jpg'), new File(['b'], 'b.jpg')); App.txFileOut(0); expect($('#txFiles').textContent).toContain('b.jpg'); expect($('#txFiles').textContent).not.toContain('a.jpg');
    const big = new File(['x'], 'big.mov'); Object.defineProperty(big, 'size', { value: 51 * 1024 * 1024 }); pick(big); expect($('#toast').textContent).toContain('over 50 MB'); expect(S.form.files).toBe(1);
    await save(); expect(calls).toEqual([['POST', '/transactions'], ['POST', '/attachments'], ['POST', '/attachments/77/upload']]);
  });
  it('keeps the transaction when a file fails, and says which', async () => {
    fail = '/attachments'; fill('Lunch', '12'); pick(new File(['a'], 'a.jpg')); await save();
    expect($('#toast').textContent).toContain('a.jpg couldn’t be attached'); expect(S.form).toBeNull(); expect(calls.filter(c => c[1] === '/transactions')).toHaveLength(1);
  });
  it('opens the next one with the same date and account', async () => {
    const lists = S.lists; App.txAnother(true); fill('Lunch', '12'); const going = save(); S.lists = lists; await going;
    expect(S.form).toMatchObject({ date: '2026-12-01', main: '2' }); expect(S.form.splits[0]).toMatchObject({ description: '', amount: '' }); expect($('#f-another').checked).toBe(true);
    expect($('#undo [data-act="view"]')).toBeNull(); expect(JSON.stringify(S.form)).toBe(S.formBase);
  });
  it('leaves a refused one in the form, ready to fix', async () => {
    fail = '/transactions'; App.txAnother(true); fill('Lunch', '12'); await save();
    expect(S.form.splits[0].description).toBe('Lunch'); expect($('#txForm').inert).toBeFalsy(); expect($('#txSave').disabled).toBeFalsy(); expect($('#f-another').checked).toBe(true);
  });
});
