// Pages draw at once and fill in as their data arrives (app/src/core/arrive.ts): with some of Firefly's answers held back
// the rest of the page is already up, and once they land it reads exactly as if everything had come together.
import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, S } from '../app/src/core/base';
import { CACHE, PAGES } from '../app/src/core/api';
import { arrive } from '../app/src/core/arrive';
import { type Paint, type RouteInfo, route } from '../app/src/core/router';
import { createMockApi } from '../app/src/demo/mockapi';

const json = { 'Content-Type': 'application/json' };
let release = () => {};
let handle: ReturnType<typeof createMockApi>, held: (path: string, q: URLSearchParams) => boolean = () => false, gate: Promise<void> = Promise.resolve();
const view = () => document.getElementById('view')!, flat = (n: Element | null | undefined) => (n?.textContent || '').replace(/\s+/g, ' ').trim();
const until = (ok: () => unknown) => vi.waitFor(() => { if (!ok()) throw new Error('not yet: ' + location.hash + ' ' + flat(view()).slice(0, 400)); }, { timeout: 5000, interval: 15 });
const waiting = () => view().querySelectorAll('.sk').length;
function fresh() { CACHE.clear(); PAGES.clear(); S.pageKey = ''; S.pageLive = false; S.painted = false; S.listsAt = 0; view().innerHTML = ''; }
const settled = async () => { await until(() => view().querySelector('.head h1') && !waiting()); return flat(view()); };
function hold(match: typeof held) { let go!: () => void; held = match; gate = new Promise<void>(r => { go = r; }); return () => { held = () => false; go(); }; }

beforeAll(async () => {
  Element.prototype.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {}; window.scrollTo = () => {};
  Element.prototype.animate = (() => ({ finished: Promise.resolve(), cancel() {}, finish() {}, addEventListener() {} })) as never;
  HTMLCanvasElement.prototype.getContext = (() => ({ font: '', measureText: (s: string) => ({ width: s.length * 7 }) })) as never;
  document.body.innerHTML = readFileSync('app/index.html', 'utf8').replace(/^[\s\S]*<body[^>]*>/, '');
  document.body.querySelectorAll('script').forEach(s => s.remove());
  vi.useFakeTimers({ toFake: ['Date'] });
  S.warmed = true;
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }));
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const u = new URL(String(input), 'http://x'), at = u.pathname.indexOf('/api/v1/'), path = u.pathname.slice(at + 7);
    if (at < 0) return new Response('', { status: 404 });
    if (held(path, u.searchParams)) await gate;
    try { const out = handle(path, Object.fromEntries(u.searchParams), (init.method || 'GET').toUpperCase(), typeof init.body === 'string' ? JSON.parse(init.body) : {}); return out === null ? new Response(null, { status: 204 }) : new Response(JSON.stringify(out), { status: 200, headers: json }); }
    catch { return new Response('{"message":"Not found"}', { status: 404, headers: json }); }
  });
  await import('../app/src/features/palette'); await import('../app/src/features/txform'); await import('../app/src/features/focus'); await import('../app/src/features/polish');
  for (const load of Object.values(import.meta.glob('../app/src/pages/*.{ts,tsx}'))) await load();
}, 30000);
afterAll(async () => { await new Promise(r => setTimeout(r, 300)); vi.useRealTimers(); vi.unstubAllGlobals(); document.documentElement.className = ''; });
beforeEach(() => {
  vi.setSystemTime(new Date(2026, 9, 20, 12)); localStorage.clear(); handle = createMockApi(new Date(2026, 9, 20)); held = () => false;
  document.documentElement.className = ''; S.all = false; S.y = 2026; S.m = 9; fresh();
});

afterEach(() => release());      // (a failed test must not leave requests hanging for the next)

