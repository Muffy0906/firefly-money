import { describe, expect, it } from 'vitest';
import { Invalid, NotFound, createMockApi } from '../app/src/demo/mockapi';

describe('demo API', () => {
  const now = new Date(2026, 9, 20);
  it('makes the same data on every visit', () => {
    expect(createMockApi(now)('/transactions', { limit: '500' })).toEqual(createMockApi(now)('/transactions', { limit: '500' }));
  });
  it('has thirty years of transactions, newest first, none after today', () => {
    const { data } = createMockApi(now)('/transactions', { limit: '100000' }) as any;
    const dates = data.map((g: any) => g.attributes.transactions[0].date.slice(0, 10));
    expect(dates[0] <= '2026-10-20').toBe(true);
    expect(dates.at(-1)).toBe('1996-10-01');
    expect([...dates].sort().reverse()).toEqual(dates);
    expect(data.length).toBeLessThan(20000);     // getAll stops there in the demo (Clean up reads them all)
  });
  it('gets raises, pays more rent and spends more over the years', () => {
    const api = createMockApi(now), year = (y: number, path: string) => (api(path, { start: y + '-01-01', end: y + '-12-31' }) as any)[0].difference_float;
    expect(year(2025, '/insight/income/total')).toBeGreaterThan(year(2017, '/insight/income/total') * 1.3);
    const rent = (y: number) => +(api('/transactions', { start: y + '-09-01', end: y + '-09-01', type: 'withdrawal' }) as any).data.find((g: any) => g.attributes.transactions[0].category_name === 'Rent').attributes.transactions[0].amount;
    expect(rent(2026)).toBe(2150);
    expect(rent(2017)).toBeLessThan(1700);
  });
  it('pays the car loan down', () => {
    const api = createMockApi(now), loan = (date: string) => +(api('/accounts', { date, type: 'liabilities' }) as any).data[0].attributes.current_balance;
    expect(loan('2022-01-01')).toBe(0);
    expect(loan('2022-09-30')).toBeLessThan(-24000);
    expect(loan('2026-10-20')).toBeGreaterThan(-10000);
    expect((api('/accounts/5', {}) as any).data.attributes.current_debt).toBe((-loan('2026-10-20')).toFixed(2));
  });
  it('keeps a new or changed bill, says when it is due, and refuses what Firefly would', () => {
    const api = createMockApi(now) as (...a: any[]) => any, q = { start: '2026-10-01', end: '2026-10-31' }, bill = { name: 'Water', amount_min: '20', amount_max: '30', repeat_freq: 'weekly', date: '2026-10-05', currency_code: 'EUR' };
    const { id } = api('/bills', {}, 'POST', bill).data, named = () => api('/bills', q).data.find((b: any) => b.id === id)?.attributes;
    expect(named()).toMatchObject({ name: 'Water', amount_min: '20.00', currency_code: 'EUR', pay_dates: ['2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26'] });
    api('/bills/' + id, {}, 'PUT', { amount_max: '35', repeat_freq: 'monthly', notes: 'By card' });
    expect(named()).toMatchObject({ name: 'Water', amount_max: '35.00', notes: 'By card', pay_dates: ['2026-10-05'] });
    const refused = (change: object) => { try { api('/bills/' + id, {}, 'PUT', change); } catch (e) { return Object.keys((e as Invalid).errors); } };
    expect([refused({ amount_max: '5' }), refused({ currency_code: 'XXX' }), refused({ end_date: '' }), refused({ end_date: '2026-10-01' }), refused({ end_date: '2027-10-01' })])
      .toEqual([['amount_max'], ['currency_code'], ['end_date'], ['end_date'], undefined]);
    expect(refused({ end_date: null })).toBeUndefined();      // a date it has can be taken off
    api('/bills/' + id, {}, 'DELETE');
    expect(named()).toBeUndefined(); expect(() => api('/bills/' + id, {})).toThrow(NotFound);
  });
  it('lets a piggy bank take only what its account has to spare', () => {
    const api = createMockApi(now) as (...a: any[]) => any, put = (amount: string) => api('/piggy-banks/3', {}, 'PUT', { accounts: [{ account_id: '1', current_amount: amount }] });
    expect(put('120').data.attributes.current_amount).toBe('120');
    expect(() => put('999999')).toThrow(Invalid);
  });
  it('pages lists and filters by date', () => {
    const api = createMockApi(now);
    const r = api('/transactions', { limit: '10', page: '2', start: '2026-10-01', end: '2026-10-20' }) as any;
    expect(r.data).toHaveLength(10);
    expect(r.meta.pagination.current_page).toBe(2);
    expect(r.data.every((g: any) => g.attributes.transactions[0].date >= '2026-10-01')).toBe(true);
  });
  it('category totals add up to total spending', () => {
    const api = createMockApi(now), q = { start: '2026-10-01', end: '2026-10-31' };
    const cats = (api('/insight/expense/category', q) as any[]).reduce((s, c) => s + c.difference_float, 0);
    const none = (api('/insight/expense/no-category', q) as any[]).reduce((s, c) => s + c.difference_float, 0);
    expect(cats + none).toBeCloseTo(-(api('/insight/expense/total', q) as any)[0].difference_float, 2);
  });
  it('fills this month even on its first day', () => {
    const api = createMockApi(new Date(2026, 10, 1)), q = { start: '2026-11-01', end: '2026-11-01' };
    expect((api('/insight/expense/category', q) as any[]).length).toBeGreaterThan(3);
    expect((api('/insight/income/total', q) as any)[0].difference_float).toBeGreaterThan(0);
  });
  it('works balances out from the history, so cards owe a little and the bank never goes negative', () => {
    const api = createMockApi(now), bal = (q: Record<string, string>) => (api('/accounts', q) as any).data.slice(0, 4).map((a: any) => +a.attributes.current_balance);
    expect(bal({ date: '1996-09-30' }).map((v: number) => v + 0)).toEqual([2000, 6000, 0, 0]);
    for (let d = new Date(1996, 9, 1); d <= now; d.setDate(d.getDate() + 7)) {     // weekly: thirty years of days takes a minute
      const [checking, savings, rewards, cashback] = bal({ date: d.toLocaleDateString('sv') });
      expect(checking).toBeGreaterThan(0); expect(savings).toBeGreaterThan(0);
      expect(rewards).toBeLessThanOrEqual(0.001); expect(cashback).toBeLessThanOrEqual(0.001);
    }
 }, 30000);
  it('deletes a transaction', () => {
    const api = createMockApi(now);
    expect(api('/transactions/1', {}, 'DELETE')).toBeNull();
    expect(api('/transactions/1', {})).toEqual({ data: undefined });
  });
  it('keeps what you change about a transaction, and takes out parts you leave out', () => {
    const api = createMockApi(now), one = (id: string) => (api('/transactions/' + id, {}) as any).data.attributes.transactions;
    const added = (api('/transactions', {}, 'POST', { transactions: [{ type: 'withdrawal', date: '2026-10-19', amount: '12.00', description: 'Books', source_id: '3', destination_name: 'Harbor Books' }] }) as any).data;
    expect(added.attributes.transactions[0]).toMatchObject({ category_name: null, budget_id: null, destination_name: 'Harbor Books', destination_type: 'expense' });
    const payee = added.attributes.transactions[0].destination_id;
    expect((api('/transactions', {}, 'POST', { transactions: [{ type: 'withdrawal', date: '2026-10-19', amount: '5.00', description: 'Books', source_id: '3', destination_name: 'Harbor Books' }] }) as any).data.attributes.transactions[0].destination_id).toBe(payee);
    api('/transactions/' + added.id, {}, 'PUT', { transactions: [{ transaction_journal_id: added.id, category_name: 'Books', budget_id: '2' }] });
    expect(one(added.id)[0]).toMatchObject({ category_name: 'Books', budget_name: 'Fun', amount: '12.00', destination_id: payee });
    expect((api('/categories', { limit: '500' }) as any).data.map((c: any) => c.attributes.name)).toContain('Books');
    api('/transactions/' + added.id, {}, 'PUT', { group_title: 'Two', transactions: [{ transaction_journal_id: added.id, amount: '7.00' }, { type: 'withdrawal', date: '2026-10-19', amount: '5.00', description: 'More', category_name: 'Gifts' }] });
    expect(one(added.id).map((t: any) => [t.amount, t.category_name])).toEqual([['7.00', 'Books'], ['5.00', 'Gifts']]);
    api('/transactions/' + added.id, {}, 'PUT', { transactions: [{ transaction_journal_id: added.id, category_name: '', budget_id: '0' }] });
    expect(one(added.id)).toMatchObject([{ category_name: null, budget_id: null }]);
  });
  it('finds what has no category, by day and by kind', () => {
    const api = createMockApi(now), find = (query: string) => (api('/search/transactions', { query, limit: '500' }) as any).data.map((g: any) => g.attributes.transactions[0]);
    const none = find('has_no_category:true');
    expect(none.length).toBeGreaterThan(2);
    expect(none.every((t: any) => !t.category_name)).toBe(true);
    expect(new Set(none.map((t: any) => t.type))).toEqual(new Set(['withdrawal', 'deposit', 'transfer']));
    expect(find('has_no_category:true -transaction_type:transfer').some((t: any) => t.type === 'transfer')).toBe(false);
    const day = none[2].date.slice(0, 10);
    expect(find('has_no_category:true date_before:' + day).every((t: any) => t.date.slice(0, 10) <= day)).toBe(true);
    expect(find('has_no_category:true date_after:' + day + ' date_before:' + day).length).toBeGreaterThan(0);
    expect(find('has_no_category:true created_at_after:2026-10-21')).toEqual([]);
  });
  it('keeps preferences, and answers 404 for one never saved', () => {
    const api = createMockApi(now);
    expect(() => api('/preferences/money_settings', {})).toThrow(NotFound);
    api('/preferences', {}, 'POST', { name: 'money_settings', data: { a: 1 } });
    expect((api('/preferences/money_settings', {}) as any).data.attributes.data).toEqual({ a: 1 });
  });
  it('gives balances as of a past date', () => {
    const api = createMockApi(now);
    const bal = (q: Record<string, string>) => +(api('/accounts', q) as any).data[0].attributes.current_balance;
    expect(bal({ date: '2026-10-20' })).toBeCloseTo(bal({}), 2);
    expect(bal({ date: '2026-06-01' })).not.toBeCloseTo(bal({}), 2);
  });
  it('has bills, marked paid by the charges linked to them', () => {
    const api = createMockApi(now);
    const bills = (api('/bills', { start: '2026-10-01', end: '2026-10-31' }) as any).data.map((b: any) => b.attributes);
    expect(bills.map((b: any) => b.name)).toEqual(['StreamFlix', 'Tunes Plus', 'City Power & Light', 'Car insurance', 'School Fees']);
    expect(bills[0].pay_dates).toEqual([]);      // its only due date this month is paid
    expect(bills[0].paid_dates).toHaveLength(1);
    expect(bills[3].pay_dates).toEqual([]);
    expect(bills[3].next_expected_match).toBe('2026-11-07');
    expect((api('/bills/1/transactions', {}) as any).data.length).toBeGreaterThan(3);
  });
});
