// What the December 2026 review found that saved wrong data, lost it or showed it. All on made-up demo data.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, S } from '../app/src/core/base';
import { $, confirm, fail, fill, freshApp, on, open, startApp, stopApp, toastText, until, view, writes, LSget } from './support/app';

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