const amounts = (p: string) => p === '/budget-limits', months = (p: string, q: URLSearchParams) => p === '/transactions' && !!q.get('start');
// The address, what is held back, and what is up regardless
const PAGE: [string, typeof held, RegExp][] = [
  ['', amounts, /Where it wentSpending.*\$\d/],
  ['', p => p === '/search/transactions' || p === '/summary/basic', /Budgets/],
  ['budgets', amounts, /Spent in budgets\$\d/],
  ['accounts', p => p.startsWith('/insight/'), /total.*Bank accounts/],
  ['accounts?tab=expense', p => p.startsWith('/insight/'), /Payees/],
  ['accounts?tab=liabilities', p => /^\/accounts\/\d+\/transactions/.test(p), /owed in total/],
  ['account/1', p => /^\/accounts\/\d+\/transactions/.test(p), /Current balance\$\d/],
  ['categories', p => p === '/insight/income/category', /Where your spending|Categories/],
  ['reports', months, /Earned.*\$\d.*Spent.*\$\d/],
  ['reports?preset=last-3&cmp=prev', p => /^\/insight\/(transfer|expense\/(tag|budget))/.test(p), /Spent.*\$\d/],
  ['settings?s=about', p => p === '/about', /What’s new/],
];
const FOCUS: [string, typeof held, RegExp][] = [
  ['', months, /Spent so far\$\d/], ['budgets', amounts, /Your budgets/], ['categories', months, /Spent so far\$\d/], ['accounts?tab=expense', months, /Spent so far\$\d/],
  ['reports', months, /Kept/], ['year', months, /Kept/], ['bills', months, /Still to pay\$\d/], ['piggy', p => p.endsWith('/events'), /Saved so far\$\d/], ['transactions?budget=1', amounts, /Spent/],
];
describe.each([['the usual pages', false, PAGE], ['Focus mode', true, FOCUS]] as const)('%s', (_, focus, list) => {
  it.each(list as [string, typeof held, RegExp][])('#/%s is up before its slow answers, and ends the same', async (hash, slow, shows) => {
    if (focus) await App.focusMode(true);
    history.replaceState(null, '', '#/' + hash);
    fresh(); await route();
    const whole = await settled();
    fresh();
    const go = hold(slow), done = route();
    await until(() => shows.test(flat(view())) && waiting());
    expect(view().querySelector('.error')).toBeNull();
    go(); await done;
    expect(await settled()).toBe(whole);
  }, 20000);
});

describe('what is already on screen', () => {
  it('is not put away half loaded: coming back to it loads it, rather than showing its placeholders for good', async () => {
    const go = (hash: string) => { history.pushState(null, '', '#/' + hash); return route({ nav: true }); };
    history.replaceState(null, '', '#/');
    release = hold(amounts);
    void route();
    await until(() => view().querySelector('#dash') && waiting());
    void go('budgets');      // left before the slow answers are in
    await until(() => S.pageKey?.startsWith('budgets/'));
    void go('');
    release();
    await settled();
    expect(flat(view())).toMatch(/Where it went/);
  });
  it('stays up through a quiet refresh: no card drops back to a placeholder', async () => {
    for (const hash of ['', 'budgets']) {
      history.replaceState(null, '', '#/' + hash); fresh(); await route(); await settled();
      CACHE.clear();
      const go = hold(amounts), done = route({ quiet: true });
      await new Promise(r => setTimeout(r, 500));
      expect(waiting(), hash).toBe(0);
      go(); await done; await settled();
    }
  }, 20000);
});

describe('arrive', () => {
  const r = { name: 'x', id: '', q: {} } as RouteInfo, live = () => Object.assign(() => {}, { live: true }) as Paint;
  const later = <T,>(v: T, ms: number) => new Promise<T>(go => setTimeout(() => go(v), ms));
  it('draws once when everything is quick, and again as slower parts land', async () => {
    const seen: string[] = [], draw = (g: object, done: boolean) => { seen.push(Object.keys(g).sort().join('') + (done ? '!' : '')); };
    await arrive(r, live(), { a: later(1, 5), b: 2 }, [], draw, 100);
    await arrive(r, live(), { a: later(1, 400), b: 2 }, [], draw, 30);
    expect(seen).toEqual(['ab!', 'b', 'ab!']);
  });
  it('waits for what the page can’t do without, draws nothing for a month loaded ahead, and passes a failure on', async () => {
    const seen: string[] = [], draw = (g: object) => { seen.push(Object.keys(g).sort().join('')); };
    await arrive(r, live(), { a: later(1, 200), b: later(2, 500) }, ['a'], draw, 10);
    await arrive({ ...r, at: [2026, 1] }, live(), { a: 1 }, [], draw);
    expect(seen).toEqual(['a', 'ab']);
    await expect(arrive(r, live(), { a: 1, b: later(0, 100).then(() => { throw new Error('no'); }) }, [], () => {}, 10)).rejects.toThrow('no');
  });
  it('stops drawing once another page is open', async () => {
    let n = 0; const p = arrive(r, live(), { a: 1, b: later(2, 300) }, [], () => { n++; }, 10);
    await later(0, 120); S.tok++; await p;
    expect(n).toBe(1);
  });
});
