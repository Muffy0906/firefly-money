import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The form itself (and the page it draws into) is not under test: only what the typed text turns into
vi.mock('../app/src/features/txform', () => ({ collectTx: vi.fn(), renderTxForm: vi.fn(), lastUsed: () => ({}) }));
vi.mock('../app/src/features/polish', () => ({ payeeFill: vi.fn() }));

import { S } from '../app/src/core/base';
import type { SplitForm, TxForm } from '../app/src/features/txform';
import { nlComplete, nlParse } from '../app/src/features/nlparse';

const acct = (id: string, name: string, role = 'defaultAsset') => ({ id, name, type: 'asset', role, active: true });
const blankSplit = (): SplitForm => ({ jid: '', description: '', amount: '', counter: '', category: '', budget: '', bill: '', tags: '', notes: '', location: '', fa: '', fc: '', orig: {} });
const form = (): TxForm => ({ id: '', type: 'withdrawal', date: '2026-10-20', title: '', main: '1', src: '1', dst: '', rules: true, splits: [blankSplit()] });

describe('quick add text', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 9, 20, 9));      // Tue 20 Oct 2026
    const own = [acct('1', 'Checking'), acct('2', 'Savings')];
    S.lists = { own, expense: [{ id: '10', name: 'Starbucks' }], revenue: [{ id: '20', name: 'Acme Payroll' }],
      categories: [{ id: '5', name: 'Groceries' }, { id: '6', name: 'Eating Out' }, { id: '7', name: 'Eat' }, { id: '8', name: 'Eating' }], budgets: [],
      bills: [],
      tags: [{ id: '1', name: 'Work' }, { id: '2', name: 'Weekend trip' }, { id: '3', name: 'Weekend' }, { id: '4', name: 'Wine' }, { id: '5', name: 'Wind' }],
      byId: Object.fromEntries(own.map(a => [a.id, a])) } as never;
    S.form = form();
  });
  afterEach(() => { vi.useRealTimers(); S.form = null; });

  it('reads an amount and a payee, matching a known payee by name', () => {
    nlParse('12.5 starbucks');
    const sp = S.form.splits[0];
    expect(sp.amount).toBe('12.50'); expect(sp.description).toBe('Starbucks'); expect(sp.counter).toBe('Starbucks');
    expect(S.form.type).toBe('withdrawal');
  });
  it('title-cases an unknown payee and takes a currency symbol off the amount', () => {
    nlParse('$8 blue bottle');
    expect(S.form.splits[0].amount).toBe('8'); expect(S.form.splits[0].description).toBe('Blue Bottle');
  });
  it('reads the date before the amount, so "sep 12" is not an amount of 12', () => {
    nlParse('30 starbucks sep 12');
    expect(S.form.date).toBe('2026-09-12'); expect(S.form.splits[0].amount).toBe('30');
  });
  it('reads a time, which is then kept over the moment of adding', () => {
    const read = (text: string) => { S.form = { ...form(), time: '09:00', autoTime: '09:00' }; nlParse(text); const f = S.form as TxForm; return [f.time, f.splits[0].amount, f.splits[0].description]; };
    expect(read('12 starbucks 3pm')).toEqual(['15:00', '12', 'Starbucks']);
    expect(read('12 starbucks at 9:15 a.m.')).toEqual(['09:15', '12', 'Starbucks']);
    expect(read('3.30 pm starbucks 4.50')).toEqual(['15:30', '4.50', 'Starbucks']);
    expect(read('starbucks 18:45 yesterday 7')).toEqual(['18:45', '7', 'Starbucks']);
    expect(read('12am starbucks 6')).toEqual(['00:00', '6', 'Starbucks']);
    expect(read('noon starbucks 6')).toEqual(['12:00', '6', 'Starbucks']);
    expect(read('starbucks 3.30')).toEqual(['09:00', '3.30', 'Starbucks']);      // money, not half past three
    nlParse('8 starbucks 9am'); expect((S.form as TxForm).autoTime).toBe('');
    nlParse('8 starbucks'); expect([S.form.time, (S.form as TxForm).autoTime]).toEqual(['09:00', '09:00']);
  });
  it('reads income words, a category with # and an account by name', () => {
    nlParse('salary 2500 savings');
    expect(S.form.type).toBe('deposit'); expect(S.form.splits[0].amount).toBe('2500'); expect(S.form.main).toBe('2'); expect(S.form.splits[0].category).toBe('Salary');
    nlParse('40 starbucks #groc');
    expect(S.form.type).toBe('withdrawal'); expect(S.form.splits[0].category).toBe('Groceries'); expect(S.form.main).toBe('1');
  });
  it('narrows the account by every word of its name that was typed, with or without "\'s"', () => {
    S.lists!.own = [acct('1', "Robin's Harbor Checking"), acct('2', "Robin's Maple"), acct('3', 'Robin Zephyr Travel Credit Card', 'ccAsset'),
      acct('4', 'Jamie Zephyr Travel Credit Card', 'ccAsset')] as never;
    for (const text of ['robin zephyr credit card', "robin's zephyr card", 'zephyr robin']) {
      S.form = form(); nlParse(text);
      expect([S.form.main, S.form.splits[0].description], text).toEqual(['3', '']);
    }
  });
  it('takes an exact category before a prefix match, and quoted names with spaces', () => {
    nlParse('9 cafe #eat');
    expect(S.form.splits[0].category).toBe('Eat');          // "Eat" is exact; "Eating Out" and "Eating" also start with it
    nlParse('9 cafe #eating');
    expect(S.form.splits[0].category).toBe('Eating');
    nlParse('9 cafe #"eating out"');
    expect(S.form.splits[0].category).toBe('Eating Out');
    expect(S.form.splits[0].description).toBe('Cafe');
    nlParse('9 cafe #Brand-new');
    expect(S.form.splits[0].category).toBe('Brand-new');    // unknown names are kept as typed
  });
  it('reads @tags: exact, unique prefix, quoted, and several at once', () => {
    nlParse('9 cafe @work');
    expect(S.form.splits[0].tags).toBe('Work');
    nlParse('9 cafe @wor @"weekend trip"');
    expect(S.form.splits[0].tags).toBe('Work, Weekend trip');
    nlParse('9 cafe @weekend');
    expect(S.form.splits[0].tags).toBe('Weekend');          // exact beats the longer "Weekend trip"
    nlParse('9 cafe @win');
    expect(S.form.splits[0].tags).toBe('win');              // "Wine" and "Wind" both fit: not guessed
    nlParse('9 cafe @new @new');
    expect(S.form.splits[0].tags).toBe('new');              // no repeats
    nlParse('9 cafe @"big night"');
    expect(S.form.splits[0].tags).toBe('big night');
    expect(S.form.splits[0].description).toBe('Cafe');
  });
  it('keeps quoted payees whole and out of the tags and category', () => {
    nlParse('12 "Shop #5 @Home" #groc @work');
    const sp = S.form.splits[0];
    expect(sp.description).toBe('Shop #5 @Home'); expect(sp.category).toBe('Groceries'); expect(sp.tags).toBe('Work');
  });
  it('makes a transfer when two accounts are named, from the one after "from"', () => {
    nlParse('transfer 100 from savings to checking');
    expect(S.form.type).toBe('transfer'); expect(S.form.src).toBe('2'); expect(S.form.dst).toBe('1'); expect(S.form.splits[0].amount).toBe('100');
  });
  it('starts again from the form as it was when the text is changed or cleared', () => {
    nlParse('12 starbucks'); nlParse('');
    const sp = S.form.splits[0];
    expect(sp.amount).toBe(''); expect(sp.description).toBe(''); expect(S.form.date).toBe('2026-10-20'); expect(S.form.nlMarks).toEqual([]);
  });
  it('takes a known payee only by whole words, or a long enough start of one', () => {
    S.lists!.expense = [{ id: '1', name: 'Elm Grove Rentals' }, { id: '2', name: 'SQ *BEAN THERE COFFEE' }, { id: '3', name: 'Starbucks' }] as never;
    const payee = (words: string) => { nlParse(words); return S.form.splits[0].description; };
    expect(payee('rent 900')).toBe('Rent');
    expect(payee('coffee 4.50')).toBe('Coffee');
    expect(payee('bean there 4.50')).toBe('SQ *BEAN THERE COFFEE');
    expect(payee('starb 4.50')).toBe('Starbucks');
    expect(payee("sam's diner 9")).toBe("Sam's Diner");
  });
  it('ignores punctuation after a word, and “bucks” after the amount', () => {
    nlParse('Pizza 4.50.');
    expect(S.form.splits[0].amount).toBe('4.50'); expect(S.form.splits[0].description).toBe('Pizza');
    nlParse('pizza 20 bucks');
    expect(S.form.splits[0].description).toBe('Pizza');
    nlParse('7 eleven 8');
    expect(S.form.splits[0].amount).toBe('8');
  });
  it('does not take a short start of a word, or one word of a loan, for an account', () => {
    const own = [acct('1', 'Checking'), acct('3', 'Cashback Card'), { ...acct('4', 'Car loan'), type: 'liability' }];
    S.lists = { ...S.lists!, own, byId: Object.fromEntries(own.map(a => [a.id, a])) } as never;
    nlParse('5 cash car wash');
    expect(S.form.main).toBe('1'); expect(S.form.type).toBe('withdrawal'); expect(S.form.splits[0].description).toBe('Cash Car Wash');
  });
  it('moves money to the one account named after “to”', () => {
    nlParse('move 200 to savings');
    expect(S.form.type).toBe('transfer'); expect(S.form.src).toBe('1'); expect(S.form.dst).toBe('2');
  });
  // [type, account or from>to, payee]
  const cards = [acct('1', 'Robin Maple Checking'), acct('2', 'Robin Maple Savings'), acct('3', 'Robin Zephyr Blue Credit Card', 'ccAsset'),
    acct('4', 'Jamie Maple Megamart Visa Credit Card', 'ccAsset'), acct('5', 'Jamie Harbor Orchard Credit Card', 'ccAsset')];
  const withCards = () => {
    S.lists = { ...S.lists!, own: cards, byId: Object.fromEntries(cards.map(a => [a.id, a])),
      expense: ['Megamart', 'Orchard', 'Corner Cafe', 'Harbor Freight', 'Zephyr Autopay'].map((name, i) => ({ id: '1' + i, name })) } as never;
  };
  const got = () => { const f = S.form; return [f.type, f.type === 'transfer' ? f.src + '>' + f.dst : f.main, f.type === 'transfer' ? '' : f.splits[0].counter]; };
  const read = (text: string) => { S.form = form(); nlParse(text); return got(); };
  it.each([
    ['robin zephyr 10 megamart', '3', 'Megamart'], ['megamart 10', '1', 'Megamart'], ['megamart 10 zephyr', '3', 'Megamart'], ['megamart visa 10 orchard', '4', 'Orchard'],
    ['megamart visa 10 megamart', '4', 'Megamart'], ['10 megamart on megamart visa', '4', 'Megamart'], ['zephyr 10 bought from megamart', '3', 'Megamart'],
    ['blue bottle 10', '1', 'Blue Bottle'], ['blue 20 lunch', '3', 'Lunch'], ['blue corner cafe 20', '3', 'Corner Cafe'], ['gift card 20', '1', 'Gift Card'],
    ['zephyr 10 harbor freight', '3', 'Harbor Freight'], ['zephyr 10 orchard bakery', '3', 'Orchard Bakery'], ['pay megamart 20', '1', 'Megamart'], ['pay rent 900', '1', 'Pay Rent'],
  ])('reads “%s” as a purchase, though a card has the shop\'s name in its own', (text, account, payee) => {
    withCards(); expect(read(text)).toEqual(['withdrawal', account, payee]);
  });
  it.each([
    ['checking zephyr 200', '1>3'], ['pay zephyr 200', '1>3'], ['pay zephyr 200 from savings', '2>3'], ['200 from checking to orchard', '1>5'], ['transfer 200 savings to megamart visa', '2>4'],
    ['checking zephyr 200 payment', '1>3'], ['checking savings 200 rainy day', '1>2'],
  ])('reads “%s” as money between accounts', (text, accounts) => { withCards(); expect(read(text)).toEqual(['transfer', accounts, '']); });
  it('does not pay a card from the card used last', () => {
    withCards(); S.form = { ...form(), main: '4', src: '4' }; nlParse('pay zephyr 200');
    expect(got()).toEqual(['transfer', '>3', '']);
  });
  it.each([
    ['10 harb', 'or Freight', 'Harbor Freight'], ['corner c', 'afe', 'Corner Cafe'], ['10 megam', 'art', 'Megamart'], ['10 megamart on jamie har', 'bor Orchard Credit Card', 'Jamie Harbor Orchard Credit Card'],
    ['10 megamart with orch', ' – Jamie Harbor Orchard Credit Card', 'Jamie Harbor Orchard Credit Card'], ['10 zeph', ' – Robin Zephyr Blue Credit Card', 'Robin Zephyr Blue Credit Card'],
  ])('offers the rest of a name after “%s”', (text, rest, name) => { withCards(); expect(nlComplete(text)).toMatchObject({ rest, name }); });
  it.each(['', '10', '10 ', '10 harb ', '10 on', '#harb', '10 megamart', '10 pizza on robin maple checking', '10 cafe', '10 friday', 'transfer', '10 zzz'])('offers nothing after “%s”', text => {
    withCards(); expect(nlComplete(text)).toBeNull();
  });
  it('offers payees only where there can be one', () => {
    withCards(); expect(nlComplete('move 10 harb', 'transfer')?.name).toBe('Jamie Harbor Orchard Credit Card');
    S.lists = { ...S.lists!, revenue: [{ id: '30', name: 'Maple Works' }] } as never;
    expect(nlComplete('10 maple', 'deposit')?.name).toBe('Maple Works');
  });
  it('reads a whole name as one, whatever is in it', () => {
    const own = [acct('1', 'Checking'), acct('2', 'Robin Checking 1234'), acct('3', 'Harbor Visa', 'ccAsset')];
    S.lists = { ...S.lists!, own, byId: Object.fromEntries(own.map(a => [a.id, a])), expense: ['Fig and Olive', 'Corner Shop #12', 'Friday Diner'].map((name, i) => ({ id: '1' + i, name })) } as never;
    const all = (text: string) => { S.form = form(); nlParse(text); const sp = S.form.splits[0]; return [S.form.type, S.form.main, sp.amount, sp.counter, sp.category, S.form.date]; };
    expect(all('10 pizza on Robin Checking 1234')).toEqual(['withdrawal', '2', '10', 'Pizza', '', '2026-10-20']);
    expect(all('fig and olive 25 harbor visa')).toEqual(['withdrawal', '3', '25', 'Fig and Olive', '', '2026-10-20']);
    expect(all('Corner Shop #12 8.50')).toEqual(['withdrawal', '1', '8.50', 'Corner Shop #12', '', '2026-10-20']);
    expect(all('friday diner 30 yesterday')).toEqual(['withdrawal', '1', '30', 'Friday Diner', '', '2026-10-19']);
  });
  it('marks the words it read, where they are in the text', () => {
    withCards();
    const marks = (text: string) => { S.form = form(); nlParse(text); return (S.form as TxForm).nlMarks!.map(m => m.kind + ':' + text.slice(m.s, m.e) + '=' + m.is); };
    expect(marks('12.50 harbor freight, on robin zephyr last monday #eat @work')).toEqual(['Amount:12.50=12.5', 'Payee:harbor freight=Harbor Freight', 'Account:robin zephyr=3', 'Date:last monday=2026-10-19', 'Category:#eat=Eat', 'Tag:@work=Work']);
    expect(marks('move 200  Robin Maple Checking to orchard')).toEqual(['Type:move=transfer', 'Amount:200=200', 'From:Robin Maple Checking=1', 'To:orchard=5']);
    expect(marks('corner 20 cafe')).toEqual(['Payee:corner=Corner Cafe', 'Amount:20=20', 'Payee:cafe=Corner Cafe']);
    expect(marks('Rs.450.00 debited from A/c XX1234 at MEGAMART on 12-Oct-26. Avl bal Rs.9,000')).toEqual(['Amount:450.00=450', 'Payee:MEGAMART=Megamart']);
  });
  it('keeps a chip one chip while Backspace takes letters off it', () => {
    const own = [acct('1', 'Checking'), acct('2', 'Robin Checking 1234'), acct('3', 'Travel Card', 'ccAsset')];
    S.lists = { ...S.lists!, own, byId: Object.fromEntries(own.map(a => [a.id, a])), expense: [{ id: '10', name: 'Corner Market' }] } as never;
    const read = (text: string) => { S.form = form(); nlParse(text); return [S.form.main, S.form.splits[0].amount, S.form.splits[0].counter, (S.form as TxForm).nlMarks!.map(m => text.slice(m.s, m.e)).join('|')]; };
    for (const name of ['Robin Checking 1234', 'Robin Checking 123', 'Robin Checking 1', 'Robin Check', 'Robin C', 'Robin']) expect(read('10 Corner Market on ' + name)).toEqual(['2', '10', 'Corner Market', '10|Corner Market|' + name]);
    for (const name of ['Travel Card', 'Travel Ca', 'Travel']) expect(read(`10 Corner Market on ${name} yesterday`)).toEqual(['3', '10', 'Corner Market', `10|Corner Market|${name}|yesterday`]);
    for (const name of ['Corner Marke', 'Corner Ma', 'Corner']) expect(read(`10 ${name} on Travel Card`)).toEqual(['3', '10', 'Corner Market', `10|${name}|Travel Card`]);
  });
  it('leaves an existing transaction alone', () => {
    S.form = { ...form(), id: '9' }; nlParse('12 starbucks');
    expect(S.form.splits[0].amount).toBe('');
  });
});
