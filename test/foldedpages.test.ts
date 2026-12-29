// The five pages that became part of another one, on the demo's fake Firefly: their old addresses, and what each of them
// still does in its new place (the recurring list on Bills, unusual charges on To do, one month on Reports, answers in the search).
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, S } from '../app/src/core/base';
import { CACHE, DATA } from '../app/src/core/api';
import { VIEWS, route } from '../app/src/core/router';
import { html } from '../app/src/core/html';
import { createMockApi } from '../app/src/demo/mockapi';

const json = { 'Content-Type': 'application/json' };
let handle: ReturnType<typeof createMockApi>, refuse: (path: string) => boolean = () => false;
const view = () => document.getElementById('view')!, flat = (n: Element | null | undefined) => (n?.textContent || '').replace(/\s+/g, ' ').trim();
const until = (ok: () => unknown) => vi.waitFor(() => { if (!ok()) throw new Error('not yet: ' + location.hash + ' ' + flat(view()).slice(0, 400)); }, { timeout: 4000, interval: 15 });
// Opens an address the way a tap or a bookmark does
async function open(hash: string) { history.replaceState(null, '', hash); await route(); }
const panel = (title: string) => [...view().querySelectorAll('section')].find(s => s.querySelector('h2')?.textContent === title);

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
  await import('../app/src/core/login'); await import('../app/src/features/palette'); await import('../app/src/features/txform');
  await import('../app/src/pages/overview'); await import('../app/src/pages/transactions'); await import('../app/src/pages/bills'); await import('../app/src/pages/review'); await import('../app/src/pages/lazy');
});
afterAll(async () => { await new Promise(r => setTimeout(r, 300)); vi.useRealTimers(); vi.unstubAllGlobals(); });
beforeEach(() => {
  vi.setSystemTime(new Date(2026, 9, 20, 12)); localStorage.clear(); CACHE.clear(); handle = createMockApi(new Date(2026, 9, 20)); refuse = () => false;
  S.all = false; S.y = 2026; S.m = 9; App.closePalette();
});

describe('old addresses', () => {
  let was: typeof VIEWS;      // (the pages themselves aren't what this is about)
  beforeAll(() => { was = { ...VIEWS }; for (const k of Object.keys(VIEWS)) VIEWS[k] = async (_r, paint) => { paint(html`<div class="head"><h1>${k || 'overview'}</h1></div>`); }; });
  afterAll(() => { Object.assign(VIEWS, was); });
  it('open the page that took over, at the part that does what they did', async () => {
    const jump = vi.spyOn(App, 'jumpTo').mockImplementation(() => {});
    for (const [old, now] of [['#/recap', '#/reports'], ['#/unusual', '#/review'], ['#/map', '#/transactions?view=map'], ['#/recurring', '#/bills']]) {
      await open(old); expect(location.hash, old).toBe(now);
      expect(flat(view().querySelector('h1'))).toBe(now.slice(2).split('?')[0]);
    }
    expect(jump.mock.calls).toEqual([['#recurring', 4000]]);
    jump.mockRestore();
  });
  it('take a question to the search', async () => {
    const ask = vi.spyOn(App, 'openPalette').mockImplementation(async () => {});
    await open('#/ask?q=What%20is%20my%20net%20worth%3F'); expect(location.hash).toBe('#/');
    await open('#/ask');
    expect(ask.mock.calls).toEqual([['What is my net worth?'], ['']]);
    ask.mockRestore();
  });
  it('leave no extra step to go back through', async () => {
    const steps = history.length; await open('#/recap'); expect(history.length).toBe(steps);
  });
});

