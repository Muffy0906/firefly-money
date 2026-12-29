// Focus mode on the demo's fake Firefly: one switch pares every page down to its key numbers and trends, and switching it
// off brings the usual layout back untouched. Plus the figures and charts its pages are made of.
import { readFileSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, S, money0, monthRange } from '../app/src/core/base';
import { CACHE, DATA, PAGES } from '../app/src/core/api';
import { NAV } from '../app/src/core/dom';
import { FOCUS_VIEWS, VIEWS, focusOn, loadFocus, route, viewFor } from '../app/src/core/router';
import { lists } from '../app/src/core/lists';
import { createMockApi } from '../app/src/demo/mockapi';
import es from '../app/src/locales/es.json';
import de from '../app/src/locales/de.json';
import zhCN from '../app/src/locales/zh-cn.json';
import zhTW from '../app/src/locales/zh-tw.json';

const json = { 'Content-Type': 'application/json' };
let handle: ReturnType<typeof createMockApi>, refuse: (path: string) => boolean = () => false;
const root = document.documentElement, view = () => document.getElementById('view')!, flat = (n: Element | null | undefined) => (n?.textContent || '').replace(/\s+/g, ' ').trim();
const all = (sel: string) => [...view().querySelectorAll<HTMLElement>(sel)];
const until = (ok: () => unknown) => vi.waitFor(() => { if (!ok()) throw new Error('not yet: ' + location.hash + ' ' + flat(view()).slice(0, 400)); }, { timeout: 4000, interval: 15 });
// Opens an address the way a tap or a bookmark does, and waits for its figures
async function open(hash: string) { history.replaceState(null, '', '#/' + hash); await route(); await until(() => view().querySelector('.head h1') && !view().querySelector('.sk')); }
const settings = () => Object.fromEntries(Object.keys(localStorage).filter(k => k !== 'money.focus').sort().map(k => [k, localStorage.getItem(k)]));
const nums = () => all('.fm-num').map(n => [flat(n.querySelector('.fm-k')), flat(n.querySelector('strong'))]);

beforeAll(async () => {
  Element.prototype.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {}; window.scrollTo = () => {};
  Element.prototype.animate = (() => ({ finished: Promise.resolve(), cancel() {}, finish() {}, addEventListener() {} })) as never;
  document.body.innerHTML = readFileSync('app/index.html', 'utf8').replace(/^[\s\S]*<body[^>]*>/, '');
  document.body.querySelectorAll('script').forEach(s => s.remove());
  vi.useFakeTimers({ toFake: ['Date'] });
  S.warmed = true;
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }));
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const u = new URL(String(input), 'http://x'), at = u.pathname.indexOf('/api/v1/'), path = u.pathname.slice(at + 7);
    if (at < 0) return new Response('', { status: 404 });
    if (refuse(path)) return new Response('{"message":"No."}', { status: 500, headers: json });
    try { const out = handle(path, Object.fromEntries(u.searchParams), (init.method || 'GET').toUpperCase(), typeof init.body === 'string' ? JSON.parse(init.body) : {}); return out === null ? new Response(null, { status: 204 }) : new Response(JSON.stringify(out), { status: 200, headers: json }); }
    catch { return new Response('{"message":"Not found"}', { status: 404, headers: json }); }
  });
  // (these look for parts of the page as they load)
  await import('../app/src/core/login'); await import('../app/src/features/palette'); await import('../app/src/features/txform'); await import('../app/src/features/focus'); await import('../app/src/features/polish');
  for (const load of Object.values(import.meta.glob('../app/src/pages/*.{ts,tsx}'))) await load();
}, 30000);
afterAll(async () => { await new Promise(r => setTimeout(r, 300)); vi.useRealTimers(); vi.unstubAllGlobals(); root.className = ''; });
beforeEach(async () => {
  vi.setSystemTime(new Date(2026, 9, 20, 12)); localStorage.clear(); CACHE.clear(); PAGES.clear(); handle = createMockApi(new Date(2026, 9, 20)); refuse = () => false;
  root.className = ''; S.all = false; S.y = 2026; S.m = 9; S.pageKey = '';
});

