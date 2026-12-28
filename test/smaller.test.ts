// Reports for one account, a split recurring transaction, the extra fields of transactions, accounts and budgets, and the groups and link types.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { App, S, money0 } from '../app/src/core/base';
import { getAll } from '../app/src/core/api';
import { normGroup } from '../app/src/core/feed';
import { ndomMoment } from '../app/src/features/recurring';
import { $, confirm, drawer, fill, freshApp, on, open, startApp, stopApp, text, until, view, writes, LSget } from './support/app';

beforeAll(startApp);
beforeEach(freshApp);
afterAll(stopApp);

const last = () => writes().at(-1)!;
const one = { meta: { pagination: { total_pages: 1 } } };

describe('reports for one account', () => {
  it('asks for that account’s totals and transactions only', async () => {
    await open('reports?acct=1');
    expect(text(view())).toContain('Only Everyday Checking');
    const kpi = (label: string) => text([...view().querySelectorAll('.kpi')].find(k => text(k.querySelector('.eyebrow')) === label)!.querySelector('.val'));
    const all = (await getAll('/transactions', { type: 'all', start: '2026-10-01', end: '2026-10-31' })).map(normGroup).flatMap(g => g.splits), sum = (xs: typeof all) => money0(xs.reduce((s, x) => s + x.amount, 0));
    const back = (x: typeof all[number]) => x.tags.includes('Refund'), out = all.filter(x => x.type === 'withdrawal' && x.source_id === '1'), got = all.filter(x => x.type === 'deposit' && x.destination_id === '1');
    expect(out.length).toBeGreaterThan(0); expect(got.length).toBeGreaterThan(0);
    expect(kpi('Spent')).toBe(sum([...out, ...got.filter(back).map(x => ({ ...x, amount: -x.amount }))])); expect(kpi('Earned')).toBe(sum(got.filter(x => !back(x))));
  });
});

describe('recurring transactions', () => {
  it('knows which weekday of the month a date is', () => {
    expect(ndomMoment('2026-11-10')).toBe('2,2');
    expect(ndomMoment('2026-11-29')).toBe('5,7');
  });
  it('saves every part of a split, on the same weekday each month', async () => {
    await open('bills'); on('POST /accounts', () => ({ data: { id: '500' } })); on('POST /recurrences', () => ({ data: { id: '1' } }));
    App.recurForm();
    fill({ 'rc-title': 'Rent and parking', 'rc-amount': '900', 'rc-counter': 'Landlord', 'rc-first': '2026-11-10', 'rc-freq': 'ndom' }); App.recurHint();
    expect(text($('rc-hint'))).toBe('It repeats on the second Tuesday of the month.');
    App.recurPart();
    await App.saveRecur(); expect(text(drawer().querySelector('.form-err'))).toBe('Every part needs a description.');
    const part = drawer().querySelector('.rc-part')!;
    part.querySelector<HTMLInputElement>('[data-r=description]')!.value = 'Parking'; part.querySelector<HTMLInputElement>('[data-r=amount]')!.value = '50';
    await App.saveRecur(); await until(() => writes('/recurrences').length, 'saved');
    expect(writes('/recurrences')[0].body).toMatchObject({ repetitions: [{ type: 'ndom', moment: '2,2' }], transactions: [{ amount: '900' }, { description: 'Parking', amount: '50', destination_id: '500' }] });
  });
  it('keeps the parts’ ids when their number stays, and creates the next one on request', async () => {
    const tx = (id: string, description: string, amount: string) => ({ id, description, amount, source_id: '1', destination_id: '143', destination_name: 'Landlord', tags: ['home'] });
    on('GET /recurrences', () => ({ data: [{ id: '3', type: 'recurrences', attributes: { title: 'Rent', type: 'withdrawal', first_date: '2026-01-01', active: true,
      repetitions: [{ type: 'monthly', moment: '1', occurrences: ['2026-11-01'] }], transactions: [tx('31', 'Rent', '900'), tx('32', 'Parking', '50')] } }], ...one }));
    on('PUT /recurrences/3', () => ({ data: { id: '3' } })); on('POST /recurrences/3/trigger', () => ({ data: [{ id: '1' }] }));
    await open('bills'); await until(() => S.recCache?.['3'], 'list');
    App.recurForm('3'); await App.saveRecur(); await until(() => writes('/recurrences/3').length, 'saved');
    expect(last().body.transactions.map((x: any) => x.id)).toEqual(['31', '32']);
    await until(() => !drawer().classList.contains('open'), 'closed');
    App.recurForm('3'); App.recurPartOut(drawer().querySelector<HTMLElement>('.rc-part button')!); await App.saveRecur(); await until(() => writes('/recurrences/3').length === 2, 'saved');
    expect(last().body.transactions).toEqual([expect.objectContaining({ description: 'Rent', tags: ['home'] })]);
    expect(last().body.transactions[0].id).toBeUndefined();
    await until(() => !drawer().classList.contains('open'), 'closed');
    App.recurForm('3'); const now = App.recurNow('3', '2026-11-01'); await confirm(); await now;
    expect(last()).toMatchObject({ method: 'POST', path: '/recurrences/3/trigger', q: { date: '2026-11-01' } });
  });
});

