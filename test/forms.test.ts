// Every form in the app, filled in and sent: what reaches Firefly, and what is refused before it gets there.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, S } from '../app/src/core/base';
import { $, confirm, drawer, fail, fill, freshApp, on, open, sent, startApp, stopApp, text, toastText, until, view, writes, LSget } from './support/app';
import { comingBills } from '../app/src/pages/overview';
import { isLiab, lists } from '../app/src/core/lists';
import { raw } from './support/raw';
import type { FFBill } from '../app/src/core/firefly';

vi.setConfig({ testTimeout: 30000 });      // a busy computer is slower, not broken
beforeAll(startApp, 30000); afterAll(stopApp); beforeEach(freshApp);
const saved = (msg: string) => until(() => toastText().startsWith(msg), msg);
const last = () => writes().at(-1)!;
const error = () => text(drawer().querySelector('.form-err'));
const undo = () => $('undo').querySelector<HTMLElement>('[data-act=undo]')!.click();

describe('piggy banks', () => {
  it('creates one, linked to the account ticked', async () => {
    await open('piggy'); App.piggyForm();
    await App.savePiggy(); expect(error()).toBe('Give it a name.');
    fill({ 'p-name': 'New bike', 'p-target': '0' }); await App.savePiggy(); expect(error()).toBe('Set a goal amount above zero.');
    fill({ 'p-target': '500', 'p-date': '2027-05-01' }); expect(writes()).toEqual([]);
    await App.savePiggy(); await saved('Piggy bank created');
    expect(last()).toMatchObject({ method: 'POST', path: '/piggy-banks', body: { name: 'New bike', target_amount: '500', target_date: '2027-05-01', start_date: '2026-10-20' } });
    expect(last().body.accounts).toHaveLength(1);
    await until(() => text(view()).includes('New bike'));
  });
  it('edits one, showing its history and adding up what its accounts hold', async () => {
    await open('piggy'); App.piggyForm('2');
    expect(text($('pg-sum'))).toBe('Saved across accounts: $950.00 of $2,400.00');
    await until(() => text($('pgHistory')).includes('$200.00'));
    $('pa-on-1').checked = false; App.piggyAcct('1');       // it still holds money
    expect($('pa-on-1').checked).toBe(true); expect(error()).toContain('Everyday Checking');
    fill({ 'p-name': 'Beach trip' }); await App.savePiggy(); await saved('Piggy bank saved');
    expect(last()).toMatchObject({ method: 'PUT', path: '/piggy-banks/2', body: { name: 'Beach trip' } });
  });
  it('adds money, and refuses to take out more than is there', async () => {
    await open('piggy'); App.piggyMoney('1', 1); fill({ 'pm-amt': '50' }); await App.savePiggyMoney(); await saved('Money added');
    expect(last().body.accounts).toEqual([expect.objectContaining({ current_amount: '6250' })]);
    const n = writes().length; App.piggyMoney('1', -1); fill({ 'pm-amt': '99999' }); await App.savePiggyMoney();
    expect(error()).not.toBe(''); expect(writes()).toHaveLength(n);
  });
  it('splits an amount over its accounts', async () => {
    await open('piggy'); App.piggyMoney('2', 1); fill({ 'pm-acc': '__split', 'pm-amt': '30', 'pm-s-2': '20' }); App.piggySplit();
    expect(text($('pm-sum'))).toBe('Placed $20.00 of $30.00. $10.00 left to place.');
    fill({ 'pm-s-1': '10' }); App.piggySplit(); expect(text($('pm-sum'))).toContain('All set.');
    await App.savePiggyMoney(); await saved('Money added');
    expect(last().body.accounts.map((a: any) => a.current_amount).sort()).toEqual(['360', '620']);
  });
});