describe('the Focus mode switch', () => {
  const kept = { 'money.dash': '{"order":["budgets","safe"],"hidden":["cashflow"],"cols":2}', 'money.pageOpts': '{"budgets":{"sort":"left"}}', 'money.sideMini': 'false', 'money.navHidden': '["loans"]', 'money.tabs': '["","bills","accounts"]' };
  it('is the first thing in Settings and says whether it is on', async () => {
    await open('settings');
    const first = view().querySelector('.settings')!.firstElementChild!, box = first.querySelector<HTMLInputElement>('input[data-focus]')!;
    expect(flat(first)).toMatch(/^Focus mode/); expect(box.checked).toBe(false);
    await App.focusMode(true);
    expect([focusOn(), box.checked, localStorage.getItem('money.focus')]).toEqual([true, true, 'true']);
    await App.focusMode(false);
    expect([focusOn(), box.checked, localStorage.getItem('money.focus')]).toEqual([false, false, 'false']);
  });
  it('changes the page you are on at once, and back to exactly what it was', async () => {
    for (const [k, v] of Object.entries(kept)) localStorage.setItem(k, v);
    for (const hash of ['budgets', 'bills', 'reports', 'accounts']) {
      await open(hash); const was = view().innerHTML;
      await App.focusMode(true); await until(() => view().querySelector('.fm-top') && !view().querySelector('.sk'));
      expect(view().innerHTML, hash).not.toBe(was);
      await App.focusMode(false); await until(() => !view().querySelector('.fm-top') && !view().querySelector('.sk'));
      expect(flat(view()), hash).toBe(flat(Object.assign(document.createElement('div'), { innerHTML: was })));
    }
  });
  it('keeps nothing of its own but the switch and whether its menu is folded', async () => {
    for (const [k, v] of Object.entries(kept)) localStorage.setItem(k, v);
    await open('categories');      // (the first page with categories works out their colours, in either mode)
    const before = settings();
    await App.focusMode(true); expect(root.classList.contains('side-mini')).toBe(true);
    App.toggleSide(); expect([root.classList.contains('side-mini'), localStorage.getItem('money.focusSide'), localStorage.getItem('money.sideMini')]).toEqual([false, 'false', 'false']);
    for (const hash of ['', 'transactions', 'budgets', 'categories', 'accounts', 'timeline']) await open(hash);
    await App.focusMode(false);
    const { 'money.focusSide': _side, ...after } = settings();
    expect(after).toEqual(before);
    App.toggleSide(); expect([root.classList.contains('side-mini'), localStorage.getItem('money.focusSide'), localStorage.getItem('money.sideMini')]).toEqual([true, 'false', 'true']);
  });
  it('is also found in the search', async () => {
    await App.openPalette('focus mode');
    await until(() => [...document.querySelectorAll('#palList .pal-item')].some(i => /Focus mode/.test(flat(i))));
    App.closePalette();
  });
});