describe('time and other dates', () => {
  it('sends the time typed and the dates filled in', async () => {
    await open('transactions'); await App.newTx();
    drawer().querySelector<HTMLInputElement>('[data-k=description]')!.value = 'Lunch'; drawer().querySelector<HTMLInputElement>('[data-k=amount]')!.value = '12';
    fill({ 'f-time': '12:30' }); drawer().querySelector<HTMLInputElement>('[data-k=due_date]')!.value = '2026-11-02';
    await App.saveTx($<HTMLFormElement>('txForm')); await until(() => writes('/transactions').length, 'saved');
    const t = writes('/transactions')[0].body.transactions[0];
    expect(t).toMatchObject({ date: '2026-10-20T12:30:00', due_date: '2026-11-02' });
    expect(t.book_date).toBeUndefined();
  });
  it('fills in the time now, and saves the moment of adding unless it is changed', async () => {
    await open('transactions'); await App.newTx();
    expect($<HTMLInputElement>('f-time').value).toMatch(/^\d\d:\d\d$/);
    expect($('f-time').closest('.grid2')).toBe($('f-date').closest('.grid2'));
    drawer().querySelector<HTMLInputElement>('[data-k=description]')!.value = 'Snack'; drawer().querySelector<HTMLInputElement>('[data-k=amount]')!.value = '3';
    await App.saveTx($<HTMLFormElement>('txForm')); await until(() => writes('/transactions').length, 'saved');
    expect(writes('/transactions')[0].body.transactions[0].date).toMatch(/^2026-10-20T\d\d:\d\d:\d\d$/);
  });
});

describe('account and budget fields', () => {
  it('sends only the bank details that were changed', async () => {
    on('PUT /accounts/1', () => ({ data: { id: '1' } }));
    await open('accounts'); await App.accountForm('1', 'asset');
    fill({ 'a-iban': 'gb00 test 0000', 'a-virtual': '100', 'a-location': '10, 20', 'a-order': '2' });
    await App.saveAccount(); await until(() => writes('/accounts/1').length, 'saved');
    const b = writes('/accounts/1')[0].body;
    expect(b).toMatchObject({ iban: 'GB00TEST0000', virtual_balance: '100', latitude: 10, longitude: 20, zoom_level: 16, order: 2 });
    expect('bic' in b).toBe(false);
  });
  it('moves a budget to the place typed', async () => {
    await open('budgets'); await App.budgetForm('1'); fill({ 'b-order': '2' }); await App.saveBudget();
    await until(() => LSget('budgetOrder'), 'kept');
    expect(LSget('budgetOrder')[1]).toBe('1');
  });
});

describe('groups and link types', () => {
  it('renames a group', async () => {
    on('GET /object-groups', () => ({ data: [{ id: '4', attributes: { title: 'Home', order: 1 } }], ...one })); on('PUT /object-groups/4', () => ({ data: { id: '4' } }));
    await open('settings'); await App.manageGroups(); App.editGroup('4'); fill({ 'og-title': 'House' }); await App.saveObjectGroup();
    expect(writes('/object-groups/4')[0].body).toEqual({ title: 'House', order: 1 });
  });
  it('makes a link type', async () => {
    on('POST /link-types', () => ({ data: { id: '9' } }));
    await open('settings'); await App.manageLinks(); App.editLinkType('');
    fill({ 'lt-name': 'Swap', 'lt-outward': 'swaps', 'lt-inward': 'swaps' }); await App.saveLinkType(); expect(writes('/link-types')).toEqual([]);
    fill({ 'lt-inward': 'is swapped by' }); await App.saveLinkType();
    expect(last()).toMatchObject({ method: 'POST', path: '/link-types', body: { name: 'Swap', outward: 'swaps', inward: 'is swapped by' } });
  });
});
