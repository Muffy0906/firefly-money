// @vitest-environment jsdom
/* Every figure must be what its transactions come to, and the same on every page and in both layouts. The app runs on a
   made-up set of books (support/ledger.ts) with other currencies, second amounts, splits, refunds, one-offs, transfers,
   loans and a closed account, and each page's figures are compared with a plain sum of those books. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { S, money, money0 } from '../app/src/core/base';
import { CACHE, DATA, PAGES } from '../app/src/core/api';
import { loadFocus } from '../app/src/core/router';
import { ACCOUNTS, BOOKS, NOW, RATES } from './support/ledger';
import { balance, realFirefly } from './support/realfirefly';
import { fail, freshApp, on, open, startApp, stopApp, until, view } from './support/app';

vi.setConfig({ testTimeout: 60000 });
const root = document.documentElement, TODAY = NOW.slice(0, 10), cents = (v: number) => Math.round(v * 100) / 100;

/* ---------- The books, added up on their own (nothing here comes from the app) ---------- */
const usd = (v: number, code: string) => code === 'USD' ? v : cents(v / RATES[code]), curOf = (k: string) => ACCOUNTS.find(a => a.key === k)?.currency, nameOf = (k: string) => ACCOUNTS.find(a => a.key === k)?.name || k;
type Line = { on: string, type: string, from: string, to: string, v: number, cat: string, budget: string, tags: string[], back: boolean, oneOff: boolean };
const LINES: Line[] = BOOKS.flatMap(e => e.parts.map(p => {
  const code = curOf(e.type === 'deposit' ? e.to : e.from)!, back = !!p.tags?.includes('Refund'), bought = e.refunds ? BOOKS.find(x => x.id === e.refunds)!.parts[0] : p;
  // (a refund is for the budget and the tags of the purchase it is linked to)
  return { on: e.on, type: e.type, from: e.from, to: e.to, v: code !== 'USD' && p.also?.[1] === 'USD' ? p.also[0] : usd(p.amount, code), cat: p.cat || 'Uncategorized', budget: back && !e.refunds ? '' : bought.budget || '', tags: (back ? e.refunds ? bought.tags : [] : p.tags) || [], back, oneOff: !!p.tags?.includes('One-off') };
}));
const add = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) || 0) + v);
type How = { skip?: boolean, hide?: boolean };
function books(start: string, end: string, { skip, hide }: How = {}) {
  const by = { cat: new Map<string, number>(), budget: new Map<string, number>(), payee: new Map<string, number>(), tag: new Map<string, number>(), source: new Map<string, number>(), incat: new Map<string, number>() }; let spent = 0, earned = 0, moved = 0;
  for (const l of LINES) {
    if (l.on < start || l.on > end || skip && l.oneOff || hide && (l.from === 'old' || l.to === 'old')) continue;
    if (l.type === 'withdrawal' || l.back) { const v = l.back ? -l.v : l.v; spent += v; add(by.cat, l.cat, v); add(by.budget, l.budget || 'No budget', v); add(by.payee, nameOf(l.back ? l.from : l.to), v); l.tags.forEach(t => add(by.tag, t, v)); }
    else if (l.type === 'deposit') { earned += l.v; add(by.source, nameOf(l.from), l.v); add(by.incat, l.cat, l.v); }
    else moved += l.v;
  }
  return { ...by, spent: cents(spent), earned: cents(earned), moved: cents(moved), net: cents(earned - spent) };
}
const worthOn = (date: string, hide = false) => ACCOUNTS.filter(a => a.netWorth !== false && !(hide && a.closed)).reduce((s, a) => s + usd(cents(balance(a.key, date)), a.currency), 0);

/* ---------- What a page says ---------- */
const flat = (n: Element | null) => (n?.textContent || '').replace(/\s+/g, ' ').trim(), all = (q: string) => [...view().querySelectorAll<HTMLElement>(q)];
const panel = (title: string) => all('.panel').find(p => flat(p.querySelector('h2')) === title)!;
const panelOf = (caption: string) => all('table').find(t => flat(t.querySelector('caption')) === caption)!;
const kpi = (label: string) => flat(all('.stat, .kpi').find(k => flat(k.querySelector('.eyebrow')) === label)?.querySelector('.stat-v, .val, .big.num') || null);
const n = (x: string) => +x.replace(/[^\d.-]/g, '');
const got = (rows: [string, number][]) => Object.fromEntries(rows.filter(([, v]) => v));
const whole = (m: Map<string, number>) => got([...m].map(([k, v]) => [k, n(money0(v))]));
const exact = (m: Map<string, number>) => got([...m].map(([k, v]) => [k, cents(v)]));
// The names in a share chart, a table or a Focus list, each with its amount
const parts = (box: Element) => got([...box.querySelectorAll<HTMLElement>('.part')].filter(p => !/^\d+ more$/.test(flat(p.querySelector('.sub-s')))).map(p => [flat(p.querySelector('.name a')) || p.dataset.cat!, n(/-?\$[\d,]+/.exec(flat(p.querySelector('.sub-s') || p))![0])]));
const table = () => got(all('.tbl tbody tr').filter(r => r.querySelector('.desc') && r.querySelector('td.amt')).map(r => [flat(r.querySelector('a.desc, a.nm')), n(flat(r.querySelector('td.amt')).replace('—', '0'))]));
const fm = (key: string) => flat(all('.fm-num').find(e => e.dataset.k === key)?.querySelector('strong') || null);
const fmRows = () => got(all('.fm-row').filter(r => r.querySelector('.num')).map(r => [flat(r.querySelector('.name')), n(/-?\$[\d,]+$/.exec(flat(r.querySelector('.num')))![0])]));
// (a card that lists only the biggest ones)
const subset = (want: Record<string, number>, box: Element) => { const names = Object.keys(parts(box)); expect(names.length).toBeGreaterThan(4); return Object.fromEntries(names.map(k => [k, want[k]])); };