describe('every page in Focus mode', () => {
  const plain = ['settings', 'rules', 'cleanup', 'reconcile', 'review'];
  beforeEach(async () => { root.classList.add('focus-mode'); await loadFocus(); });
  it('has a view of its own, or is one of the few that are only tidied up', async () => {
    for (const name of [...NAV.map(n => n[0]), 'account', 'reconcile', 'cleanup', 'timeline', 'scorecard']) {
      if (plain.includes(name)) { expect(FOCUS_VIEWS[name], name).toBeUndefined(); expect(await viewFor(name), name).toBe(VIEWS[name]); }
      else { expect(FOCUS_VIEWS[name], name || 'overview').toBeTypeOf('function'); expect(await viewFor(name)).toBe(FOCUS_VIEWS[name]); expect(FOCUS_VIEWS[name]).not.toBe(VIEWS[name]); }
    }
    root.classList.remove('focus-mode');
    expect(await viewFor('budgets')).toBe(VIEWS.budgets);
  });
  const PAGE: [string, string][] = [['', 'Overview'], ['transactions', 'Transactions'], ['budgets', 'Budgets'], ['bills', 'Bills'], ['forecast', 'Forecast'], ['accounts', 'Accounts'], ['accounts?tab=expense', 'Accounts'], ['accounts?tab=revenue', 'Accounts'],
    ['categories', 'Categories'], ['piggy', 'Piggy banks'], ['loans', 'Loan planner'], ['reports', 'Reports'], ['reports?preset=last-3', ''], ['year', 'Year in Money'], ['year?y=2025', 'Year in Money'], ['timeline', 'Timeline'], ['scorecard', 'Money scorecard'],
    ['account/1', ''], ['account/3', ''], ['transactions?category=1', ''], ['transactions?budget=1', ''], ['transactions?start=2026-10-01&end=2026-10-07', '']];
  for (const [hash, title] of PAGE) it(`#/${hash} leads with one to three numbers and one chart at a time`, async () => {
    await open(hash);
    expect(all('.head h1')).toHaveLength(1); if (title) expect(flat(view().querySelector('h1'))).toBe(title);
    expect(all('.fm-top')).toHaveLength(1);
    const n = nums(); expect(n.length).toBeGreaterThan(0); expect(n.length).toBeLessThanOrEqual(3);
    n.forEach(([label, value]) => { expect(label).not.toBe(''); expect(value).not.toMatch(/NaN|undefined|null|Infinity/); });
    expect(all('.fm-chart:not([hidden])').length).toBeLessThanOrEqual(1);
    expect(all('.fm-lists > section').length).toBeLessThanOrEqual(2);
    expect(view().innerHTML).not.toMatch(/NaN|Infinity|undefined|\[object/);
    // Every handler in it is one App has, and every number that can be pressed has a trend
    for (const b of all('button.fm-num')) expect(all(`.fm-chart[data-k="${b.dataset.k}"]`)).toHaveLength(1);
    for (const b of all('[data-onclick^="App."]')) expect(App[/^App\.(\w+)/.exec(b.dataset.onclick!)![1] as never], b.dataset.onclick).toBeTypeOf('function');
  });
  it('shows the trend of the number you press, and keeps it when you come back', async () => {
    await open(''); const [a, b, c] = all('button.fm-num');
    expect([a, b, c].map(x => x.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
    App.focusPick(c);
    expect([a, b, c].map(x => x.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true']);
    expect(all('.fm-chart:not([hidden])').map(x => x.dataset.k)).toEqual(['worth']);
    await open('budgets'); await open('');
    expect(all('.fm-chart:not([hidden])').map(x => x.dataset.k)).toEqual(['worth']);
    App.focusPick(all('button.fm-num')[0]);
  });
  it('agrees with the usual page: the same money, whichever layout', async () => {
    await open('transactions'); const lean = Object.fromEntries(nums());
    root.classList.remove('focus-mode'); PAGES.clear(); S.pageKey = ''; await open('transactions'); await until(() => view().querySelector('#txsum')?.childElementCount);
    const strip = flat(view().querySelector('#txsum'));
    expect(strip).toContain(lean.Spent); expect(strip).toContain(lean.Earned);
  });
  it('never opens on All time, which its month picker has no button for', async () => {
    S.all = true; await open('budgets');
    expect(S.all).toBe(false); expect(flat(view().querySelector('.month'))).toContain('October 2026');
  });
  it('shows what it can when a figure can’t be read, and the usual message when Firefly is down', async () => {
    refuse = p => p.startsWith('/tags/'); DATA.rev++; CACHE.clear();
    await open('transactions'); expect(all('tr[data-gid]').length).toBeGreaterThan(3); expect(all('.fm-top')).toHaveLength(0);
    refuse = () => true; CACHE.clear(); PAGES.clear(); S.pageKey = '';
    history.replaceState(null, '', '#/budgets'); await route(); await until(() => view().querySelector('.error'));
    expect(flat(view())).not.toMatch(/\$\d/);
  });
});

describe('Focus mode’s lists', () => {
  beforeEach(async () => { root.classList.add('focus-mode'); await loadFocus(); });
  it('put the budgets over their amount first and leave out the switched-off ones', async () => {
    await open('budgets');
    const rows = all('.fm-rows > .fm-barred'), over = rows.map(r => /over/.test(flat(r)));
    expect(rows.length).toBeGreaterThan(2); expect(over).toEqual([...over].sort((a, b) => +b - +a));
    const off = (await lists()).budgets.filter(b => !b.active).map(b => b.name); expect(off.filter(n => flat(view()).includes(n))).toEqual([]);
  });
  it('open the thing itself: a category goes to its own page, with a year of months behind it', async () => {
    await open('categories');
    const row = all('a.fm-row').find(r => /category=\d/.test(r.getAttribute('href') || ''))!, name = flat(row.querySelector('.name'));
    await open(row.getAttribute('href')!.replace('#/', ''));
    expect(flat(view().querySelector('h1'))).toBe(name);
    expect(all('.fm-chart:not([hidden]) .fm-col')).toHaveLength(12);
  });
  it('give a piggy bank its right-click menu, though several share a card', async () => {
    const { closeMenu } = await import('../app/src/features/contextmenu');
    await open('piggy');
    const row = all('.fm-row').find(r => r.querySelector('[data-onclick^="App.piggyForm(\'"]'))!;
    vi.spyOn(Date, 'now').mockReturnValue(9e12);
    row.querySelector('.name')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect([...document.querySelectorAll('.ctxmenu button')].map(b => b.textContent)).toEqual(expect.arrayContaining(['Add money', 'Take out', 'Edit']));
    closeMenu(); vi.mocked(Date.now).mockRestore();
  });
});

describe('the figures', () => {
  let d: typeof import('../app/src/focus/data');
  beforeAll(async () => { d = await import('../app/src/focus/data'); });
  it('a usual month is the average of the finished ones, from the first with anything in it', () => {
    expect(d.usualOf([0, 0, 100, 300, 9999])).toBe(200);
    expect(d.usualOf([0, 0, 0, 50])).toBe(0);
    expect(d.usualOf([90, 0, 30, 5])).toBe(40);      // a month of nothing in between counts
    expect(d.usualOf([])).toBe(0);
  });
  it('adds a month up day by day', () => {
    expect(d.byDay([{ date: '2026-10-01T09:00:00', v: 5 }, { date: '2026-10-03', v: 2 }, { date: '2026-10-03', v: 1 }, { date: '2026-11-01', v: 99 }], { start: '2026-10-01', end: '2026-10-04' })).toEqual([5, 0, 3, 0]);
    expect(d.running([5, 0, 3, 0])).toEqual([5, 5, 8, 8]);
  });
  it('compares a month that is still going with the same days of the one before', () => {
    expect(d.lastMonthSoFar(monthRange(2026, 9), monthRange(2026, 8), '2026-10-20')).toEqual({ start: '2026-09-01', end: '2026-09-20' });
    expect(d.lastMonthSoFar(monthRange(2026, 2), monthRange(2026, 1), '2026-03-31')).toEqual({ start: '2026-02-01', end: '2026-02-28' });      // (a shorter one: all of it)
  });
  it('says when in words, close by, and by date after a week', () => {
    const w = (day: string) => d.when(day, '2026-10-20');
    expect(['2026-10-19', '2026-10-20', '2026-10-21', '2026-10-27'].map(w)).toEqual(['Yesterday', 'Today', 'Tomorrow', 'In 7 days']);
    expect(w('2026-10-28')).toMatch(/Oct 28/);
    expect(flat(Object.assign(document.createElement('p'), { innerHTML: String(d.late('2026-10-17', '2026-10-20')) }))).toBe('3 days late');
    expect(d.nextDay(5, '2026-10-20')).toBe('2026-11-05'); expect(d.nextDay(20, '2026-10-20')).toBe('2026-10-20'); expect(d.nextDay(31, '2026-02-10')).toBe('2026-02-28');
  });
  it('reads only a number from the address, so it can’t change where the figures come from', async () => {
    const { txScope } = await import('../app/src/pages/transactions'), L = await lists(), of = (q: Record<string, string>) => txScope(q, L);
    expect(of({ budget: '1/../../about' })).toMatchObject({ kind: 'budget', endpoint: '/budgets/0/transactions', name: '#1/../../about' });
    expect(of({ tag: 'a/b' }).endpoint).toBe('/tags/a%2Fb/transactions');
    expect(of({ category: L.categories[0].id })).toMatchObject({ kind: 'category', name: L.categories[0].name, label: 'Category: ' + L.categories[0].name });
    expect(of({})).toMatchObject({ kind: '', endpoint: '/transactions' });
  });
  it('mentions a change only when it is worth a word', () => {
    expect(String(d.moved(105, 100))).toBe(''); expect(String(d.moved(12, 2))).toBe(''); expect(String(d.moved(50, 0))).toBe('');
    expect(String(d.moved(150, 100))).toContain('↑'); expect(String(d.moved(150, 100))).toContain('$50');
    const rows = d.changeRows([{ name: 'A', id: '1', v: 100, was: 98 }, { name: 'B', id: '2', v: 10, was: 200 }, { name: 'C', id: '3', v: 90, was: 0 }], x => '#' + x.id, 'Usually ');
    expect(rows.map(r => [r.name, String(r.sub)])).toEqual([['B', '$10 · Usually $200'], ['C', '$90 · New']]);
  });
});

describe('the charts', () => {
  let p: typeof import('../app/src/focus/parts');
  beforeAll(async () => { p = await import('../app/src/focus/parts'); });
  const pts = (...v: number[]) => v.map((x, i) => ({ label: 'Day ' + (i + 1), v: x }));
  const draw = (x: unknown) => Object.assign(document.createElement('div'), { innerHTML: String(x) });
  it('are left out when there is nothing to show', () => {
    expect(p.bars(pts(0, 0, 0), { label: 'x' })).toBe(''); expect(p.bars([], { label: 'x' })).toBe('');
    expect(p.line('x', pts(0, 0, 0), { label: 'x' })).toBe(''); expect(p.line('x', pts(5), { label: 'x' })).toBe('');
  });
  it('have a bar or a point for everything, a place to press for each, and round amounts beside them', () => {
    const bars = draw(p.bars(pts(120, 0, 80, 260), { label: 'Spent each month' })), line = draw(p.line('x', pts(120, 90, 80, 260), { label: 'Balance' }));
    expect(bars.querySelectorAll('.bar')).toHaveLength(3); expect(bars.querySelectorAll('.fm-hit')).toHaveLength(4);
    expect(bars.querySelector('svg')!.getAttribute('aria-label')).toBe('Spent each month');
    expect([...bars.querySelectorAll('.ax-amt')].map(t => t.textContent)).toEqual(['$200']);
    expect(line.querySelectorAll('.draw')).toHaveLength(1); expect(line.querySelectorAll('.fm-hit')).toHaveLength(4);
    for (const el of [bars, line]) expect(el.innerHTML).not.toMatch(/NaN|Infinity|undefined/);
  });
  it('pick out nothing when everything is paid, where the bars that stand out are the ones still to pay', () => {
    const on = (pick: boolean) => draw(p.bars(pts(5, 9, 7), { label: 'x', thin: true, pick })).querySelectorAll('.fm-col.on').length;
    expect(on(false)).toBe(3); expect(on(true)).toBe(0);
  });
  it('cut one day far above the rest short and write its amount, so the others can still be read', () => {
    const el = draw(p.bars(pts(20, 35, 2000, 15, 40, 25, 30), { label: 'x', thin: true })), h = [...el.querySelectorAll('.bar')].map(b => +b.getAttribute('height')!);
    expect(el.querySelectorAll('.bar.cut')).toHaveLength(1); expect(el.querySelector('.fm-lowt')!.textContent).toBe(money0(2000));
    expect(h[4] / h[2]).toBeGreaterThan(.5);
  });
  it('draw money lost below the line', () => {
    const el = draw(p.bars(pts(100, -60, 40), { label: 'x' }));
    expect(el.querySelectorAll('.bar.neg')).toHaveLength(1);
    const zero = +el.querySelector('.fm-grid .zero')!.getAttribute('y1')!, neg = el.querySelector('.bar.neg')!;
    expect(+neg.getAttribute('y')!).toBeCloseTo(zero, 0);
  });
});

describe('Focus mode in every theme and language', () => {
  const css = readFileSync('app/assets/money.css', 'utf8'), from = css.indexOf('Focus mode (Settings; features/focus.ts, focus/)'), block = css.slice(css.indexOf('*/', from) + 2, css.indexOf('/* ---------- Wide colour', from)).replace(/\/\*[\s\S]*?\*\//g, '');
  it('styles nothing outside itself, so the usual layout cannot change', () => {
    expect(from).toBeGreaterThan(0); expect(block.length).toBeGreaterThan(5000);
    const rules = [...block.matchAll(/(?:^|[{}])\s*([^{}@]+)(?=\{)/g)].map(m => m[1].trim());
    expect(rules.length).toBeGreaterThan(100);
    expect(rules.filter(sel => !/\.focus-mode|\.fm-|\.set-focus/.test(sel))).toEqual([]);
  });
  it('uses the theme’s own colours, never fixed ones', () => {
    expect(block.match(/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|oklch)a?\(\s*[\d.]/gi) || []).toEqual([]);
  });
  it('has its words in every language', () => {
    const src = readdirSync('app/src/focus').map(f => readFileSync('app/src/focus/' + f, 'utf8')).join('\n') + readFileSync('app/src/features/focus.ts', 'utf8');
    const words = new Set([...src.matchAll(/(?:label: |card\(|none\(|toast\(|sub: |empty: |emptyState\('\w+', )'([A-Z][^'$]*[^'$ ])'/g)].map(m => m[1]));      // (one ending in a space goes on with a name or a number)
    expect(words.size).toBeGreaterThan(40);
    for (const [lang, cat] of Object.entries({ es, de, zhCN, zhTW } as Record<string, Record<string, string>>)) expect([...words].filter(w => !cat[w]), lang).toEqual([]);
  });
});
