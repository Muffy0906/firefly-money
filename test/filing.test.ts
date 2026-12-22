import { beforeEach, describe, expect, it } from 'vitest';
import { Filer, Past, type RawGroup, askKey, other, readFiling, words } from '../app/src/core/filing';
import { FakeFirefly } from './fakefirefly';

let f: FakeFirefly;
beforeEach(() => { f = new FakeFirefly(); });
const habit = (g: RawGroup) => new Past(f.tx.filter(x => x !== g)).habit(g);

describe('names', () => {
  it('leaves out store numbers, codes and what banks add', () => {
    expect(words('SQ *BEAN THERE #12')).toEqual(['BEAN', 'THERE']);
    expect(words('AMZN Mktp US*RT4Y12')).toEqual(['AMZN', 'MKTP', 'US']);
    expect(words('H-E-B 455')).toEqual(['HEB']);
    expect(words('Café Müller 7')).toEqual(['CAFÉ', 'MÜLLER']);
    expect(words('#123')).toEqual([]);
  });
  it('knows which names stand for anyone', () => {
    const o = (name: string | null) => other({ transaction_journal_id: '1', type: 'withdrawal', destination_id: '1', destination_name: name }).anyone;
    expect(['(cash account)', 'Venmo', 'PayPal', 'Check 1021', null].map(o)).toEqual([true, true, true, false, true]);
    expect(o('Cash & Carry')).toBe(false);
  });
  it('asks about branches of one shop together, and about cash by what it was for', () => {
    const key = (name: string, description = name) => askKey({ transaction_journal_id: '1', type: 'withdrawal', destination_id: '9', destination_name: name, description });
    expect(key('WAL-MART #2460')).toBe(key('Wal-Mart 1021 Austin TX'));
    expect(key('Venmo', 'Rent December')).not.toBe(key('Venmo', 'Pizza night'));
    expect(key('#123')).toBe('withdrawal:#9');
  });
});