describe('what is offered while typing a new transaction', () => {
  const box = () => drawer().querySelector<HTMLInputElement>('[data-k=description]')!, list = () => drawer().querySelector<HTMLElement>('.dsugg')!;
  const rows = () => [...list().children].map(text), marked = () => text(list().querySelector('[aria-selected=true]'));
  const type = async (v: string) => { box().focus(); box().value = v; App.descType(box()); await until(() => !list().hidden, 'the list'); };
  const key = (k: string) => { const e = new KeyboardEvent('keydown', { key: k, cancelable: true }); App.descKey(e); return e.defaultPrevented; };
  const start = async () => {
    await open('overview'); on('GET /autocomplete/transactions', () => ['Zesty garden', 'Garden hose', 'garden hose', 'Garden seeds'].map((description, i) => ({ id: String(i), description })));
    App.newTx(); await new Promise(r => setTimeout(r, 400));      // the sheet puts the cursor in its first box a moment after it opens
  };
  it('lists each matching description once, and the arrows and Enter take one', async () => {
    await start(); await type('gar');
    expect(rows()).toEqual(['garden hose', 'Garden seeds', 'Zesty garden']);
    expect(key('Enter')).toBe(false);                              // none marked: Enter saves, as ever
    key('ArrowDown'); key('ArrowDown'); expect(marked()).toBe('Garden seeds'); expect(document.activeElement).toBe(box());
    expect(key('Enter')).toBe(true); expect(box().value).toBe('Garden seeds'); expect(list().hidden).toBe(true);
  });
  it('closes on Esc, a tap elsewhere and another field, and a tap takes a row', async () => {
    await start(); await type('gar');
    expect(key('Escape')).toBe(true); expect(list().hidden).toBe(true); expect(drawer().classList.contains('open')).toBe(true); expect(key('Escape')).toBe(false);
    await type('gard'); document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })); expect(list().hidden).toBe(true);
    await type('garde'); drawer().querySelector<HTMLInputElement>('[data-k=amount]')!.focus(); expect(list().hidden).toBe(true);
    await type('garden'); App.descPick(0); expect(box().value).toBe('garden hose');
  });
  it('completes a name in Describe it: Enter or Tab takes it, the next Enter saves', async () => {
    await import('../app/src/features/nlfield'); await start(); const q = () => $('nlq'), ghost = () => drawer().querySelector('.nlghost')?.textContent;
    const press = (k: string) => { const e = new KeyboardEvent('keydown', { key: k, cancelable: true }); App.nlKey(e, q()); return e.defaultPrevented; };
    const write = (v: string) => { q().focus(); q().value = v; q().setSelectionRange(v.length, v.length); App.nlParse(v); };
    write('12 corn'); expect(ghost()).toBe('er Market');
    expect(press('Tab')).toBe(true); expect(q().value).toBe('12 Corner Market '); expect(ghost()).toBeUndefined(); expect(press('Tab')).toBe(false);
    write('12 Corner Market on travel'); expect(ghost()).toBe(' Card'); expect(writes()).toEqual([]);
    press('Enter'); expect(q().value).toBe('12 Corner Market on Travel Card '); expect(writes()).toEqual([]);
    const card = S.lists!.own.find(a => a.name === 'Travel Card')!.id; expect(S.form.main).toBe(card);
    const save = vi.fn(); $<HTMLFormElement>('txForm').requestSubmit = save;      // (jsdom has none)
    press('Enter'); expect(save).toHaveBeenCalledTimes(1); expect(S.form.splits[0]).toMatchObject({ amount: '12', counter: 'Corner Market' });
  });
  it('shows what it read as chips in the text, and a chip can be changed', async () => {
    await import('../app/src/features/nlfield'); await start(); const L = S.lists!, id = (n: string) => L.own.find(a => a.name === n)!.id;
    const chip = (kind: string) => drawer().querySelector<HTMLSelectElement>(`.nlmark [aria-label="${kind}"]`)!, chips = () => [...drawer().querySelectorAll('.nlmark > span')].map(text);
    const pick = (kind: string, value: string) => { const c = chip(kind); c.value = value; expect(c.value).toBe(value); App.nlPick(c); return $('nlq').value; };
    const write = (v: string) => { $('nlq').focus(); $('nlq').value = v; App.nlParse(v); };
    write('12 corner market on travel card yesterday #food');
    expect(chips()).toEqual(['12', 'corner market', 'travel card', 'yesterday', '#food']);
    expect(chip('Account').value).toBe('acc:' + id('Travel Card')); expect(chip('Payee').value).toBe('name:Corner Market');
    expect(pick('Account', 'acc:' + id('Rewards Card'))).toBe('12 corner market on Rewards Card yesterday #food'); expect(S.form.main).toBe(id('Rewards Card'));
    expect(document.activeElement).toBe(chip('Account'));
    expect(pick('Payee', 'name:Pharmacy Plus')).toBe('12 Pharmacy Plus on Rewards Card yesterday #food'); expect(S.form.splits[0].counter).toBe('Pharmacy Plus');
    expect(pick('Date', '2026-10-03')).toBe('12 Pharmacy Plus on Rewards Card 10/3 #food'); expect(S.form.date).toBe('2026-10-03');
    expect(pick('Date', '2027-02-01')).toContain(' 2/1/2027 '); expect(S.form.date).toBe('2027-02-01');
    const cat = L.categories.find(c => /\s/.test(c.name)) || L.categories[0];
    pick('Category', 'cat:' + cat.name); expect(S.form.splits[0].category).toBe(cat.name);
    App.nlSelect(0, 2); expect([$('nlq').selectionStart, $('nlq').selectionEnd]).toEqual([0, 2]);
    write('12 corner market 3 pm'); expect(chips()).toEqual(['12', 'corner market', '3 pm']);
    expect(pick('Time', '16:30')).toBe('12 corner market 16:30'); expect([S.form.time, $('f-time').value]).toEqual(['16:30', '16:30']);
    // read as an account, but it's the shop: kept while typing goes on, and gone once the text is
    write('12 rewards'); expect(chip('Account')).toBeTruthy();
    pick('Account', 'shop:'); expect(S.form.splits[0].counter).toBe('Rewards Card issuer');
    pick('Payee', 'name:Rewards'); expect(S.form.splits[0].counter).toBe('Rewards'); write('12 rewards yesterday'); expect(S.form.splits[0].counter).toBe('Rewards');
    pick('Payee', 'acc:' + id('Rewards Card')); expect(S.form.main).toBe(id('Rewards Card')); expect($('nlq').value).toBe('12 Rewards Card yesterday');
    write(''); expect(chips()).toEqual([]); expect(S.form.nlFix).toBeUndefined();
  });
});

