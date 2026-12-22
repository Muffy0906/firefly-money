// What the To do page shows, worked out from the transactions alone (features/todo.ts)
import { beforeEach, describe, expect, it } from 'vitest';
import { Past, type RawGroup } from '../app/src/core/filing';
import { answered, bunchName, filedOf, label, newOnes, outdated, pastOf, span, todoOf } from '../app/src/features/todo';
import { FakeFirefly, type Group } from './fakefirefly';

let f: FakeFirefly;
beforeEach(() => { f = new FakeFirefly(); });
const todo = (skip?: Set<string>, no?: Set<string> | null) => todoOf(f.tx, new Past(f.tx), skip, no);
const names = (list: { name: string, items: unknown[] }[]) => list.map(b => b.name + ' ' + b.items.length);
const habit = (payee: string, cat: string) => { for (const d of [9, 8, 7]) f.add(payee, cat, d); };
const entry = (g: Group, c: string, t = 1000) => ({ g: g.id, j: g.attributes.transactions[0].transaction_journal_id, c, b: '', t });

describe('one question per payee', () => {
  it('asks once however many there are, the payee that settles the most first', () => {
    f.add('Oak Street Vet', null, 1, { amount: '90.00' }); f.add('Harbor Books', null, 2); f.add('Harbor Books', null, 5); f.add('Lakeside Bakery', null, 3);
    const { ready, asks } = todo();
    expect(ready).toEqual([]);
    expect(names(asks)).toEqual(['Harbor Books 2', 'Oak Street Vet 1', 'Lakeside Bakery 1']);
    expect(span(asks[0])).toEqual(['2026-12-17', '2026-12-20']);
  });
  it('asks about the branches of a shop together, by the name they share', () => {
    f.add('WAL-MART #2460', null, 1); f.add('WAL-MART #1021', null, 2);
    expect(todo().asks.map(b => [b.name, b.names, b.items.length])).toEqual([['WAL-MART', 2, 2]]);
  });
  it('asks about cash and payment apps by what each was for', () => {
    f.add('Venmo', null, 1, { description: 'Pizza night' }); f.add('Venmo', null, 2, { description: 'Rent December' });
    expect(names(todo().asks)).toEqual(['Pizza night 1', 'Rent December 1']);
  });
  it('keeps money in and money out apart', () => {
    f.add('Alex', null, 1); f.add('Alex', null, 2, { type: 'deposit', source_id: '77', source_name: 'Alex' });
    expect(todo().asks.map(b => b.type).sort()).toEqual(['deposit', 'withdrawal']);
  });
  it('leaves out transfers, what has a category, and the two halves of a transfer', () => {
    f.add('Own account', null, 1, { type: 'transfer' }); f.add('Books', 'Books', 1); const half = f.add('Online transfer', null, 1);
    expect(todo(new Set([half.id])).asks).toEqual([]);
  });
});

describe('ready to file', () => {
  it('puts what follows a habit aside, with where it goes', () => {
    habit('Bean There', 'Dining'); f.add('Bean There', null, 1); f.add('Bean There', null, 0); f.add('New Place', null, 0);
    const { ready, asks } = todo();
    expect(ready.map(b => [b.name, b.cat, b.items.length])).toEqual([['Bean There', 'Dining', 2]]);
    expect(names(asks)).toEqual(['New Place 1']);
  });
  it('asks instead after an Undo, and about everything when there is no list to undo from', () => {
    habit('Bean There', 'Dining'); const g = f.add('Bean There', null, 1);
    expect(names(todo(undefined, new Set([g.attributes.transactions[0].transaction_journal_id])).asks)).toEqual(['Bean There 1']);
    expect(names(todo(undefined, null).asks)).toEqual(['Bean There 1']);
  });
  it('always asks about a shop split before, and about one part of a split', () => {
    habit('Walmart', 'Groceries'); f.add('Walmart', ['Groceries', 'Shopping'], 3); f.add('Walmart', null, 1); f.add('Corner Shop', ['Gifts', null], 1);
    const { ready, asks } = todo();
    expect(ready).toEqual([]);
    expect(asks.map(b => [b.name, b.split]).sort()).toEqual([['Corner Shop', false], ['Walmart', true]]);
  });
  it('asks about one a search found, which may be part of a split it doesn’t show', () => {
    habit('Bean There', 'Dining'); const g = f.add('Bean There', null, 400);
    expect(names(todoOf([{ ...g, part: true }], new Past(f.tx)).asks)).toEqual(['Bean There 1']);
    expect(names(todoOf([g], new Past(f.tx)).ready)).toEqual(['Bean There 1']);
  });
  it('goes by the past thirteen months, as the server does', () => {
    for (const d of [420, 410, 400]) f.add('Bean There', 'Dining', d);
    f.add('Bean There', null, 0);
    expect(names(todoOf(f.tx, pastOf(f.tx, '2026-12-22')).asks)).toEqual(['Bean There 1']);
  });
});