describe('recurring transactions on Bills', () => {
  it('fill in under the bills', async () => {
    await open('#/bills'); await until(() => view().querySelector('#recurBox #recurring'));
    expect(flat(view().querySelector('#recurring h2'))).toBe('Recurring transactions');
    expect(view().querySelector('#recurring button')!.getAttribute('data-onclick')).toBe('App.recurForm()');
  });
  it('say so when Firefly can’t list them, and leave the bills as they are', async () => {
    refuse = path => path === '/recurrences';
    await open('#/bills'); await until(() => view().querySelector('#recurBox #recurring'));
    expect(flat(view().querySelector('#recurring'))).toBe('Recurring transactionsCouldn’t load your recurring transactions. Try again in a moment.'); expect(view().querySelector('.bills-tbl')).toBeTruthy();
  });
});

describe('unusual charges on To do', () => {
  const odd = () => [...view().querySelectorAll('.td-odd .desc')].map(flat), press = (name: string) => App.oddFine([...view().querySelectorAll<HTMLElement>('.td-odd')].find(r => flat(r.querySelector('.desc')) === name)!.dataset.id!.slice(4));
  it('are listed until you say they look right, with Undo', async () => {
    await open('#/review'); expect(odd()).toContain('Pharmacy Plus'); const n = odd().length;
    expect(flat(view().querySelector('#tdOdd h2'))).toBe(n + ' unusual charges'); expect(flat(view().querySelector('.head .sub'))).toMatch(new RegExp('^' + n + ' unusual · '));
    press('Pharmacy Plus');
    expect(odd()).not.toContain('Pharmacy Plus'); expect(flat(document.getElementById('undo'))).toContain('Pharmacy Plus looks right');
    CACHE.clear(); await open('#/review'); expect(odd()).toHaveLength(n - 1);      // it stays off the next time too
    document.querySelector<HTMLButtonElement>('#undo button')!.click();
    expect(odd()).toContain('Pharmacy Plus');
  });
  it('go all at once', async () => {
    await open('#/review'); App.oddFine(); expect(view().querySelector('#tdOdd')).toBeNull(); expect(flat(view().querySelector('.head .sub'))).not.toContain('unusual');
  });
});

