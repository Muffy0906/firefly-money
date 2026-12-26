// What the December 2026 review found that saved wrong data, lost it or showed it. All on made-up demo data.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CACHE, PAGES } from '../app/src/core/api';
import { createMockApi } from '../app/src/demo/mockapi';
import { App, S } from '../app/src/core/base';
import { txRows } from '../app/src/core/feed';
import { FX } from '../app/src/core/fx';
import { LS, ceiling } from '../app/src/core/helpers';
import { isLiab, lists } from '../app/src/core/lists';
import { route } from '../app/src/core/router';
import { loanHistory } from '../app/src/pages/loans';
import { $, NOW, confirm, fail, fill, freshApp, on, open, press, sent, startApp, stopApp, text, toastText, until, view, writes, LSget } from './support/app';

vi.setConfig({ testTimeout: 30000 });
// (the real form submits through core/events.ts, which main.ts loads)
beforeAll(async () => { await startApp(); await import('../app/src/features/nlparse'); HTMLFormElement.prototype.requestSubmit = function () { void App.saveTx(this); }; }, 30000); afterAll(stopApp); beforeEach(freshApp);
const field = (k: string) => document.querySelector<HTMLInputElement>('#txForm [data-k="' + k + '"]')!;
const posted = () => writes('/transactions').filter(x => x.method === 'POST')[0]?.body.transactions[0];
const adding = async () => { await open('transactions'); await App.newTx(); await until(() => $('txForm')); };
const quick = async (words: string) => { await adding(); App.nlParse(words, true); await until(posted, 'saved'); return posted(); };

describe('quick add', () => {
  beforeEach(() => { localStorage.setItem('money.lastTx', JSON.stringify({ cat: { withdrawal: 'Dining' } })); });
  it('waits for the payee’s category before Enter saves', async () => {
    expect((await quick('green grocer 73.65')).category_name).toBe('Groceries');
  });
  it('leaves the category empty for a payee it doesn’t know', async () => {
    expect((await quick('zebra vet 73.65')).category_name || '').toBe('');
  });
  it('keeps the card that was typed', async () => {
    await adding(); App.nlParse('green grocer 73.65 rewards'); await App.payeeFill(0, 'Green Grocer');
    const card = S.lists!.own.find(a => /rewards/i.test(a.name))!;
    expect($<HTMLSelectElement>('f-main').value).toBe(card.id);
  });
  it('reads a count as a count and “got paid” as money in', async () => {
    await adding(); App.nlParse('lunch with 3 friends 45'); expect(field('amount').value).toBe('45');
    App.nlParse('got paid 500 from Alex'); expect(S.form.type).toBe('deposit');
  });
  it('reads “this friday” as this week’s and “next friday” as next week’s', async () => {   // (it’s Tuesday 20 October)
    const day = async (words: string) => { await adding(); App.nlParse('lunch 12 ' + words); return $('f-date').value; };
    expect([await day('this friday'), await day('next friday'), await day('friday')]).toEqual(['2026-10-23', '2026-10-30', '2026-10-16']);
  });
});

it('says Safe to spend can’t be worked out when a read fails', async () => {
  on(/GET \/recurrences/, () => fail(500));
  await open('');
  expect(await App.safeCard().then(String)).toContain('Can’t be worked out');
});

it('keeps a typed transaction when the sign-in has ended', async () => {
  await adding(); field('description').value = 'Zebra vet'; field('amount').value = '73.65';
  on('POST /transactions', () => new Response('{}', { status: 401, headers: { 'X-Dash-Auth': '1' } }));
  await App.saveTx($<HTMLFormElement>('txForm'));
  expect(LSget('drafts')).toHaveLength(1); expect($('login').textContent).toContain('is kept');
  await App.reopenKept!();
  expect([field('description').value, field('amount').value]).toEqual(['Zebra vet', '73.65']);
});

it('takes another device’s settings before saving its own', async () => {
  let saved = JSON.stringify({ t: 5, keys: { drafts: [{ id: 'd1' }] } });
  on(/preferences\/money_settings/, x => { if (x.method === 'PUT') saved = x.body.data; return { data: { attributes: { data: saved } } }; });
  localStorage.setItem('money.budgetAlert', '90'); localStorage.setItem('money.syncDirty', '9');
  await App.syncNow();
  expect(JSON.parse(saved).keys).toMatchObject({ drafts: [{ id: 'd1' }], budgetAlert: 90 });
});