const MONTHS = [{ y: 2026, m: 11, start: '2026-12-01', end: '2026-12-31', name: 'this month' }, { y: 2026, m: 10, start: '2026-11-01', end: '2026-11-30', name: 'a month that is over' }];
const WAYS: [string, Record<string, unknown>, How][] = [['', {}, {}], [' with one-offs left out', { skipOneOffs: true }, { skip: true }], [' with closed accounts left out', { hideInactive: true }, { hide: true }]];
const go = async (hash: string, m = MONTHS[0]) => { S.y = m.y; S.m = m.m; await open(hash); };

beforeAll(async () => { await startApp(); vi.stubGlobal('matchMedia', (q: string) => ({ matches: /reduced-motion/.test(q), addEventListener() {} })); }, 60000); afterAll(stopApp);
beforeEach(() => {
  freshApp(); root.classList.remove('focus-mode'); vi.setSystemTime(new Date(NOW));
  on(/.*/, x => (x.method === 'GET' && realFirefly(x.path, x.q)) || fail(404));
});
const set = (o: Record<string, unknown>) => { for (const [k, v] of Object.entries(o)) localStorage.setItem('money.' + k, JSON.stringify(v)); DATA.rev++; CACHE.clear(); PAGES.clear(); };


describe.each(WAYS)('the figures%s', (_, settings, how) => {
  it.each(MONTHS)('are what the transactions come to, on every page: $name', async m => {
    set(settings); const b = books(m.start, m.end, how), said = { spent: money0(b.spent), earned: money0(b.earned), net: money0(b.net) }, live = m.end > TODAY;
    await go('', m);
    expect(kpi(live ? 'Spent so far' : 'Spent')).toBe(said.spent); expect(kpi(live ? 'Earned so far' : 'Earned')).toBe(said.earned); expect(kpi('Net worth')).toBe(money0(worthOn(live ? TODAY : m.end, how.hide)));
    expect(parts(panel('Where it went'))).toEqual(subset(whole(b.cat), panel('Where it went')));
    await go('transactions', m); await until(() => document.querySelector('#txsum .num'), 'the month strip');
    expect([...view().querySelectorAll('#txsum .ts-k strong')].map(flat)).toEqual([said.spent, said.earned, (b.net > 0 ? '+' : '') + said.net]);
    await go('categories', m); expect(table()).toEqual(exact(b.cat));
    await go('accounts?tab=expense', m); expect(table()).toEqual(exact(b.payee)); expect(flat(view())).toContain(money(b.spent) + ' spent at');
    await go('accounts?tab=revenue', m); expect(table()).toEqual(exact(b.source)); expect(flat(view())).toContain(money(b.earned) + ' received from');
    await go('budgets', m); const loose = b.budget.get('No budget') || 0;
    expect(kpi('Spent in budgets')).toBe(money0(b.spent - loose)); expect(kpi('Spent outside budgets')).toBe(money0(loose));
    expect(table()).toEqual(exact(new Map([...b.budget].filter(([k]) => k !== 'No budget'))));
    await go('reports', m);
    expect(kpi('Spent')).toBe(said.spent); expect(kpi('Earned')).toBe(said.earned); expect(kpi('Net')).toBe(said.net); expect(kpi('Moved between accounts')).toBe(money0(b.moved));
    for (const [id, by] of [['went-bycat', b.cat], ['went-bud', b.budget], ['went-tag', b.tag], ['went-payee', b.payee], ['came-src', b.source], ['came-inccat', b.incat]] as const) expect(parts(document.getElementById(id)!), id).toEqual(whole(by));
    const line = flat(all('.chart-data tbody tr').filter(r => /Earned .*Spent/.test(flat(r))).at(-1)!); expect(line).toContain('Earned ' + said.earned + ' · Spent ' + said.spent);
    // the activity grid's months, up to today
    const grid = [...panelOf('Spending by month').querySelectorAll('tbody tr')].find(r => flat(r).startsWith(live ? 'December 2026' : 'November 2026'))!; expect(flat(grid.lastElementChild)).toBe(money0(books(m.start, live ? TODAY : m.end, how).spent));
  });
  it.each(MONTHS)('are the same in Focus mode: $name', async m => {
    root.classList.add('focus-mode'); await loadFocus(); set(settings);
    const b = books(m.start, m.end, how), said = { spent: money0(b.spent), earned: money0(b.earned), net: money0(b.net) }, live = m.end > TODAY;
    await go('', m); expect(fm('spent')).toBe(said.spent); expect(fm('worth')).toBe(money0(worthOn(live ? TODAY : m.end, how.hide)));
    await go('transactions', m); expect(fm('spent')).toBe(said.spent); expect(fm('earned')).toBe(said.earned);
    await go('categories', m); expect(fm('now')).toBe(said.spent); expect(fmRows()).toEqual(whole(b.cat));
    await go('accounts?tab=expense', m); expect(fm('now')).toBe(said.spent); expect(fmRows()).toEqual(whole(b.payee));
    await go('accounts?tab=revenue', m); expect(fm('now')).toBe(said.earned); expect(fmRows()).toEqual(whole(b.source));
    await go('budgets', m); const loose = b.budget.get('No budget') || 0; expect(fm('spent')).toBe(money0(b.spent - loose)); expect(fm('out')).toBe(money0(loose));
    await go('reports', m); expect(fm('spent')).toBe(said.spent); expect(fm('earned')).toBe(said.earned); expect(fm('kept')).toBe(said.net);
  });
});

