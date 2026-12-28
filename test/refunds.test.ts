import { describe, expect, it, vi } from 'vitest';
import { blankSplit, refundForm, type TxForm } from '../app/src/features/txform';
import { FX } from '../app/src/core/fx';
import { budgetsLessRefunds, netted, once, perRow, type Refund } from '../app/src/features/refunds';

const refund = (x: Partial<Refund>): Refund => ({ jid: '9', date: '2026-10-10', amount: 30, category: 'Shopping', payee: 'Amazon', budgetId: '2', budget: 'Fun', known: true, ...x });
const entry = (name: string, v: number) => ({ name, difference: v.toFixed(2), difference_float: v, currency_code: 'USD' });
const range = { start: '2026-10-01', end: '2026-10-31' };

describe('refunds come off spending', () => {
  it('nets totals, categories, payees and budgets', () => {
    const rs = [refund({}), refund({ jid: '10', amount: 5, category: '', payee: 'Target', budgetId: '', budget: '' })];
    expect(netted('/insight/expense/total', range, [entry('USD', -200)], rs)[0].difference_float).toBe(-165);
    expect(netted('/insight/income/total', range, [entry('USD', 1035)], rs)[0].difference_float).toBe(1000);
    expect(netted('/insight/expense/category', range, [entry('Shopping', -80), entry('Food', -50)], rs).map((x: { difference_float: number }) => x.difference_float)).toEqual([-50, -50]);
    expect(netted('/insight/income/category', range, [entry('Shopping', 30)], rs)[0].difference_float).toBe(0);
    expect(netted('/insight/expense/no-category', range, [entry('USD', -20)], rs)[0].difference_float).toBe(-15);
    expect(netted('/insight/expense/budget', range, [entry('Fun', -100)], rs)[0].difference_float).toBe(-70);
    expect(netted('/insight/expense/no-budget', range, [entry('USD', -40)], rs)[0].difference_float).toBe(-35);
    expect(netted('/insight/expense/expense', range, [entry('Amazon', -90), entry('Target', -3)], rs).map((x: { difference_float: number }) => x.difference_float)).toEqual([-60, -0]);
  });
  it('only counts refunds in the range, and never goes below zero', () => {
    expect(netted('/insight/expense/total', range, [entry('USD', -10)], [refund({ date: '2026-09-30' })])[0].difference_float).toBe(-10);
    expect(netted('/insight/expense/total', range, [entry('USD', -10)], [refund({})])[0].difference_float).toBe(-0);
  });
  it('leaves no-budget alone when the purchase is unknown', () => {
    expect(netted('/insight/expense/no-budget', range, [entry('USD', -40)], [refund({ known: false, budgetId: '', budget: '' })])[0].difference_float).toBe(-40);
  });
  it('takes refunds off a budget’s spending without changing the cached answer', () => {
    const b = { id: '2', attributes: { name: 'Fun', spent: [{ sum: '-100', currency_code: 'USD' }] } };
    const [out] = budgetsLessRefunds([b], [refund({})], range);
    expect(out.attributes.spent!.reduce((s, x) => s + +x.sum, 0)).toBe(-70);
    expect(b.attributes.spent).toHaveLength(1);
    expect(budgetsLessRefunds([b], [refund({ amount: 500 })], range)[0].attributes.spent!.reduce((s, x) => s + +x.sum, 0)).toBe(0);
    expect(budgetsLessRefunds([b], [refund({ date: '2026-09-30' })], range)).toEqual([b]);      // another month's
  });
  it('doesn’t say what a budget spent when it can’t tell which budget a refund is for', () => {
    const rs = [refund({ budgetId: '', budget: '', known: false, lost: true })];
    expect(() => budgetsLessRefunds([], rs, range)).toThrow(); expect(() => netted('/insight/expense/no-budget', range, [entry('USD', -40)], rs)).toThrow();
    expect(netted('/insight/expense/total', range, [entry('USD', -100)], rs)[0].difference_float).toBe(-70);      // (the total doesn't need it)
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