it('asks before shrinking a quarterly budget to one month', async () => {
  await open('budgets');
  S.budgetLimits = { 1: { amount: 300, parts: [{ id: '11', amount: 900, start: '2026-10-01', end: '2026-12-31' }] } } as never;
  const box = document.createElement('input'); box.value = '350';
  const p = App.setLimit('1', box); expect(await confirm(false)).toContain('for that whole time'); await p;
  expect(writes()).toEqual([]);
});

const select = async (n: number) => {
  await open('transactions');
  const boxes = [...view().querySelectorAll<HTMLInputElement>('input[data-sel]')].slice(0, n); expect(boxes).toHaveLength(n);
  boxes.forEach(b => { b.checked = true; }); App.selChanged();
};
it('asks before a bulk edit of more than 25 rows', async () => {
  await select(26); fill({ 'bk-cat': 'Groceries' });
  const p = App.bulk('category'); expect(await confirm(false)).toContain('Change 26 transactions?'); await p;
  expect(writes()).toEqual([]);
});

it('asks before a bulk edit makes a new category, and can undo it', async () => {
  await select(2); fill({ 'bk-cat': 'Grocries' });
  let p = App.bulk('category'); expect(await confirm(false)).toContain('Grocries'); await p; expect(writes()).toEqual([]);
  p = App.bulk('category'); await confirm(); await p; const changed = writes().length;
  $('undo').querySelector<HTMLButtonElement>('[data-act=undo]')!.click();
  await until(() => toastText().startsWith('Change undone'));
  expect(writes()).toHaveLength(changed * 2);
});

it('offers nothing to clean up when recurring transactions can’t be read', async () => {
  on(/GET \/recurrences/, () => fail(500));
  location.hash = '#/cleanup'; S.pageKey = '';
  await (await import('../app/src/core/router')).route();
  await until(() => !view().querySelector('#cleanLoading'));
  expect(view().querySelector('.cleanup-list')).toBeNull();
});

it('marks amounts inside sentences while amounts are hidden', async () => {
  const p = document.createElement('p'); p.textContent = '$641 on Health';
  document.body.append(p); App.togglePrivacy();
  await until(() => p.classList.contains('hasamt'));
  const later = document.createElement('p'); later.textContent = 'Saved $20 today'; document.body.append(later);
  await until(() => later.classList.contains('hasamt'));
  later.className = 'redrawn'; await until(() => later.classList.contains('hasamt'));
  later.textContent = 'Saved'; await until(() => !later.classList.contains('hasamt'));
  App.togglePrivacy(); p.remove(); later.remove();
});

const tile = (k: string) => text(view().querySelector('#dash .w[data-w="' + k + '"]'));
const asked = (path: string) => sent.filter(x => x.path === path).map(x => x.q.start + ' ' + x.q.end);
const billOf = (id: string, name: string, more: Record<string, unknown> = {}) => ({ id, attributes: { name, amount_min: '500', amount_max: '500', currency_code: 'USD', repeat_freq: 'monthly', active: true, date: '2026-01-05', pay_dates: [], paid_dates: [], ...more } });