describe('a longer time', () => {
  it('adds up the same: all time, a range, the year and each month in the timeline', async () => {
    const ever = books('2000-01-01', TODAY); S.all = true; await open(''); expect(kpi('Spent')).toBe(money0(ever.spent)); expect(kpi('Earned')).toBe(money0(ever.earned));
    await open('categories'); expect(table()).toEqual(exact(ever.cat)); S.all = false;
    const range = books('2026-10-01', '2026-12-31'); await go('reports?start=2026-10-01&end=2026-12-31'); expect(kpi('Spent')).toBe(money0(range.spent)); expect(kpi('Earned')).toBe(money0(range.earned)); expect(parts(document.getElementById('went-payee')!)).toEqual(whole(range.payee));
    const year = books('2026-01-01', TODAY); await go('year'); expect(flat(view())).toMatch(new RegExp(['You earned', money0(year.earned), 'and spent', money0(year.spent)].join(' ?').replace(/\$/g, '\\$')));
    await go('timeline'); const page = flat(view());
    for (const m of MONTHS) { const b = books(m.start, m.end); expect(page).toContain('Earned' + money0(b.earned)); expect(page).toContain('Spent' + money0(b.spent)); expect(page).toContain(money0(worthOn(m.end > TODAY ? TODAY : m.end))); }
  });
  it('of one account: only what it paid and received', async () => {
    const mine = LINES.filter(l => l.on >= '2026-12-01' && l.on <= '2026-12-31'), spent = mine.reduce((s, l) => s + (l.type === 'withdrawal' && l.from === 'card' ? l.v : l.back && l.to === 'card' ? -l.v : 0), 0);
    await go('reports?acct=3'); expect(kpi('Spent')).toBe(money0(spent)); expect(kpi('Earned')).toBe('$0');
  });
});

describe('a month that is still going', () => {
  it('is compared by what is dated up to today, and says what is dated later', async () => {
    const now = books('2026-12-01', TODAY).spent, was = books('2026-11-01', '2026-11-28').spent, later = books('2026-12-01', '2026-12-31').spent - now;
    await go(''); const note = flat(all('.stat').find(x => flat(x.querySelector('.eyebrow')) === 'Spent so far')!.querySelector('.sub-s'));
    expect(note).toContain(Math.round((now - was) / was * 100) + '%'); expect(note).toContain(money0(later) + ' dated later');
    root.classList.add('focus-mode'); await loadFocus(); set({}); await go('categories'); expect(flat(view())).toContain(money0(now - was) + ' more than this time last month');
  });
  it('has a loan payment in the forecast once, and what is entered ahead of its day', async () => {
    await go('forecast'); const rows = all('.tbl tbody tr').map(flat);
    expect(rows.filter(r => /Car Loan.*Jan 21-\$210/.test(r))).toHaveLength(1);
    expect(rows.some(r => /Dec 30/.test(r) && /Party Shop/.test(r) && r.includes('-$75.00'))).toBe(true);
  });
  it('counts the interest written to a loan as interest, on Loans as in Reports', async () => { await go('loans'); expect(flat(view())).toMatch(/Interest paid so far ?\$35(?!\d)/); });
  it('ends an account’s line at its balance, with several transactions on one day', async () => {
    await go('account/7'); expect(all('.pt').at(-1)!.dataset.tip).toMatch(/^Dec 2, 2026\nMoved\n.*→\s+\$0\.00/);
  });
});