describe('budgets and categories', () => {
  it('creates a budget with this month’s amount, and one that refills itself', async () => {
    await open('budgets'); on('POST /budgets', () => ({ data: { id: '9' } }));
    await App.budgetForm(); await App.saveBudget(); expect(error()).toBe('Give the budget a name.');
    fill({ 'b-name': 'Garden', 'b-amount': '80', 'b-auto': 'reset' }); await App.saveBudget(); expect(error()).toContain('monthly amount');
    fill({ 'b-autoamt': '90' }); await App.saveBudget(); await saved('Budget created');
    expect(writes('/budgets')[0].body).toMatchObject({ name: 'Garden', active: true, auto_budget_type: 'reset', auto_budget_amount: '90' });
    expect(writes('/budgets/9/limits')[0].body).toMatchObject({ amount: '80', start: '2026-10-01', end: '2026-10-31' });
  });
  it('edits and deletes a budget', async () => {
    await open('budgets'); await App.budgetForm('1'); fill({ 'b-name': 'Eating', 'b-active': false }); await App.saveBudget(); await saved('Budget saved');
    expect(last()).toMatchObject({ method: 'PUT', path: '/budgets/1', body: { name: 'Eating', active: false } });
    const no = App.deleteThing('budgets', '2', 'budget'); await confirm(false); await no; expect(writes('/budgets/2')).toEqual([]);
    const yes = App.deleteThing('budgets', '2', 'budget'); expect(await confirm()).toContain('Transactions in this budget are kept'); await yes;
    expect(writes('/budgets/2')[0].method).toBe('DELETE');
  });
  it('sets, replaces and clears a limit in place', async () => {
    await open('budgets'); const box = document.createElement('input');
    S.budgetLimits = { 1: { amount: 750, parts: [{ id: '11' }] }, 2: { amount: 90, parts: [{ id: '21' }, { id: '22' }] } } as never;
    box.value = '800'; await App.setLimit('1', box); expect(last()).toMatchObject({ method: 'PUT', path: '/budgets/1/limits/11', body: { amount: '800' } });
    S.budgetLimits = { 2: { amount: 90, parts: [{ id: '21' }, { id: '22' }] } } as never; sent.length = 0;
    box.value = '100'; let p = App.setLimit('2', box); expect(await confirm()).toContain('Replace 2 amounts'); await p;
    expect(writes().map(x => x.method + ' ' + x.path)).toEqual(['DELETE /budgets/2/limits/21', 'DELETE /budgets/2/limits/22', 'POST /budgets/2/limits']);
    S.budgetLimits = { 1: { amount: 750, parts: [{ id: '11' }] } } as never; box.value = ''; await App.setLimit('1', box); expect(last()).toMatchObject({ method: 'DELETE', path: '/budgets/1/limits/11' });
  });
  it('puts the box back when a limit is refused', async () => {
    await open('budgets'); on(/POST .*limits/, () => fail(422, 'Too small')); S.budgetLimits = {} as never;
    const box = document.createElement('input'); box.value = '5'; await App.setLimit('1', box);
    expect(box.disabled).toBe(false); expect(toastText()).toContain('Too small');
  });
  it('creates and edits categories, and adds and removes tags', async () => {
    await open('categories'); await App.categoryForm(); await App.saveCategory(); expect(error()).toBe('Give the category a name.');
    fill({ 'c-name': 'Plants' }); await App.saveCategory(); await saved('Category created'); expect(writes('/categories')[0].body.name).toBe('Plants');
    await App.categoryForm('1'); fill({ 'c-name': 'Autos' }); await App.saveCategory(); expect(last()).toMatchObject({ method: 'PUT', path: '/categories/1', body: { name: 'Autos' } });
    const box = document.createElement('input'); box.value = ' holiday '; await App.addTag(box); expect(last()).toMatchObject({ path: '/tags', body: { tag: 'holiday' } });
    const p = App.deleteTag('Refund'); expect(await confirm()).toContain('Delete tag “Refund”?'); await p; expect(last()).toMatchObject({ method: 'DELETE', path: '/tags/Refund' });
  });
});

