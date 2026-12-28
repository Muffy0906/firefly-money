import { describe, expect, it, vi } from 'vitest';
import { blankSplit, refundForm, type TxForm } from '../app/src/features/txform';
import { FX } from '../app/src/core/fx';
import { netted, once, perRow, type Refund } from '../app/src/features/refunds';

const refund = (x: Partial<Refund>): Refund => ({ jid: '9', date: '2026-10-10', amount: 30, category: 'Shopping', payee: 'Amazon', budgetId: '2', budget: 'Fun', known: true, ...x });
const entry = (name: string, v: number) => ({ id: '', name, v });
const range = { start: '2026-10-01', end: '2026-10-31' };

describe('refunds come off spending', () => {
  it('nets totals, categories, payees and budgets', () => {
    const rs = [refund({}), refund({ jid: '10', amount: 5, category: '', payee: 'Target', budgetId: '', budget: '' })];
    const v = (path: string, rows: ReturnType<typeof entry>[]) => netted(path, range, rows, rs).map(x => [x.name, x.v]);
    expect(v('/insight/expense/total', [entry('USD', 200)])).toEqual([['USD', 165]]);
    expect(v('/insight/income/total', [entry('USD', 1035)])).toEqual([['USD', 1000]]);
    expect(v('/insight/expense/category', [entry('Shopping', 80), entry('Food', 50)])).toEqual([['Shopping', 50], ['Food', 50]]);
    expect(v('/insight/income/category', [entry('Shopping', 30)])).toEqual([]);
    expect(v('/insight/expense/no-category', [entry('USD', 20)])).toEqual([['USD', 15]]);
    expect(v('/insight/expense/budget', [entry('Fun', 100)])).toEqual([['Fun', 70]]);
    expect(v('/insight/expense/no-budget', [entry('USD', 40)])).toEqual([['USD', 35]]);
    // (more came back from Target than was spent there: below zero, so the rows still add up to the total)
    expect(v('/insight/expense/expense', [entry('Amazon', 90), entry('Target', 3)])).toEqual([['Amazon', 60], ['Target', -2]]);
  });
  it('only counts refunds in the range, and says so when more came back than was spent', () => {
    expect(netted('/insight/expense/total', range, [entry('USD', 10)], [refund({ date: '2026-09-30' })])[0].v).toBe(10);
    expect(netted('/insight/expense/total', range, [entry('USD', 10)], [refund({})])[0].v).toBe(-20);
    expect(netted('/insight/expense/category', range, [], [refund({})]).map(x => [x.name, x.v])).toEqual([['Shopping', -30]]);
  });
  it('takes a refund of an unknown purchase off what has no budget', () => {
    expect(netted('/insight/expense/no-budget', range, [entry('USD', 40)], [refund({ known: false, budgetId: '', budget: '' })])[0].v).toBe(10);
  });
  it('leaves a refund of a left-out one-off out of spending, and still off income', () => {
    expect(netted('/insight/expense/total', range, [entry('USD', 200)], [refund({ back: true })])[0].v).toBe(200);
    expect(netted('/insight/income/total', range, [entry('USD', 230)], [refund({ back: true })])[0].v).toBe(200);
  });
  it('doesn’t say what a budget spent when it can’t tell which budget a refund is for', () => {
    const rs = [refund({ budgetId: '', budget: '', known: false, lost: true })];
    expect(() => netted('/insight/expense/budget', range, [], rs)).toThrow(); expect(() => netted('/insight/expense/no-budget', range, [entry('USD', 40)], rs)).toThrow();
    expect(netted('/insight/expense/total', range, [entry('USD', 100)], rs)[0].v).toBe(70);      // (the total doesn't need it)
  });
});

describe('refund form', () => {
  it('fills an income form from the purchase', () => {
    const f: TxForm = { id: '5', type: 'withdrawal', date: '2026-10-02', title: '', main: '3', src: '3', dst: '', rules: false,
      splits: [{ ...blankSplit(), jid: '77', description: 'Amazon order', amount: '42.10', counter: 'Amazon', category: 'Shopping', budget: '2', tags: 'gift, refund' }] };
    const r = refundForm(f, '2026-10-20');
    expect(r).toMatchObject({ id: '', type: 'deposit', date: '2026-10-20', main: '3', refundOf: { jid: '77' } });
    expect(r.splits).toHaveLength(1);
    expect(r.splits[0]).toMatchObject({ description: 'Refund: Amazon order', amount: '42.10', counter: 'Amazon', category: 'Shopping', tags: 'gift, Refund', jid: '' });
  });
});

describe('an insight answer in two currencies', () => {
  it('is one row for each name, in the main currency', () => {
    FX.primary = 'USD'; FX.rates.EUR = { r: '0.5', at: Date.now(), src: 'test' };
    const row = (id: string, difference: string, currency_code: string) => ({ id, name: 'Cat ' + id, difference, difference_float: +difference, currency_code });
    const out = perRow([row('1', '-30.00', 'USD'), row('2', '-5.00', 'USD'), row('1', '-10.00', 'EUR')]);
    expect(out.map(x => [x.name, +x.difference!, x.currency_code])).toEqual([['Cat 1', -50, 'USD'], ['Cat 2', -5, 'USD']]);
    delete FX.rates.EUR;
  });
});

describe('a payment with its amount noted in a second currency', () => {
  it('is counted once, and real spending in that currency stays', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('dispatchEvent', () => true);
    const split = { type: 'withdrawal', date: '2026-03-04', amount: '40.00', currency_code: 'USD', foreign_amount: '900.00', foreign_currency_code: 'EUR', category_name: 'Cat 1', transaction_journal_id: '1' };
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify({ data: [{ id: '1', attributes: { transactions: [split] } }], meta: { pagination: { total_pages: 1 } } }), { status: 200 })));
    const row = (id: string, difference: string, currency_code: string) => ({ id, name: 'Cat ' + id, difference, difference_float: +difference, currency_code });
    const range = { start: '2026-03-01', end: '2026-03-31' };
    const out = await once('/insight/expense/category', range, [row('1', '-40.00', 'USD'), row('1', '-900.00', 'EUR'), row('2', '-5.00', 'EUR')]);
    expect(out.map(x => [x.id, +x.difference!, x.currency_code])).toEqual([['1', -40, 'USD'], ['2', -5, 'EUR']]);
    vi.unstubAllGlobals();
  });
});
