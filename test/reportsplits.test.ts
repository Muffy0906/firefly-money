// Reports says each thing once: one card for where the money went and one for where it came from, split the way you pick,
// long lists and what doesn't change behind a fold, and on a phone the figures under each card's headline.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../app/src/core/base';
import { toCsv } from '../app/src/pages/reports';
import { $, NOW, freshApp, on, open, startApp, stopApp, text, view } from './support/app';
import { createMockApi } from '../app/src/demo/mockapi';
import type { FFGroup } from '../app/src/core/firefly';

vi.setConfig({ testTimeout: 30000 });
beforeAll(startApp, 30000); afterAll(stopApp); beforeEach(freshApp);
const titles = () => [...view().querySelectorAll('.panel h2')].map(text), opts = (o: object) => localStorage.setItem('money.pageOpts', JSON.stringify({ reports: o }));
const ways = (card: string) => [...$(card).querySelectorAll('.seg button')].map(text), shown = (card: string) => [...$(card).querySelectorAll<HTMLElement>('.split-by')].filter(w => !w.hidden).map(w => w.id);
const csv = async () => {
  let b: Blob | undefined; URL.createObjectURL = x => { b = x as Blob; return 'blob:x'; }; URL.revokeObjectURL = () => {};
  HTMLAnchorElement.prototype.click = () => {}; App.reportCsv();
  return new Promise<string>(ok => { const f = new FileReader(); f.onload = () => ok(String(f.result)); f.readAsText(b!); });
};

describe('where it went, and where it came from', () => {
  it('are one card each, and a press switches how it is split', async () => {
    await open('reports'); const all = titles();
    expect(all.filter(t => t.startsWith('Where it'))).toEqual(['Where it went', 'Where it came from']); expect(all.join()).not.toMatch(/Spending by (budget|tag|category)|Top payees|Smaller categories|Income by/);
    expect(ways('went')).toEqual(['Category', 'Budget', 'Tag', 'Payee']); expect(ways('came')).toEqual(['Source', 'Category']); expect(shown('went')).toEqual(['went-bycat']);
    App.reportBy('went', 'bud'); expect(shown('went')).toEqual(['went-bud']); expect(shown('came')).toEqual(['came-src']);
    expect([...$('went').querySelectorAll('.seg .on')].map(text)).toEqual(['Budget']); expect(text($('went-bud'))).toContain('Food');
    await open('budgets'); await open('reports'); expect(shown('went')).toEqual(['went-bud']);      // and it stays that way
    App.reportBy('went', 'bycat');
  });
  it('fold the smaller rows under Everything else, and close them again on a switch', async () => {
    await open('reports'); const more = $<HTMLDetailsElement>('more-bycat'), rows = $('went-bycat').querySelectorAll('.share > .parts > *');
    expect(rows).toHaveLength(7); expect(rows[6]).toBe(more); expect(text(more.querySelector('summary'))).toMatch(/^Everything else\d+ more/);
    more.open = true; App.reportBy('went', 'payee'); expect(more.open).toBe(false); App.reportBy('went', 'bycat');
  });
  it('offer only the splits picked under Customize, and the CSV has them all', async () => {
    opts({ 'show.bud': false, 'show.tag': false, 'show.payee': false, 'show.src': false, 'show.inccat': false });
    await open('reports'); expect($('went').querySelector('.seg button')).toBeNull(); expect(text($('went').querySelector('h3:not(.on-paper)'))).toBe('Spending by category'); expect(document.getElementById('came')).toBeNull();
    const out = await csv(); for (const s of ['Spending by category', 'Spending by budget', 'Spending by tag', 'Spending by payee', 'Income by source', 'Income by category']) expect(out).toMatch(new RegExp('^' + s + ',.*,[\\d.]+', 'm'));
    opts({ 'show.bycat': false, 'show.bud': false, 'show.tag': false, 'show.payee': false }); await open('budgets'); await open('reports'); expect(document.getElementById('went')).toBeNull();
    expect(toCsv([['a', 1]])).toBe('a,1.00\r\n');
  });
  it('leave out a split with nothing in it, and say so once', async () => {
    on('GET /transactions', x => { const res = JSON.parse(JSON.stringify(createMockApi(NOW)('/transactions', x.q))); res.data.forEach((g: FFGroup) => g.attributes.transactions!.forEach(s => { s.tags = []; })); return res; }); await open('reports');
    expect(ways('went')).toEqual(['Category', 'Budget', 'Payee']); expect(text(view().querySelector('.report-empty'))).toBe('Nothing in this period: Spending by tag.');
  });
});

describe('less of the same', () => {
  it('long lists show their first rows, and accounts that didn’t move share one line', async () => {
    await open('reports'); const fold = $('balStill'), table = [...view().querySelectorAll('.tbl')].find(t => /Change/.test(t.textContent!))!;
    expect(fold.querySelectorAll('.row').length).toBeGreaterThan(2); expect(text(fold.querySelector('summary'))).toBe('No change ' + fold.querySelectorAll('.row').length);
    expect([...table.querySelectorAll('tbody td:last-child')].every(c => /[1-9]/.test(c.textContent!))).toBe(true);
    const movers = $('moreMovers'); expect(movers.previousElementSibling!.children).toHaveLength(5); expect(text(movers.querySelector('summary'))).toMatch(/^Show \d+ more$/);
  });
  it('the totals don’t say one figure twice', async () => {
    await open('reports'); const kpis = [...view().querySelectorAll('.kpi')], val = (l: string) => { const k = kpis.find(x => text(x.querySelector('.eyebrow')) === l); return k && text(k.querySelector('.val')); };
    expect(val('Net')).toBeTruthy(); expect(val('Balance change')).not.toBe('+' + val('Net')); expect(text(view().querySelector('.report-notes'))).not.toContain('You kept');
    opts({ 'show.kpis': false }); await open('budgets'); await open('reports'); expect(text(view().querySelector('.report-notes'))).toMatch(/You (kept|spent)/);      // (nothing else says it then)
  });
  it('printing opens what is folded, and closes it after', async () => {
    await open('reports'); const more = $<HTMLDetailsElement>('more-bycat');
    window.dispatchEvent(new Event('beforeprint')); expect(more.open).toBe(true); window.dispatchEvent(new Event('afterprint')); expect(more.open).toBe(false);
  });
});

describe('on a phone', () => {
  const wide = innerWidth; const width = (n: number) => Object.defineProperty(window, 'innerWidth', { value: n, configurable: true, writable: true });
  afterEach(() => width(wide));
  it('trends and budgets show their headline, with the figures and charts a tap away', async () => {
    await open('reports'); expect(document.getElementById('trCreep')).toBeNull(); expect(view().querySelector('.tr-card > svg')).toBeTruthy();      // on a wide screen they show whole
    width(393); await open('budgets'); const card = view().querySelector('.binsight')!, fold = card.querySelector('details')!;
    expect(text(card.querySelector('.bi-verdict'))).toBeTruthy(); expect(fold.open).toBe(false); expect(fold.querySelector('.bi-stats')).toBeTruthy(); expect(fold.querySelectorAll('.bi-chart').length).toBeGreaterThan(0); expect(card.querySelector(':scope > .bi-stats')).toBeNull();
    await open('reports'); for (const id of ['trCreep', 'trYoy', 'trDays', 'trParts', 'trFees']) expect($<HTMLDetailsElement>(id).open, id).toBe(false);
  });
});