describe('accounts', () => {
  const make = async (kind: string, v: Record<string, string>) => { await open('accounts'); on('POST /accounts', () => ({ data: { id: '1' } })); await App.accountForm(null, kind); fill(v); await App.saveAccount(); };
  it('stores what a card or a loan owes as a negative balance', async () => {
    await make('card', { 'a-name': 'Blue Card', 'a-open': '120', 'a-paydate': '2026-10-05' }); await saved('Account created');
    expect(writes('/accounts')[0].body).toMatchObject({ type: 'asset', account_role: 'ccAsset', opening_balance: '-120', monthly_payment_date: '2026-10-05' });
    freshApp();
    await make('liability', { 'a-name': 'Boat loan', 'a-open': '900', 'a-pamt': '75', 'a-pday': '12' }); await saved('Account created');
    expect(writes('/accounts')[0].body).toMatchObject({ type: 'liability', liability_direction: 'debit', opening_balance: '-900' });
    expect(writes('/accounts')[0].body.notes).toContain('75');
  });
  it('refuses a missing name, a bad website and an impossible due day', async () => {
    await make('asset', {}); expect(error()).toBe('Give the account a name.');
    await make('asset', { 'a-name': 'Pocket', 'a-site': 'not a site' }); expect(error()).toContain('walmart.com');
    await make('liability', { 'a-name': 'Loan', 'a-pday': '40' }); expect(error()).toContain('between 1 and 31');
    expect(writes()).toEqual([]);
  });
  it('edits one without touching its type, and deletes one after asking', async () => {
    await open('account/1'); await App.accountForm('1', 'asset'); fill({ 'a-name': 'Daily', 'a-networth': false }); await App.saveAccount(); await saved('Account saved');
    const put = writes('/accounts/1')[0]; expect(put).toMatchObject({ method: 'PUT', body: { name: 'Daily', include_net_worth: false } }); expect(put.body.type).toBeUndefined();
    const p = App.deleteAccount('1'); expect(await confirm()).toContain('delete every transaction'); await p; expect(last()).toMatchObject({ method: 'DELETE', path: '/accounts/1' });
  });
});