describe('one month on Reports', () => {
  const tile = (i: number) => flat(view().querySelectorAll('.kpi')[i]);
  it('is the month picked in the app, and the arrows step on from it', async () => {
    S.m = 8; await open('#/reports');
    expect(flat(view().querySelector('.month .ml'))).toBe('September 2026'); expect(view().querySelector('.report-notes')).toBeTruthy();
    App.shiftMonth(-1); await until(() => flat(view().querySelector('.month .ml')) === 'August 2026');
    expect(location.hash).toBe('#/reports');
  });
  it('is picked by an address with its dates, keeping the comparison', async () => {
    await open('#/reports?start=2026-07-01&end=2026-07-31&cmp=year');
    expect([location.hash, S.y, S.m, S.all]).toEqual(['#/reports?cmp=year', 2026, 6, false]);
    await open('#/reports?preset=last-month'); expect([location.hash, S.m]).toEqual(['#/reports', 8]);
  });
  it('opens from the Timeline and the Overview for the month they mean', async () => {
    S.all = true; await open('#/timeline'); App.reportMonth(2026, 3); expect(location.hash).toBe('#/reports');
    await until(() => flat(view().querySelector('.month .ml')) === 'April 2026');
  });
  it('leaves longer ranges to their address, with a way back to the month', async () => {
    for (const q of ['preset=last-3', 'start=2026-07-05&end=2026-08-02']) {
      await open('#/reports?' + q); expect(location.hash).toBe('#/reports?' + q);
      expect(view().querySelector('.month')).toBeNull(); expect(view().querySelector('.report-notes')).toBeNull(); expect(panel('New payees')).toBeUndefined();
      expect(view().querySelector('.toolbar > a')!.getAttribute('href')).toBe('#/reports');
    }
  });
  it('counts All time as this month', async () => {
    S.all = true; await open('#/reports'); expect(flat(view().querySelector('.month .ml'))).toBe('October 2026');
    App.shiftMonth(-1); expect([S.all, S.y, S.m]).toEqual([false, 2026, 8]);
  });
  it('waits for a month that hasn’t started', async () => {
    S.m = 10; await open('#/reports');
    expect(flat(view().querySelector('.center-empty'))).toBe('November 2026 hasn’t started yet. Come back at the end of the month.');
    expect(view().querySelectorAll('.kpi')).toHaveLength(0); expect([...view().querySelectorAll('.head button[disabled]')].map(flat)).toEqual(['Save', 'CSV', 'Print']);
  });
  it('says what stood out: the biggest purchases, who is new, merchants up and down and the bills', async () => {
    await open('#/reports');
    const buys = [...panel('Biggest purchases')!.querySelectorAll('.row')].map(r => parseFloat(flat(r.querySelector('.num')).replace(/[$,]/g, '')));
    expect(buys).toHaveLength(5); expect(buys).toEqual([...buys].sort((a, b) => b - a));
    expect(flat(panel('New payees'))).toContain('Sunrise Bakery'); expect(flat(panel('Payees up and down'))).toContain('Pharmacy Plus');
    expect(flat(panel('Bills'))).toMatch(/\d of \d paid/); expect(flat(panel('Where it went'))).toContain('Each category against a usual month up to the same day');
  });
  it('compares with a usual month, or with the period you pick', async () => {
    S.m = 8; await open('#/reports'); expect(tile(1)).toMatch(/vs usual$|about the same as usual$/);
    await open('#/reports?cmp=prev'); expect(tile(1)).toMatch(/vs \$[\d,]+/); expect(flat(view())).toContain('Compared with the period before: Aug 1, 2026 – Aug 31, 2026');
  });
  it('doesn’t hold what is dated later this month against the same days of the months before', async () => {
    await open('#/reports'); const [was, vs] = tile(1).split(/(?=[▲▼])/); expect(vs).toMatch(/vs usual$/);
    handle('/transactions', {}, 'POST', { transactions: [{ type: 'withdrawal', date: '2026-10-28', amount: '500.00', description: 'Flight', source_id: '3', destination_name: 'Flight', category_name: 'Travel' }] });
    CACHE.clear(); DATA.rev++; S.dirtyAt = 1; await open('#/reports');
    const [now, still] = tile(1).split(/(?=[▲▼])/), n = (x: string) => +x.replace(/\D/g, ''); expect(n(now) - n(was)).toBe(500); expect(still).toBe(vs);
  });
  it('counts only your pay once you say which sources that is', async () => {
    await open('#/reports'); expect(tile(0)).toMatch(/^Earned/);
    const id = (handle('/accounts', { type: 'revenue', limit: '50', page: '1' }) as any).data.find((a: any) => a.attributes.name === 'Acme Corp').id;
    localStorage.setItem('money.recapSources', JSON.stringify([id])); await open('#/reports');
    expect(tile(0)).toMatch(/^Your pay/); expect(tile(0)).toContain('1 source'); expect(tile(2)).toMatch(/^Net/);
  });
  it('saves this month as whatever month it is then, and an older one by its dates', async () => {
    const save = (name: string) => App.saveReport({ n: { value: name } } as never);
    await open('#/reports?cmp=prev'); save('Now'); S.m = 5; await open('#/reports'); save('June');
    expect(JSON.parse(localStorage.getItem('money.savedReports')!).map((r: { name: string, q: string }) => [r.name, r.q])).toEqual([['Now', 'preset=this-month&cmp=prev'], ['June', 'start=2026-06-01&end=2026-06-30']]);
  });
});

