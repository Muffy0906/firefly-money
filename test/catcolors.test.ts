// A category keeps one colour: the order behind it is worked out once, and survives new, renamed and deleted categories.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, S } from '../app/src/core/base';
import { catColor, SERIES } from '../app/src/core/feed';
import { SYNCED } from '../app/src/features/sync';
import { orderCats } from '../app/src/features/catcolors';
import { $, LSget, fail, fill, freshApp, on, open, sent, startApp, stopApp, until, view } from './support/app';

vi.setConfig({ testTimeout: 30000 });
beforeAll(startApp, 30000); afterAll(stopApp); beforeEach(() => { freshApp(); localStorage.setItem('money.pageOpts', '{"categories":{"chart":"donut"}}'); });
// Each row of a donut's list: the category and the colour of its dot
const dots = (box: Element) => Object.fromEntries([...box.querySelectorAll<HTMLElement>('.parts .part')].map(p => [p.dataset.cat, p.querySelector('i')!.getAttribute('style')!.replace('background:', '')]));
const yearAsks = () => sent.filter(x => x.path === '/insight/expense/category' && x.q.start === '2025-10-20');

describe('category colours', () => {
  it('are the same in every month and on every page, from one request', async () => {
    await open('categories'); const now = dots(view().querySelector('.cat-chart')!), names = Object.keys(now).filter(n => n !== 'Everything else');
    expect(names.length).toBeGreaterThan(5); names.forEach(n => expect(now[n]).toBe(catColor(n)));
    expect(LSget('catOrder')[0]).toBe('Rent'); expect(catColor('Rent')).toBe(SERIES[0]);      // the year's biggest
    S.m = 7; await open('categories'); const then = dots(view().querySelector('.cat-chart')!);
    expect(Object.keys(then).join()).not.toBe(Object.keys(now).join());                        // another month has another ranking...
    Object.keys(then).filter(n => n in now).forEach(n => expect(then[n]).toBe(now[n]));          // ...and the same colours
    S.m = 9; await open('reports'); const report = dots(view().querySelector('.report-top .panel:last-child')!);
    Object.keys(report).filter(n => n in now).forEach(n => expect(report[n]).toBe(now[n]));
    expect(yearAsks()).toHaveLength(1); expect(SYNCED).toContain('catOrder');
  });
  it('draws a slice for each category listed, and grey only for the ones grouped', async () => {
    await open('categories'); const segs = [...view().querySelectorAll('.cat-chart .donut circle.seg:not(.tag-seg)')].map(c => [c.getAttribute('data-cat'), c.getAttribute('stroke')]);
    expect(segs).toHaveLength(9); expect(segs.at(-1)).toEqual(['Everything else', 'var(--muted)']); segs.slice(0, 8).forEach(([n, c]) => expect(c).toBe(catColor(n!)));
  });
  it('stay when a category is renamed here, and need no order to be drawn', async () => {
    await open('categories'); const dining = S.lists!.categories.find(c => c.name === 'Dining')!, was = catColor('Dining');
    await App.categoryForm(dining.id); fill({ 'c-name': 'Eating out' }); await App.saveCategory(); await until(() => LSget('catOrder').includes('Eating out'));
    expect(catColor('Eating out')).toBe(was); expect(LSget('catOrder')).not.toContain('Dining');
    localStorage.removeItem('money.catOrder'); on(/GET \/insight\/expense\/category/, x => x.q.start === '2025-10-20' ? fail(500) : [{ id: dining.id, name: 'Dining', difference: '-12', currency_code: 'USD' }]);
    S.m = 6; await open('categories'); expect(LSget('catOrder')).toBeNull(); expect(dots(view().querySelector('.cat-chart')!).Dining).toBe(catColor('Dining')); expect($('view')).toBeTruthy();
  });
  it('gives a new category the place of one that is gone, else the end', () => {
    expect(orderCats(['Rent', 'Food', 'Fun'], ['Food', 'Rent', 'Fun', 'Pets', 'Gifts'])).toEqual(['Rent', 'Food', 'Fun', 'Pets', 'Gifts']);
    expect(orderCats(['Rent', 'Food', 'Fun'], ['Rent', 'Fun', 'Pets', 'Gifts'])).toEqual(['Rent', 'Pets', 'Fun', 'Gifts']);
    expect(orderCats(['Rent', 'Gone'], ['Rent'])).toEqual(['Rent', 'Gone']);
  });
});