describe('filed for you', () => {
  it('lists what still stands as it was filed, up to two weeks back', () => {
    const a = f.add('Bean There', 'Dining', 1), b = f.add('Green Grocer', 'Gifts', 1), c = f.add('Fuel Stop', 'Gas', 1);
    expect(names(filedOf(f.tx, [entry(a, 'Dining'), entry(b, 'Groceries'), entry(c, 'Gas', 10)], 500))).toEqual(['Bean There 1']);      // b was changed since, c is too old
  });
  it('notices transactions loaded before they were filed', () => {
    const g = f.add('Bean There', null, 1), old = structuredClone(f.tx); g.attributes.transactions[0].category_name = 'Dining';
    expect([outdated(old, [entry(g, 'Dining')]), outdated(f.tx, [entry(g, 'Dining')]), outdated(old, [])]).toEqual([true, false, false]);
  });
});

describe('answers', () => {
  it('fills them in, or takes them out, without touching what was loaded', () => {
    const g = f.add('Harbor Books', null, 1), other = f.add('Vet', 'Pets', 1), j = g.attributes.transactions[0].transaction_journal_id;
    const now = answered(f.tx, new Map([[j, { cat: 'Books', bud: '2' }]]));
    expect(now[0].attributes.transactions[0]).toMatchObject({ category_name: 'Books', budget_id: '2' });
    expect(g.attributes.transactions[0].category_name).toBeNull();
    expect(now[1]).toBe(other);
    expect(answered(now, new Map([[j, { cat: '', bud: '' }]]))[0].attributes.transactions[0]).toMatchObject({ category_name: null, budget_id: null });
    expect(answered(f.tx, new Map())).toBe(f.tx);
  });
});

describe('names of a bunch', () => {
  it('is what the names share, without a cut-off word or number', () => {
    expect(bunchName(['WAL-MART #2460', 'WAL-MART #1021'])).toBe('WAL-MART');
    expect(bunchName(['Target', 'Target'])).toBe('Target');
    expect(bunchName(['Trader Joe’s #12', 'Trader Joe’s'])).toBe('Trader Joe’s');
    expect(bunchName(['H&M', 'Hardware Hub'])).toBe('H&M');      // nothing in common: the latest
  });
  it('is the description when the other side is no one in particular', () => {
    const t = (destination_name: string | null, description: string) => ({ transaction_journal_id: '1', type: 'withdrawal', destination_id: '1', destination_name, description });
    expect([label(t('Venmo', 'Pizza night')), label(t('Harbor Books', 'Gift')), label(t(null, 'Cash'))]).toEqual(['Pizza night', 'Harbor Books', 'Cash']);
  });
});

describe('new, already with a category', () => {
  it('leaves out what is asked about, filed for you or added by Apple Pay, and puts amounts to check first', () => {
    const tag = (g: Group, ...tags: string[]) => { (g.attributes.transactions[0] as { tags?: string[] }).tags = tags; return g; };
    const plain = f.add('Books', 'Books', 1), ask = f.add('New Place', null, 1), filed = f.add('Bean There', 'Dining', 1);
    const pay = tag(f.add('Taco Stand', 'Dining', 1), 'Apple Pay'), check = tag(f.add('Fuel Stop', 'Gas', 1), 'Apple Pay', 'Check amount');
    expect(newOnes([plain, ask, filed, pay, check] as RawGroup[], [entry(filed, 'Dining')]).map(g => g.id)).toEqual([check.id, plain.id]);
  });
});