describe('questions in the search', () => {
  const box = () => document.getElementById('palAnswer')!, list = () => document.getElementById('palList')!, input = () => document.getElementById('palQ') as HTMLInputElement;
  const type = (q: string) => { input().value = q; App.palFilter(); }, enter = () => App.palKey(new KeyboardEvent('keydown', { key: 'Enter' }));
  beforeEach(() => { history.replaceState(null, '', '#/'); });
  it('are answered in place of the results, until you type again', async () => {
    void App.openPalette(); type('how much did I spend at Fuel Stop last month?');
    const first = list().querySelector('.pal-item')!; expect(flat(first)).toContain('Ask: how much did I spend at Fuel Stop last month?'); enter();
    await until(() => box().querySelector('strong'));
    expect(list().hidden).toBe(true); expect(flat(box())).toContain('Fuel Stop'); expect(flat(box())).toMatch(/\$\d/); expect(location.hash).toBe('#/');
    App.palKey(new KeyboardEvent('keydown', { key: 'ArrowDown' })); enter(); expect(box().hidden).toBe(false);      // the hidden results can’t be opened by accident
    type('fuel'); expect(box().hidden).toBe(true); expect(list().hidden).toBe(false);
  });
  it('come with examples, and an example answers itself', async () => {
    void App.openPalette(''); await until(() => box().querySelector('.chip'));
    const chip = [...box().querySelectorAll<HTMLElement>('.chip')].find(c => c.dataset.q === 'What is my net worth?')!; expect(chip.getAttribute('data-onclick')).toBe('App.palAsk(this.dataset.q,this.textContent)');
    void App.palAsk(chip.dataset.q!, chip.textContent!); await until(() => flat(box()).includes('net worth') && /\$\d/.test(flat(box())));
    expect(input().value).toBe('What is my net worth?');
  });
  it('say so when Firefly can’t answer', async () => {
    refuse = () => true; void App.openPalette('What was my biggest expense last month?'); await until(() => box().querySelector('.form-err'));
  });
  it('close the search when you follow a link or open a transaction', async () => {
    void App.openPalette('What was my biggest expense last month?'); await until(() => box().querySelector('a, button.row'));
    App.palLeave({ target: box() } as never); expect(document.getElementById('palette')!.hidden).toBe(false);
    App.palLeave({ target: box().querySelector('a, button.row') } as never); await until(() => document.getElementById('palette')!.hidden);
  });
  it('close on Escape, also from a link in the answer or when a touch screen’s box gave up the keyboard', async () => {
    const shut = async (from: Element) => { const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }); from.dispatchEvent(e); expect(e.defaultPrevented).toBe(true); await until(() => document.getElementById('palette')!.hidden); };
    for (const from of [() => input(), () => box().querySelector('a, button.row')!, () => document.body]) {
      void App.openPalette('What was my biggest expense last month?'); await until(() => box().querySelector('a, button.row')); await shut(from());
    }
    // while it fades out, Escape is for what opened under it (a transaction picked from the results)
    void App.openPalette(); const fades = vi.spyOn(window, 'getComputedStyle').mockReturnValue({ animationName: 'pal-out' } as never); App.closePalette(); fades.mockRestore();
    expect(document.getElementById('palette')!.hidden).toBe(false);
    const next = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }); document.body.dispatchEvent(next); expect(next.defaultPrevented).toBe(false);
  });
});

describe('the map of purchases', () => {
  it('is a view of the same transactions: the month, a category or a tag stay picked', async () => {
    const link = (label: string) => [...view().querySelectorAll('.head .sub a')].find(a => flat(a) === label)?.getAttribute('href');
    const cat = (handle('/categories', { limit: '50', page: '1' }) as any).data.find((c: any) => c.attributes.name === 'Dining').id;
    await open('#/transactions?category=' + cat + '&type=withdrawal'); expect(link('Map')).toBe('#/transactions?category=' + cat + '&view=map');
    void open(link('Map')!); await until(() => view().querySelector('#map')); expect(flat(view().querySelector('h1'))).toBe('Category: Dining');
    expect(flat(view().querySelector('.head .sub'))).toMatch(/^\d+ of \d+ purchases have a place|^No purchases with a place in October 2026/);
    expect(link('List')).toBe('#/transactions?category=' + cat); expect(link('Show all')).toBe('#/transactions?view=map');
  });
  it('is not offered for a search', async () => {
    await open('#/transactions?search=coffee&view=map'); expect(view().querySelector('#map')).toBeNull(); expect(flat(view().querySelector('.head .sub'))).not.toContain('Map');
  });
});