describe('bills', () => {
  it('creates one, and links the payee’s charges to it with a rule', async () => {
    await open('bills'); on('POST /rule-groups', () => ({ data: { id: '7' } })); on('POST /rules', () => ({ data: { id: '70' } }));
    await App.billForm('', { name: 'Tea Club', amount_min: 9, amount_max: 9, date: '2026-10-25', repeat_freq: 'monthly', payee: 'Tea Club' });
    await App.saveBill(); await saved('Bill created · past charges linked');
    expect(writes('/bills')[0].body).toMatchObject({ name: 'Tea Club', repeat_freq: 'monthly' });
    expect(writes('/rules')[0].body.actions[0]).toMatchObject({ type: 'link_to_bill', value: 'Tea Club' });
    expect(writes('/rules/70/trigger')).toHaveLength(1);
  });
  it('edits one, and refuses a highest amount under the lowest', async () => {
    await open('bills'); await App.billForm('1'); fill({ 'bl-min': '20', 'bl-max': '10' }); await App.saveBill(); expect(error()).not.toBe(''); expect(writes()).toEqual([]);
    fill({ 'bl-min': '10', 'bl-max': '20' }); await App.saveBill(); await saved('Bill saved'); expect(last()).toMatchObject({ method: 'PUT', path: '/bills/1' });
  });
  it('Record payment fills the form from the last charge, and saves nothing by itself', async () => {
    await open('bills'); await App.billPay('1');
    expect(S.form).toMatchObject({ type: 'withdrawal' }); expect(S.form.splits[0]).toMatchObject({ description: 'StreamFlix', bill: '1', amount: '15.49' });
    await App.billPayAll('1,2'); expect(S.form.splits.map((s: any) => s.bill)).toEqual(['1', '2']); expect(writes()).toEqual([]);
    await App.cardPay('3'); expect(S.form).toMatchObject({ type: 'transfer', dst: '3' }); expect(writes()).toEqual([]);
  });
  it('Record payment on an unpaid part of a loan pays the loan itself', async () => {
    await open('bills'); await lists();
    const loan = S.lists!.own.find(isLiab)!;
    S.billCache!['95'] = { name: `${loan.name} (4 of 9)`, amount_min: '40', amount_max: '40' } as never;
    on('GET /bills/95/transactions', () => ({ data: [] }));
    await App.billPay('95'); expect(S.form.splits[0].counter).toBe(loan.name);
  });
  it('lists only the next installment of a split bill as coming up', () => {
    const part = (id: string, n: number, date: string) => raw<FFBill>({ id, attributes: { name: `Sofa (part ${n}/3)`, currency_code: 'USD', amount_min: '40', amount_max: '40', pay_dates: [date] } });
    const [row] = comingBills([part('91', 1, '2026-10-25'), part('92', 2, '2026-11-25'), part('93', 3, '2026-12-25')]);
    expect(row).toMatchObject({ next: '2026-10-25', amount: 40, pay: ['91'] });
  });
  it('takes a suggested subscription, ignores one, and raises a bill whose price went up', async () => {
    await open('bills'); S.subs = [{ payee: 'Tea Club', payeeId: '900', min: 9, max: 9, next: '2026-11-01', freq: 'monthly', skip: 0, last: '2026-10-01' }] as never;
    App.subAdd(0); await until(() => $('bl-name')?.value === 'Tea Club');
    S.subs = [{ payee: 'Tea Club', payeeId: '900' }] as never; App.subIgnore(0); expect(LSget('subsHidden')).toEqual(['900']);
    undo(); expect(LSget('subsHidden')).toEqual([]);
    S.billRises = { 1: { last: 17.99 } } as never; await App.billRaise('1'); expect(writes('/bills/1')[0].body).toEqual({ amount_max: '17.99', amount_min: '17.99' });
  });
  it('takes a repeating charge off the list and out of its total, and puts it back', async () => {
    await open('bills'); await until(() => view().querySelector('.subs .round'));
    const names = () => [...view().querySelectorAll('.subs > .list .desc')].map(a => a.textContent), total = () => text(view().querySelector('.subs .mh-total')), was = names(), all = total(), first = view().querySelector<HTMLElement>('.subs .round')!, key = first.dataset.sub!;
    expect(first.getAttribute('aria-label')).toBe('Dismiss ' + was[0]); first.focus(); App.subDismiss(first);
    expect(names()).toEqual(was.slice(1)); expect(total()).not.toBe(all); expect(LSget('subsOff')).toEqual([key]); expect(text($('subsOff'))).toContain(was[0]!);
    expect(document.activeElement!.getAttribute('aria-label')).toBe('Dismiss ' + was[1]);      // the keyboard stays in the list
    // The forecast and the bills don't change: it is only this list that leaves it out
    expect(LSget('subsHidden') || []).toEqual([]); expect(writes()).toEqual([]);
    undo(); expect(names()).toEqual(was); expect(total()).toBe(all); expect($('subsOff')).toBeNull();
    App.subDismiss(first); App.subBack($('subsOff').querySelector('.btn')!); expect(names()).toEqual(was); expect(LSget('subsOff')).toEqual([]); expect(toastText()).toBe(was[0] + ' is back on the list');
    for (let b; (b = view().querySelector<HTMLElement>('.subs .round'));) App.subDismiss(b);
    expect(text(view().querySelector('.subs'))).toContain('You dismissed all of them.'); expect($('subsOff').querySelectorAll('.row')).toHaveLength(was.length);
  });
  it('switches between the list and the calendar', async () => {
    await open('bills?view=calendar'); expect(view().querySelector('.bcal')).toBeTruthy(); expect(text(view())).toContain('Still due');
    App.billsAll(true); expect(LSget('billsAll')).toBe(true);
  });
});