describe('the habit', () => {
  it('needs the last three of a payee to agree', () => {
    f.add('Bean There', 'Dining', 5); f.add('Bean There', 'Dining', 4);
    const g = f.add('Bean There', null, 0); expect(habit(g)).toBeNull();      // only two so far
    f.add('Bean There', 'Dining', 3); expect(habit(g)).toEqual({ cat: 'Dining', bud: '' });
    f.add('Bean There', 'Gifts', 2); expect(habit(g)).toBeNull();              // the latest one went elsewhere
    f.add('Bean There', 'Gifts', 1); f.add('Bean There', 'Gifts', 1); expect(habit(g)?.cat).toBe('Gifts');      // a new habit
  });
  it('reads the last three by date, whatever order they come in', () => {
    f.add('Bean There', 'Gifts', 9); f.add('Bean There', 'Dining', 1); f.add('Bean There', 'Dining', 3); f.add('Bean There', 'Dining', 2);
    expect(habit(f.add('Bean There', null, 0))?.cat).toBe('Dining');
  });
  it('takes branches with another number together, and names that only start alike when they all agree', () => {
    f.add('FUEL STOP #1', 'Gas', 4); f.add('FUEL STOP #2', 'Gas', 3); f.add('FUEL STOP #3', 'Gas', 2);
    expect(habit(f.add('FUEL STOP #4', null, 0))?.cat).toBe('Gas');
    f.add('CORNER MARKET EAST', 'Groceries', 4); f.add('CORNER MARKET WEST', 'Groceries', 3); f.add('CORNER MARKET NORTH', 'Groceries', 2);
    const g = f.add('CORNER MARKET SOUTH', null, 0); expect(habit(g)?.cat).toBe('Groceries');
    f.add('CORNER MARKET CAFE', 'Dining', 9); expect(habit(g)).toBeNull();
  });
  it('always asks about a store whose purchases you split, and its other branches', () => {
    for (const d of [5, 4, 3]) f.add('WAL-MART #1', 'Groceries', d);
    expect(habit(f.add('WAL-MART #1', null, 0))?.cat).toBe('Groceries');
    f.add('WAL-MART #2', ['Groceries', 'Household'], 90);
    expect(habit(f.add('WAL-MART #1', null, 0))).toBeNull();
  });
  it('counts a split into one category as one purchase, and ignores one that isn’t finished', () => {
    f.add('Bean There', ['Dining', 'Dining', 'Dining'], 3); const g = f.add('Bean There', null, 0); expect(habit(g)).toBeNull();
    f.add('Bean There', 'Dining', 2); f.add('Bean There', 'Dining', 2); expect(habit(g)?.cat).toBe('Dining');
    f.add('Bean There', [null, 'Gifts'] as string[], 1); expect(habit(g)?.cat).toBe('Dining');
  });
  it('leaves cash, person-to-person payments, splits, transfers and filled-in ones alone', () => {
    for (const p of ['Venmo', 'Bean There']) for (const d of [5, 4, 3]) f.add(p, 'Dining', d);
    expect(habit(f.add('Venmo', null, 0))).toBeNull();
    expect(habit(f.add('Bean There', [null, null] as unknown as string[], 0))).toBeNull();
    expect(habit(f.add('Bean There', null, 0, { type: 'transfer' }))).toBeNull();
    expect(habit(f.add('Bean There', 'Gifts', 0))).toBeNull();
  });
  it('keeps money in and money out apart', () => {
    for (const d of [5, 4, 3]) f.add('Online Store', 'Shopping', d);
    expect(habit(f.add('x', null, 0, { type: 'deposit', source_name: 'Online Store', source_id: '1000' }))).toBeNull();
    for (const d of [5, 4, 3]) f.add('x', 'Salary', d, { type: 'deposit', source_name: 'Employer', source_id: '7' });
    expect(habit(f.add('x', null, 0, { type: 'deposit', source_name: 'Employer', source_id: '7' }))?.cat).toBe('Salary');
  });
  it('adds the budget only when the same three share it and there is none yet', () => {
    for (const d of [5, 4, 3]) f.add('Bean There', 'Dining', d, { budget_id: '4' });
    expect(habit(f.add('Bean There', null, 0))).toEqual({ cat: 'Dining', bud: '4' });
    expect(habit(f.add('Bean There', null, 0, { budget_id: '9' }))).toEqual({ cat: 'Dining', bud: '' });
    f.add('Bean There', 'Dining', 1); expect(habit(f.add('Bean There', null, 0))).toEqual({ cat: 'Dining', bud: '' });
  });
});

describe('what it offers when it asks', () => {
  it('puts this payee first, then similar names, then what you use most', () => {
    for (const d of [9, 8, 7, 6]) f.add('Green Grocer', 'Groceries', d);
    f.add('Taco Stand', 'Dining', 5); f.add('Taco Truck', 'Travel', 4); f.add('Taco Truck', 'Travel', 3);
    const p = new Past(f.tx), t = f.add('Taco Stand', null, 0).attributes.transactions[0];
    const offers = (x: typeof t, n = 3) => p.suggest(x, n).map(o => o.cat + (o.seen ? '' : '?'));      // ?: only one you use a lot
    expect(offers(t)).toEqual(['Dining', 'Travel', 'Groceries?']);
    expect(offers(f.add('Somewhere New', null, 0).attributes.transactions[0], 2)).toEqual(['Groceries?', 'Travel?']);
  });
  it('knows the budget that usually goes with a category', () => {
    f.add('Taco Stand', 'Dining', 5, { budget_id: '1' }); f.add('Bean There', 'Dining', 4, { budget_id: '2' }); f.add('Bean There', 'Dining', 3, { budget_id: '2' });
    const p = new Past(f.tx), t = (n: string) => f.add(n, null, 0).attributes.transactions[0];
    expect([p.budgetFor(t('Taco Stand'), 'Dining'), p.budgetFor(t('New place'), 'Dining'), p.budgetFor(t('New place'), 'Gas')]).toEqual(['1', '2', '']);
  });
});