describe('numbers that mislead', () => {
  it('compares a month that is under way with the same days of earlier ones', async () => {
    LS.set('dash', { v: 3, order: ['trends'], hidden: [], shown: ['trends'] });
    await open(''); expect(tile('trends')).toContain('compared up to the same day');
    expect(asked('/insight/expense/category')).toContain('2026-09-01 2026-09-20');
    await open('categories'); expect(text(view())).toContain('vs Sep by day 20');
  });
  it('counts a bill in another currency, and says when it can’t', async () => {
    const fees = billOf('9', 'Boat mooring', { amount_min: '100000', amount_max: '100000', currency_code: 'INR', pay_dates: ['2026-10-28'], next_expected_match: '2026-10-28' });
    on('GET /bills', () => ({ data: [fees] }));
    await open(''); expect(tile('bills')).toContain('$1,049.98'); expect(tile('safe')).not.toContain('Leaves out');
    FX.missing.clear(); S.lists = null; freshApp(); on('GET /bills', () => ({ data: [fees] })); on(/ \/api\/fx\//, () => fail(502)); FX.rates = {};
    await open(''); expect(tile('bills')).toContain('₹1,00,000'); expect(tile('safe')).toContain('Leaves out INR');
  });
  it('works out a loan’s progress from what is still owed', async () => {
    await lists(); const L = S.lists!.own.filter(isLiab), h = await loanHistory(L), known = L.filter(l => h[l.id]?.borrowed); expect(known.length).toBeGreaterThan(0);
    known.forEach(l => { const x = h[l.id], paid = Math.max(0, x.borrowed - (l.nat || l).debt); expect(x.paid).toBeCloseTo(paid, 2); expect(x.pct).toBeCloseTo(paid / x.borrowed * 100, 5); });
  });
  it('leaves out the total of a day the list stops in', async () => {
    await open('transactions'); const gs = S.txMeta[Object.keys(S.txMeta)[0]] && Object.values(S.txMeta).map(m => m.g).slice(0, 6);
    const heads = (cut: boolean) => { const d = document.createElement('div'); d.innerHTML = String(txRows(gs, { cut })); return [...d.querySelectorAll('.dayhead')].map(x => !!x.querySelector('.num')); };
    expect(heads(false)).not.toContain(false); expect(heads(true).pop()).toBe(false); expect(heads(true).slice(0, -1)).not.toContain(false);
  });
  it('doesn’t let the rent flatten every other day of the month', async () => {
    expect([ceiling([2000, 40, 60, 55, 30, 20]), ceiling([1900, 2000, 40, 60, 55, 30, 20]), ceiling([50, 40, 60, 55, 30, 20])]).toEqual([75, 75, 0]);
    await open('transactions'); await until(() => view().querySelector('.dbars .db'));
    const days = [...view().querySelectorAll<HTMLElement>('.dbars .db')], cut = days.filter(d => d.classList.contains('cut')), v = (d: HTMLElement) => +d.style.getPropertyValue('--v');
    expect(cut.map(d => d.dataset.day)).toEqual(['2026-10-01']); expect(v(cut[0]!)).toBe(1); expect(cut[0]!.dataset.tip).toMatch(/\$2,\d{3}/);
    expect(days.filter(d => !cut.includes(d) && v(d) > .25).length).toBeGreaterThan(2);
  });
  it('counts a bill paid in two parts as one', async () => {
    const paid = (d: string) => ({ paid_dates: [{ transaction_group_id: 'g' + d, date: d, amount: '500', currency_code: 'USD' }] });
    on('GET /bills', () => ({ data: [billOf('1', 'Boat mooring (part 1/2)', paid('2026-10-02')), billOf('2', 'Boat mooring (part 2/2)', paid('2026-10-09')), billOf('3', 'Rent', { pay_dates: ['2026-10-25'] })] }));
    await open('reports'); await until(() => /\d of \d paid/.test(text(view()))); expect(text(view())).toContain('1 of 2 paid');
  });
});

describe('flows that trip you up', () => {
  it('fills in what a bill cost last time, unless that was only a part of it', async () => {
    const last = (amount: string) => on('GET /bills/1/transactions', () => ({ data: [{ id: '50', attributes: { transactions: [{ type: 'withdrawal', bill_id: '1', amount, currency_code: 'USD', source_id: '1', destination_name: 'StreamFlix', category_name: 'Fun' }] } }] }));
    await open('bills'); last('17.99'); await App.billPay('1'); expect(S.form.splits[0]).toMatchObject({ amount: '17.99', bill: '1' });
    last('5.00'); await App.billPay('1'); expect(S.form.splits[0].amount).toBe('15.49');
    expect(text(view())).toContain('Record payment'); expect(text(view())).not.toContain('Pay now');
  });
  it('offers the categories, budgets and payees a search names, above what it finds', async () => {
    await open('transactions?search=groceries'); const row = () => [...view().querySelectorAll('.saved-searches a.chip')].map(text);
    expect(row()).toEqual(['Groceries Category']);
    await open('transactions?search=grocer%20under%2050'); expect(row()).toContain('Green Grocer Payee'); expect(sent.filter(x => x.path === '/search/transactions').at(-1)!.q.query).toBe('grocer less:50');
    await open('transactions?search=category:Groceries'); expect(row()).toEqual([]);
  });
  it('starts with an account when there is none', async () => {
    on('GET /accounts', () => ({ data: [] })); LS.set('gsStart', 1);
    await open(''); expect(text(document.querySelector('#started .st-list li'))).toContain('Add your accounts');
    await App.newTx(); expect($('txForm')).toBeNull(); expect(text($('drawer'))).toContain('Add an account first');
    await App.accountForm(null, 'asset'); expect($('accForm')).not.toBeNull();
  });
  it('draws the Overview without what couldn’t be read, and says so on those cards', async () => {
    on('GET /bills', () => fail(500));
    await open(''); expect(tile('bills')).toContain('Couldn’t load this.'); expect(tile('spending')).toContain('$'); expect(tile('attention')).not.toContain('All caught up');
    // The forms still need every list, so they don't open with one missing
    expect(S.lists!.partial).toBe(true); await expect(lists()).rejects.toThrow();
  });
  it('still fails as a whole when nothing can be read', async () => {
    await open(''); CACHE.clear(); on(/GET /, () => fail(500));
    await route(); expect(text(view())).toContain('Couldn’t load this page.');
  });
});

describe('what couldn’t be read isn’t shown as $0', () => {
  const demo = createMockApi(NOW), all = (q: string) => [...view().querySelectorAll<HTMLElement>(q)];
  const kpi = (label: string) => text(all('.kpi').find(k => text(k.querySelector('.eyebrow')) === label) || null), panel = (title: string) => text(all('.panel').find(p => text(p.querySelector('h2')) === title) || null);
  // An answer that fails only for some dates
  const only = (path: string, when: (q: Record<string, string>) => boolean) => on('GET ' + path, x => when(x.q) ? fail(500) : demo(path, x.q));
  // What was read before no longer counts
  let clock = 0; const later = () => { clock += 60e3; vi.setSystemTime(+NOW + clock); S.freshAfter = +NOW + clock; CACHE.clear(); PAGES.clear(); }; beforeEach(later); afterEach(() => { S.freshAfter = 0; });
  const csv = async () => {
    let b: Blob | undefined; URL.createObjectURL = x => { b = x as Blob; return 'blob:x'; }; URL.revokeObjectURL = () => {};
    HTMLAnchorElement.prototype.click = () => {}; App.reportCsv();
    return new Promise<string>(ok => { const f = new FileReader(); f.onload = () => ok(String(f.result)); f.readAsText(b!); });
  };
  it('in a report, on its cards and in its CSV', async () => {
    on('GET /insight/expense/total', () => fail(500)); on('GET /insight/expense/tag', () => fail(500)); on('GET /accounts', x => x.q.date ? fail(500) : demo('/accounts', x.q));
    await open('reports'); expect(kpi('Earned')).toMatch(/\$\d/);
    for (const k of ['Spent', 'Net']) expect(kpi(k)).toBe(k + '—can’t be loaded right now');
    const by = (k: string) => text(document.getElementById('went-' + k)); expect(by('tag')).toContain('Couldn’t load this.'); expect(by('bycat')).toContain('Dining'); expect(by('bud')).toContain('Food');
    expect(kpi('Balance change')).toBe(''); expect(panel('Earned vs. spent')).toContain('Couldn’t load this.'); expect(panel('Account balances')).toContain('Couldn’t load this.');
    const out = await csv(); expect(out).toContain('Totals,Spent,Not loaded'); expect(out).toContain('Totals,Net,Not loaded'); expect(out).toContain('Spending by tag,Not loaded'); expect(out).toMatch(/Totals,Earned,\d/); expect(out).not.toMatch(/Spent,0\.00/);
  });
  it('in a month’s recap: nobody is a new payee, and no category is new, when the months before are missing', async () => {
    const before = (q: Record<string, string>) => q.start < '2026-10-01';
    only('/insight/expense/expense', before); only('/insight/expense/category', before); on('GET /bills', () => fail(500));
    await open('reports'); expect(panel('New payees')).toContain('Couldn’t load this.'); expect(panel('Bills')).toContain('Couldn’t load this.'); expect(text(view())).not.toMatch(/\d+ new payees?,/);
    expect(panel('Where it went')).toContain('Dining'); expect(panel('Where it went')).not.toContain('new');
  });
  it('in a comparison: there is none, and the report says so', async () => {
    only('/insight/expense/total', q => q.start < '2026-10-01');
    await open('reports?cmp=prev'); expect(kpi('Spent')).toMatch(/^Spent\$[\d,]+$/); expect(kpi('Earned')).toContain('vs $'); expect(view().querySelector('.sorry')).not.toBeNull();
  });
  it('refunds that can’t be read: what was spent isn’t known then (no Refund tag is another matter)', async () => {
    on('GET /tags/Refund/transactions', () => fail(404)); await open('budgets'); expect(kpi('Spent in budgets')).toContain('$');
    later(); on('GET /tags/Refund/transactions', () => fail(500)); await route(); expect(text(view())).toContain('Couldn’t load this page.');
  });
  it('a refund comes off the month it was made in, not off other months’ budgets', async () => {
    const back = (date: string) => ({ data: [{ id: '9001', attributes: { transactions: [{ transaction_journal_id: '9001', type: 'deposit', date, amount: '60', description: 'Refund', source_name: 'Shoe Barn', category_name: 'Shopping', tags: ['Refund'], currency_code: 'USD' }] } }] });
    on('GET /transaction-journals/9001/links', () => ({ data: [{ id: '1', attributes: { link_type_id: '2', inward_id: '9002', outward_id: '9001' } }] }));
    on('GET /transaction-journals/9002', () => ({ data: { id: '9002', attributes: { transactions: [{ transaction_journal_id: '9002', type: 'withdrawal', date: '2026-09-02', amount: '60', budget_id: '1', budget_name: 'Food', tags: [] }] } } }));
    const spent = async () => { await open(''); return tile('budgets'); };
    on('GET /tags/Refund/transactions', () => ({ data: [] })); const plain = await spent(); expect(plain).toContain('Food$170 left');
    later(); on('GET /tags/Refund/transactions', x => x.q.start <= '2026-09-10' && x.q.end >= '2026-09-10' ? back('2026-09-10') : { data: [] }); expect(await spent()).toBe(plain);
  });
  it('in Focus mode: no category is called new, or unchanged, when the time before is missing', async () => {
    const { changeRows, shareRows, sharesIn } = await import('../app/src/focus/data');
    const was = { start: '2026-09-01', end: '2026-09-20' }, now = { start: '2026-10-01', end: '2026-10-20' }, moves = async () => changeRows(await sharesIn(now, [was]), () => '', 'Before ');
    expect((await moves()).length).toBeGreaterThan(0); later(); only('/insight/expense/category', q => q.start < '2026-10-01');
    expect(await moves()).toEqual([]); expect(shareRows(await sharesIn(now, [was]), () => '').map(r => String(r.note) + r.value).join()).toMatch(/^\$[\d,]+,\$/);
  });
  it('in Budgets, Accounts, the days above Transactions and Year in Money', async () => {
    on('GET /insight/expense/no-budget', () => fail(500)); await open('budgets'); expect(kpi('Spent outside budgets')).toContain('—'); expect(kpi('Spent outside budgets')).not.toContain('$');
    on('GET /insight/expense/expense', () => fail(500)); await open('accounts?tab=expense'); expect(text(view())).toContain('Couldn’t load this.'); expect(text(view())).not.toContain('$0');
    only('/transactions', q => q.type === 'withdrawal'); await open('transactions'); await until(() => !all('.dbars').length && /Spent\$\d/.test(text($('txsum'))), 'the month without its days');
    history.replaceState(null, '', '#/year'); S.pageKey = ''; on('GET /insight/income/total', () => fail(500)); await route(); expect(text(view())).toContain('Couldn’t load this page.');
  });
});

describe('keyboard and screen readers', () => {
  const all = (q: string) => [...view().querySelectorAll<HTMLElement>(q)];
  it('keeps rows as rows: the name opens one, and each tick box says which it is', async () => {
    await open('transactions'); await until(() => all('tr[data-gid]').length > 5);
    const rows = all('tr[data-gid]'); rows.forEach(r => { expect(r.hasAttribute('role')).toBe(false); expect(r.hasAttribute('tabindex')).toBe(false); expect(r.querySelector('button.open-row')!.textContent).toBeTruthy(); });
    const says = rows.map(r => r.querySelector('input[data-sel]')!.getAttribute('aria-label')!); says.forEach(x => expect(x).toMatch(/^Select .+, \w{3} \d+$/));
    // nothing that can be pressed sits inside something else that can
    expect(view().querySelector(':is(a, button, [role=button], [role=link]) :is(a, button, input, select, [tabindex])')).toBeNull();
    await open('accounts?tab=asset'); const acct = all('tr.click a.open-row'); expect(acct.length).toBeGreaterThan(1); acct.forEach(a => expect(a.getAttribute('href')).toMatch(/^#\/account\/\d+$/));
  });
  it('puts the focus back on the row a closed drawer came from', async () => {
    await open('transactions'); await until(() => all('tr[data-gid]').length > 5);
    const row = all('tr[data-gid]')[2]; row.querySelector<HTMLElement>('.open-row')!.focus();
    await App.editTx(row.dataset.gid!); await until(() => $('txForm')); $('drawer').querySelector<HTMLElement>('input')!.focus();
    await route(); App.closeDrawer();      // the list was drawn again meanwhile
    await until(() => document.activeElement?.matches('.open-row')); expect(document.activeElement!.closest('tr')!.dataset.gid).toBe(row.dataset.gid);
  });
  it('makes the days above Transactions one Tab stop, with arrow keys between them', async () => {
    await open('transactions'); await until(() => all('.dbars .db').length);
    const days = all('.dbars .db:not(:disabled)'), stops = () => days.filter(d => d.tabIndex === 0).map(d => d.dataset.day), go = (k: string) => { press(k, document.activeElement!); return (document.activeElement as HTMLElement).dataset.day; };
    expect(stops()).toEqual(['2026-10-20']); days[days.length - 1].focus();
    expect(go('ArrowLeft')).toBe('2026-10-19'); expect(stops()).toEqual(['2026-10-19']);
    expect(go('Home')).toBe('2026-10-01'); expect(go('ArrowLeft')).toBe('2026-10-01'); expect(go('End')).toBe('2026-10-20'); expect(go('ArrowRight')).toBe('2026-10-20');
  });
  it('gives a month’s calendar one stop too: up and down go by a week', async () => {
    await open('forecast'); await until(() => all('.cc-main .hm-cell:not(.pad)').length);
    const days = all('.cc-main .hm-cell:not(.pad)'); expect(days.filter(d => d.tabIndex === 0)).toEqual([days[0]]);
    days[0].focus(); press('ArrowDown', days[0]); expect(document.activeElement).toBe(days[7]); press('ArrowUp', days[7]); expect(document.activeElement).toBe(days[0]);
  });
  it('leaves out of the Tab order what only screen readers see', async () => {
    await open('reports'); await until(() => all('.ag-card .sr-only a').length); all('.ag-card .sr-only a').forEach(a => expect(a.tabIndex).toBe(-1));
  });
});

describe('what the server tells only someone signed in', () => {
  it('links to Firefly in the menu, and says in Settings when the password is a short one', async () => {
    on('POST /api/money-session', () => null); on('GET /api/money-about', () => ({ firefly: 'https://firefly.example', shortPassword: true }));
    on('GET /api/money-devices', () => ({ devices: [{ id: 'a', name: 'Safari on iPhone', first: 1, seen: 2, exp: 3, here: true }] }));
    const link = $('ffLink'); expect(link.hidden).toBe(true); expect(link.hasAttribute('href')).toBe(false);
    $('loginPw').value = 'demo'; $('loginForm').dispatchEvent(new Event('submit', { cancelable: true }));
    await until(() => !link.hidden, 'link'); expect(link.getAttribute('href')).toBe('https://firefly.example');
    await open('settings?s=devices'); await until(() => text(view()).includes('Safari on iPhone'), 'devices'); expect(text(view())).toContain('It has fewer than 12 characters');
    S.shortPassword = false; await App.reload(); await until(() => !text(view()).includes('It has fewer than 12 characters'), 'no hint');
  });
  it('asks if Firefly is there once a minute, not every 5 seconds, when nobody touches the page', async () => {
    await open('transactions'); press('a'); const asked = () => sent.filter(x => x.method === 'HEAD').length, wait = vi.spyOn(globalThis, 'setTimeout'), next = () => wait.mock.calls.map(c => c[1]).filter(ms => ms === 5000 || ms === 60000).pop();
    let n = asked(); App.ffCheck(); await until(() => asked() > n && next(), 'asked'); expect(next()).toBe(5000);
    vi.setSystemTime(+NOW + 5 * 60e3); wait.mockClear(); n = asked(); App.ffCheck(); await until(() => asked() > n && next(), 'asked again'); expect(next()).toBe(60000);
    n = asked(); press('a'); await until(() => asked() > n, 'asked at once'); await until(() => next() === 5000, 'back to every 5 seconds'); wait.mockRestore();
  });
});