describe('recurring transactions', () => {
  it('creates a monthly expense, making the payee when it is new', async () => {
    await open('bills'); on('POST /accounts', () => ({ data: { id: '500' } })); App.recurForm();
    await App.saveRecur(); expect(error()).toBe('Give it a name.');
    fill({ 'rc-title': 'Window cleaner', 'rc-amount': '25', 'rc-counter': 'Shiny Panes', 'rc-first': '2026-11-03', 'rc-freq': 'monthly', 'rc-endmode': 'count' }); App.recurEnds(); expect($('rc-count-l').hidden).toBe(false);
    await App.saveRecur(); expect(error()).toBe('Enter how many times.');
    fill({ 'rc-count': '6' }); await App.saveRecur(); await saved('Recurring transaction created');
    expect(writes('/recurrences')[0].body).toMatchObject({ type: 'withdrawal', nr_of_repetitions: 6, repetitions: [{ type: 'monthly', moment: '3', skip: 0 }], transactions: [{ amount: '25', destination_id: '500' }] });
  });
  it('keeps what was typed when the kind changes, and wants two different accounts for a transfer', async () => {
    await open('bills'); App.recurForm(); fill({ 'rc-title': 'Top up', 'rc-amount': '40' }); App.recurType('transfer'); expect($('rc-title').value).toBe('Top up');
    fill({ 'rc-src': '1', 'rc-dst': '1' }); await App.saveRecur(); expect(error()).toBe('Choose two different accounts.');
    fill({ 'rc-dst': '2' }); await App.saveRecur(); expect(last().body.transactions[0]).toMatchObject({ source_id: '1', destination_id: '2' });
    const p = App.deleteRecur('5'); await confirm(); await p; expect(last()).toMatchObject({ method: 'DELETE', path: '/recurrences/5' });
  });
});

