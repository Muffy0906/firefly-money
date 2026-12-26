// Turning the page (app/src/core/turn.ts, router.ts): the page you leave fades over the new one, which counts at once.
// A test page has no layout and no animations, so both are put in by hand; an animation is over when the test says so.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, S } from '../app/src/core/base';
import { dropTx } from '../app/src/core/feed';
import { route } from '../app/src/core/router';
import { page, titleRow } from '../app/src/core/turn';
import { freshApp, sent, startApp, stopApp, text, until, view } from './support/app';

type Run = { node: HTMLElement, frames: Keyframe[], how: KeyframeAnimationOptions, end: () => void };
let runs: Run[] = [];
const byHand = function (this: HTMLElement, frames: Keyframe[], how: KeyframeAnimationOptions) {
  let end!: () => void, stop!: (e: Error) => void; const finished = new Promise<void>((a, b) => { end = a; stop = b; }); finished.catch(() => {});
  runs.push({ node: this, frames, how, end }); return { finished, cancel: () => stop(new Error('cancelled')), addEventListener() {}, finish: end };
};
const going = () => [...view().querySelectorAll<HTMLElement>(':scope > .leaving')], pages = () => view().querySelectorAll(':scope > .pg').length;
const go = async (hash: string) => { history.replaceState(null, '', '#/' + hash); await route({ nav: true }); await until(() => !view().querySelector(':scope > .pg:not(.leaving) .sk') && S.pageLive, hash); };
const settled = async () => { runs.forEach(r => r.end()); await until(() => !going().length, 'the old page to go'); };
beforeAll(async () => {
  await startApp(); Element.prototype.animate = byHand as never;
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.isConnected ? 40 : 0; });
}, 30000);
afterAll(async () => { vi.restoreAllMocks(); await stopApp(); });
beforeEach(async () => { freshApp(); runs = []; await go(''); await settled(); runs = []; });

describe('from one page to another', () => {
  it('the new page is the page at once; the old one is only a picture that fades, and is gone after that', async () => {
    const old = page()!; await go('transactions');
    expect(page()).not.toBe(old); expect(page()!.querySelector('table.feed')).not.toBeNull(); expect(text(titleRow()!.querySelector('h1'))).toBe('Transactions');
    expect(going()).toEqual([old]); expect(old.getAttribute('aria-hidden')).toBe('true'); expect(old.style.position).toBe('fixed');
    const was = location.hash; old.querySelector<HTMLElement>('a[href^="#/"]')!.click(); expect(location.hash).toBe(was);      // (a press meant for the new page)
    const fade = runs.find(r => r.node === old)!; expect(fade.frames.map(f => f.opacity)).toEqual([1, 0]); expect(fade.how.duration).toBeLessThan(150);
    await settled(); expect(pages()).toBe(1); expect(old.isConnected).toBe(false);
  });
  it('comes back as it was left: the same elements, with nothing of the picture on them', async () => {
    const old = page()!; old.classList.add('mine'); await go('transactions'); await settled(); await go('');
    expect(page()).toBe(old); expect(old.className).not.toContain('leaving'); expect([old.style.position, old.style.width, old.getAttribute('aria-hidden')]).toEqual(['', '', null]);
  });
  it('back while it is still on its way out: it turns round, and there is one of each', async () => {
    const old = page()!; await go('transactions'); const other = page()!; await go('');
    expect(page()).toBe(old); expect(going()).toEqual([other]); await settled(); expect(pages()).toBe(1); expect(view().querySelectorAll(':scope > .head')).toHaveLength(1);
  });
  it('five tabs in a row leave one page and one title row', async () => {
    for (const h of ['transactions', 'budgets', '', 'reports', 'transactions']) void go(h).catch(() => {});
    await until(() => S.pageKey?.startsWith('transactions/') && S.pageLive, 'the last one'); await settled();
    expect(pages()).toBe(1); expect(view().querySelectorAll(':scope > .head')).toHaveLength(1); expect(text(titleRow()!.querySelector('h1'))).toBe('Transactions');
  });
  it('what is pressed or counted on the page is never the one on its way out', async () => {
    await go('transactions'); const n = view().querySelectorAll('table.feed tr[data-gid]').length; const was = page()!; await go('budgets'); expect(going()).toContain(was);
    expect(page()!.querySelector('table.feed')).toBeNull(); await go('transactions'); expect(page()!.querySelectorAll('table.feed tr[data-gid]')).toHaveLength(n);
  });
  it('into an account its own title row comes along, and the list’s goes with the list', async () => {
    await go('accounts'); await settled(); const row = titleRow()!; await go('account/1');
    expect(titleRow()).toBeNull(); expect(going()).toContain(row); expect(page()!.querySelector('.head h1')).not.toBeNull();
    await settled(); await go('accounts'); expect(text(titleRow()!.querySelector('h1'))).toBe('Accounts');
  });
});