describe('filing', () => {
  const three = (name = 'Bean There', cat = 'Dining') => { for (const d of [9, 8, 7]) f.add(name, cat, d); };
  const filer = () => new Filer(f.send, () => f.now);
  const later = (min: number) => { f.now += min * 60000; };
  const added = (name: string, cat: string | string[] | null = null) => f.add(name, cat, 0, { created: new Date(f.now).toISOString() });
  it('does nothing until it is switched on, then only looks at what comes in after that', async () => {
    three(); const old = f.add('Bean There', null, 1), a = filer();
    expect((await a.run()).filed).toBe(0); expect(f.prefs.size).toBe(0);
    await a.handle({ on: true }); later(5);
    const g = added('Bean There'), ask = added('Somewhere New'); later(5);
    expect((await a.run()).filed).toBe(1);
    expect([f.cat(old), f.cat(g), f.cat(ask)]).toEqual([[null], ['Dining'], [null]]);
    expect(f.filing().log).toEqual([{ g: g.id, j: g.id + '0', c: 'Dining', b: '', t: Math.floor(f.now / 1000) }]);
  });
  it('looks at each one once: one you empty again by hand stays empty', async () => {
    three(); const a = filer(); await a.setOn(true); later(5); const g = added('Bean There', 'Gifts'); later(5); await a.run();
    g.attributes.transactions[0].category_name = null; later(20);
    expect((await a.run()).filed).toBe(0); expect(f.cat(g)).toEqual([null]);
  });
  it('waits for ones that only just came in, and gets them the next time', async () => {
    three(); const a = filer(); await a.setOn(true); later(5); const g = added('Bean There'); later(1);
    expect((await a.run(120000)).filed).toBe(0); later(5);
    expect((await a.run(120000)).filed).toBe(1); expect(f.cat(g)).toEqual(['Dining']);
  });
  it('asks Firefly for little when nothing came in', async () => {
    three(); const a = filer(); await a.setOn(true); later(15); f.calls = []; await a.run();
    expect(f.calls).toEqual(['GET /preferences/money_filing', 'GET /search/transactions']);
  });
  it('writes the list before it changes anything, so nothing is filed unseen', async () => {
    three(); const a = filer(); await a.setOn(true); later(5); added('Bean There'); later(5);
    f.refuse = (m, p) => m === 'PUT' && p === '/preferences/money_filing' ? 500 : undefined;
    await expect(a.run()).rejects.toThrow('Firefly answered 500');
    expect(f.tx.every(g => g.id < '4' || f.cat(g)[0] === null)).toBe(true);
    f.refuse = () => undefined; expect((await a.run()).filed).toBe(1);
  });
  it('takes one off the list again when Firefly refuses it, and files the rest', async () => {
    three(); const a = filer(); await a.setOn(true); later(5); const bad = added('Bean There'), good = added('Bean There'); later(5);
    f.refuse = (m, p) => m === 'PUT' && p === '/transactions/' + bad.id ? 422 : undefined;
    expect((await a.run()).filed).toBe(1); expect(f.filing().log.map((e: { g: string }) => e.g)).toEqual([good.id]);
  });
  it('stops when Firefly goes down, and starts where it was', async () => {
    three(); const a = filer(); await a.setOn(true); later(5); const g = added('Bean There'); later(5);
    f.refuse = (m, p) => m === 'PUT' && p.startsWith('/transactions/') ? 503 : undefined;
    await expect(a.run()).rejects.toThrow('503'); expect(f.filing().log).toEqual([]);
    f.refuse = () => undefined; expect((await a.run()).filed).toBe(1); expect(f.cat(g)).toEqual(['Dining']);
  });
  it('never touches a split, even one that shows up as a single part in the search', async () => {
    three(); const a = filer(); await a.setOn(true); later(5); const g = added('Bean There', ['Gifts', null] as string[]); later(5);
    expect((await a.run()).filed).toBe(0); expect(f.cat(g)).toEqual(['Gifts', null]);
  });
  it('files what To do sends, with the category shown there, but never over one that is filled in', async () => {
    const a = filer(), g = added('Bean There'), had = added('Bean There', 'Gifts'), item = (x: typeof g) => ({ g: x.id, j: x.id + '0', c: 'Coffee', b: '4' });
    const r = await a.handle({ file: [item(g), item(had)] }) as { filed?: number };
    expect(r.filed).toBe(1); expect([f.cat(g), f.cat(had)]).toEqual([['Coffee'], ['Gifts']]);
    expect(g.attributes.transactions[0].budget_id).toBe('4');
  });
  it('undo empties what was filled in and never files it again', async () => {
    three(); const a = filer(); await a.setOn(true); later(5); const g = added('Bean There'), h = added('Bean There'); later(5); await a.run();
    g.attributes.transactions[0].budget_id = '7';      // one you gave a budget yourself keeps it
    h.attributes.transactions[0].category_name = 'Gifts';      // and one you changed since stays as you left it
    const r = await a.handle({ undo: [g.id + '0', h.id + '0', '999'] }) as { undone?: number, log: unknown[], no: string[] };
    expect([r.undone, r.log, r.no.sort()]).toEqual([1, [], [g.id + '0', h.id + '0']]);
    expect([f.cat(g), g.attributes.transactions[0].budget_id, f.cat(h)]).toEqual([[null], '7', ['Gifts']]);
    f.prefs.set('money_filing', JSON.stringify({ ...f.filing(), since: '2026-12-01T00:00:00Z' }));
    expect((await filer().run()).filed).toBe(0); expect(f.cat(g)).toEqual([null]);
  });
  it('undo keeps the other parts of a transaction you have split since', async () => {
    const a = filer(), g = added('Bean There'); await a.file([{ g: g.id, j: g.id + '0', c: 'Dining', b: '' }]);
    g.attributes.transactions.push({ ...g.attributes.transactions[0], transaction_journal_id: '77', category_name: 'Gifts' });
    await a.undo([g.id + '0']); expect(f.cat(g)).toEqual([null, 'Gifts']);
  });
  it('“Looks right” clears what was shown and keeps what was filed after', async () => {
    const a = filer(), one = added('A shop'), two = added('B shop'); await a.file([{ g: one.id, j: one.id + '0', c: 'X', b: '' }]); const upto = Math.floor(f.now / 1000);
    later(1); await a.file([{ g: two.id, j: two.id + '0', c: 'X', b: '' }]);
    expect((await a.handle({ seen: upto }))!.log.map(e => e.g)).toEqual([two.id]);
  });
  it('does two requests one after the other, so neither list is lost', async () => {
    const a = filer(), one = added('A shop'), two = added('B shop');
    await Promise.all([a.file([{ g: one.id, j: one.id + '0', c: 'X', b: '' }]), a.file([{ g: two.id, j: two.id + '0', c: 'Y', b: '' }])]);
    expect(f.filing().log.map((e: { c: string }) => e.c)).toEqual(['X', 'Y']);
  });
  it('turns down anything else', () => {
    const a = filer();
    for (const b of [{}, { on: 'yes' }, { undo: [] }, { undo: ['../1'] }, { file: [{ g: '1', j: '1', c: '', b: '' }] }, { file: [{ g: '1/2', j: '1', c: 'X', b: '' }] }, { seen: 'now' }]) expect(a.handle(b as Record<string, unknown>), JSON.stringify(b)).toBeNull();
  });
  it('starts clean from a list it can’t read', () => {
    expect(readFiling('nonsense')).toEqual({ on: false, since: '', log: [], no: [] });
    expect(readFiling({ on: 1, since: 'x', log: [{ g: '1', j: 'a', c: 'X', b: '', t: 1 }, null], no: ['5', 6] })).toEqual({ on: false, since: '', log: [], no: ['5'] });
  });
});