describe('rules', () => {
  it('creates a rule, asking for every value', async () => {
    await open('rules'); App.ruleForm(); await App.saveRule(); expect(error()).toBe('Give the rule a name.');
    fill({ 'r-title': 'Tea' }); await App.saveRule(); expect(error()).toContain('Fill in a value for “Description contains”');
    App.ruleAdd('t'); App.ruleAdd('a');
    const [t1, t2] = $('r-trig').querySelectorAll<HTMLElement>('.editor-row'), [a1, a2] = $('r-act').querySelectorAll<HTMLElement>('.editor-row');
    const set = (r: HTMLElement, type: string, v?: string) => { const s = r.querySelector<HTMLSelectElement>('[data-f=type]')!; s.value = type; App.ruleRowType(s); if (v) r.querySelector<HTMLInputElement>('[data-f=value]')!.value = v; };
    set(t1, 'description_contains', 'tea'); set(t2, 'has_no_category'); set(a1, 'set_category', 'Dining'); set(a2, 'clear_budget');
    await App.saveRule(); await saved('Rule saved');
    expect(last()).toMatchObject({ method: 'POST', path: '/rules' }); expect(last().body.triggers.map((x: any) => [x.type, x.value])).toEqual([['description_contains', 'tea'], ['has_no_category', 'true']]);
  });
  it('sends back what the form has no field for', async () => {
    const at = { title: 'Tea', rule_group_id: '1', trigger: 'manual-activation', strict: true, active: true, stop_processing: false,
      triggers: [{ type: 'description_contains', value: 'tea', active: true, stop_processing: true, prohibited: false }, { type: 'amount_more', value: '5', active: false, stop_processing: false, prohibited: false }],
      actions: [{ type: 'set_category', value: 'Dining', active: false, stop_processing: true }, { type: 'add_tag', value: 'tea', active: true, stop_processing: false }] };
    await open('rules'); S.rules = { 1: at }; App.ruleForm('1');
    await App.saveRule(); await saved('Rule saved'); expect(last().body).toMatchObject(at);
  });
  it('turns one off, and puts the switch back when Firefly refuses', async () => {
    await open('rules'); await App.toggleRule('2', false); expect(last()).toMatchObject({ method: 'PUT', path: '/rules/2', body: { active: false } });
    on('PUT /rules/3', () => fail(500)); const box = view().querySelector<HTMLInputElement>('input[data-onchange*="toggleRule(\'3\'"]')!; box.checked = false;
    await App.toggleRule('3', false); expect(box.checked).toBe(true); expect(toastText()).not.toBe('Rule turned off');
  });
  it('previews and runs a rule over the dates picked', async () => {
    await open('rules'); on('GET /rules/2/test', () => ({ data: [] })); App.runRules('rule', '2'); await App.previewRules(); expect(text($('rr-out'))).toContain('0 matching transactions');
    const p = App.applyRules(); await confirm(); await p; expect(last()).toMatchObject({ method: 'POST', path: '/rules/2/trigger', q: { start: '2026-10-01' } });
  });
  it('creates, edits and deletes groups, and deletes a rule', async () => {
    await open('rules'); App.groupForm(); await App.saveGroup(); expect(error()).toBe('Give the group a name.'); fill({ 'g-title': 'Home' }); await App.saveGroup(); expect(last()).toMatchObject({ method: 'POST', path: '/rule-groups', body: { title: 'Home' } });
    App.groupForm('2'); expect($('g-title').value).toBe('Merchants'); await App.saveGroup(); expect(last()).toMatchObject({ method: 'PUT', path: '/rule-groups/2' });
    let p = App.deleteGroup('2'); expect(await confirm()).toMatch(/Its \d+ rules will be deleted too/); await p; expect(last()).toMatchObject({ method: 'DELETE', path: '/rule-groups/2' });
    p = App.deleteRule('1'); await confirm(); await p; expect(last()).toMatchObject({ method: 'DELETE', path: '/rules/1' });
  });
});