it('big numbers count up from nothing, never from below it (a frame can be older than the count)', async () => {
  const frames: FrameRequestCallback[] = []; vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
  page()!.querySelectorAll('[data-count]').forEach(n => n.remove()); page()!.insertAdjacentHTML('beforeend', '<b data-count="500">$500</b>');
  App.afterPaint({ name: '', id: '', q: {} } as never, {}); const t = performance.now(), n = page()!.querySelector('[data-count]')!;
  expect(n.textContent).toBe('$500'); frames.splice(0).forEach(f => f(t - 40)); expect(n.textContent).toBe('$0'); frames.splice(0).forEach(f => f(t + 9999)); expect(n.textContent).toBe('$500');
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 0));
});

it('a deleted row stays to be seen while the list closes up, but is no longer a transaction to anything', async () => {
  await go('transactions'); await settled(); const tr = page()!.querySelector<HTMLElement>('tr[data-gid]')!, id = tr.dataset.gid!;
  dropTx([id]); expect(tr.isConnected).toBe(true); expect(page()!.querySelector('tr[data-gid="' + id + '"]')).toBeNull(); expect(tr.hasAttribute('data-onclick')).toBe(false);
  runs.forEach(r => r.end()); await until(() => !tr.isConnected, 'the row to go');
});

describe('Customize', () => {
  const order = () => [...document.querySelectorAll<HTMLElement>('#dash .w[data-w]')].map(w => w.dataset.w!), read = () => sent.filter(x => x.method === 'GET' && !x.path.startsWith('/preferences'));
  beforeEach(async () => { App.dashEdit(true); await until(() => document.querySelector('#dash.editing')); sent.length = 0; });
  it('moving, resizing and hiding a card asks Firefly for nothing', async () => {
    const k = order()[1]; App.dashMove(k, -1); expect(order()[0]).toBe(k); App.dashSize(k); App.dashHide(k); expect(order()).not.toContain(k); expect(read()).toEqual([]);
  });
  it('the cards stay the same elements while they move', () => {
    const k = order()[1], tile = document.querySelector('#dash .w[data-w="' + k + '"]')!, panel = tile.querySelector('.panel'); App.dashMove(k, -1);
    expect(document.querySelector('#dash .w')).toBe(tile); expect(tile.querySelector('.panel')).toBe(panel);
  });
  it('a card whose data was never asked for is added in its place, and fills in when that comes', async () => {
    App.dashHide('payees'); await until(() => order().includes('payees') && !document.querySelector('#dash [data-w="payees"] .sk'), 'Top payees');
    expect(read().length).toBeGreaterThan(0); expect(text(document.querySelector('#dash [data-w="payees"]'))).toContain('payees');
  });
  it('every card there is can be added, one right after another', async () => {
    const offered = () => [...document.querySelectorAll<HTMLElement>('.add-card[data-id]')].map(b => b.dataset.id!), all = offered(); expect(all).toContain('scorecard');
    for (const k of all) { App.dashHide(k); await until(() => order().includes(k), k); }
    await until(() => !offered().length && !document.querySelector('#dash .sk'), 'every card to fill in');
    App.dashCols('3'); expect(document.querySelector('#dash.grid.editing')).not.toBeNull();
  });
});