describe('reconcile', () => {
  it('works out the difference as rows are ticked, and marks them', async () => {
    await open('reconcile/3'); expect(String(S.pageHtml)).toContain('Ticked balance');     // part of the page, not filled in after it slides in
    expect($('rc-actions').querySelector<HTMLButtonElement>('.primary')!.disabled).toBe(true);
    App.recAll(true); const n = S.rec!.checked.size; expect(n).toBeGreaterThan(1); expect(text($('rc-actions'))).toContain('Mark ' + n + ' as reconciled');
    const box = view().querySelector<HTMLInputElement>('input[data-rec]')!; box.checked = false; App.recTick(box); expect(S.rec!.checked.size).toBe(n - 1);
    App.recAll(false); box.checked = true; App.recTick(box);
    $('rc-bal').value = '1'; App.recCalc(); expect(text($('rc-kpis'))).toContain('Difference'); expect(S.rec!.diff).not.toBe(0);
    const p = App.recFinish(); expect(await confirm()).toContain('isn’t zero'); await p; await saved('1 transaction reconciled'); expect(last().body.transactions[0].reconciled).toBe(true);
  });
  it('offers an adjustment for what is left over', async () => {
    await open('reconcile/1'); $('rc-bal').value = '0'; App.recCalc(); const d = S.rec!.diff!; expect(d).toBeLessThan(0);
    // Firefly's own type for it, with the account on one side only, so it is neither spending nor income
    const p = App.recAdjust(); expect(await confirm()).toContain('doesn’t count as spending or income'); await p; await saved('Adjustment added');
    expect(last()).toMatchObject({ method: 'POST', path: '/transactions', body: { transactions: [{ type: 'reconciliation', amount: String(Math.abs(d)), date: S.rec!.end, reconciled: true, source_id: '1' }] } });
    expect(last().body.transactions[0].destination_id).toBeUndefined();
  });
});

describe('clean up', () => {
  it('deletes only what was ticked', async () => {
    await open('cleanup'); const form = view().querySelector<HTMLFormElement>('.cleanup form')!, boxes = [...form.querySelectorAll<HTMLInputElement>('input[name=id]')];
    expect(boxes.length).toBeGreaterThan(0); App.cleanupAll(form.querySelector('.panel-head button')!); expect(boxes.every(b => b.checked)).toBe(true);
    boxes.forEach((b, i) => { b.checked = !i; }); App.cleanupCount(boxes[0]); expect(text(form.querySelector(':scope > .btn'))).toBe('Delete 1 selected');
    boxes.forEach(b => { b.checked = true; }); App.cleanupCount(boxes[0]); expect(text(form.querySelector('.panel-head button'))).toBe('Select none'); boxes.forEach((b, i) => { b.checked = !i; }); App.cleanupCount(boxes[0]);
    const p = App.cleanupDelete(form); await confirm(); await p; expect(writes().map(x => x.method + ' ' + x.path)).toEqual(['DELETE /' + (/payees|sources/.test(form.dataset.kind!) ? 'accounts' : form.dataset.kind) + '/' + boxes[0].value]);
  });
});

describe('files and links on a transaction', () => {
  it('attaches, removes, links and unlinks', async () => {
    await open('transactions'); $('drawer').innerHTML = '<div id="txExtras"></div>'; await App.loadTxExtras('10', ['10']);
    expect(text($('txExtras'))).toContain('No files attached.'); expect(text($('txExtras'))).toContain('Not linked to anything.');
    const input = document.createElement('input'); Object.defineProperty(input, 'files', { value: [new File(['x'], 'receipt.txt')] }); await App.uploadAtt('10', input);
    expect(writes('/attachments')[0].body).toMatchObject({ filename: 'receipt.txt', attachable_id: '10' }); expect(writes('/attachments/1/upload')).toHaveLength(1);
    let p = App.deleteAtt('1'); await confirm(); await p; expect(last()).toMatchObject({ method: 'DELETE', path: '/attachments/1' });
    await until(() => $('lnkQ')); $('lnkQ').value = 'grocer'; await App.findLink(); expect(text($('lnkResults'))).toContain('Green Grocer');
    $('lnkType').value = '2:in'; await App.makeLink('20'); expect(writes('/transaction-links')[0].body).toEqual({ link_type_id: '2', outward_id: '20', inward_id: '10' });
    p = App.deleteLink('1'); await confirm(); await p; expect(last()).toMatchObject({ method: 'DELETE', path: '/transaction-links/1' });
  });
});
