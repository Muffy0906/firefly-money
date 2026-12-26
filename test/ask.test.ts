// The search's answers to plain questions (features/ask.ts), on the demo's made-up data
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../app/src/core/base';
import { parseQuestion } from '../app/src/features/ask';
import { freshApp, startApp, stopApp } from './support/app';

vi.setConfig({ testTimeout: 30000 });
beforeAll(startApp, 30000); afterAll(stopApp); beforeEach(freshApp);
const ask = async (q: string) => { const d = document.createElement('div'); d.innerHTML = String(await App.askCard(q)); return (d.querySelector('.ask-title')!.textContent + ' | ' + d.querySelector('.ask-how')!.textContent).replace(/\s+/g, ' '); };
const L = { categories: [{ id: '3', name: 'Groceries', notes: '' }, { id: '4', name: 'Weekend trips', notes: '' }], budgets: [], tags: [], expense: [] } as never;
const read = (q: string) => { const { intent, target, beyond, range } = parseQuestion(q, L, '2026-10-20'); return [intent, target?.name || '', beyond || range.label].join('/'); };

describe('Ask: answers the question that was asked, or says it can’t', () => {
  it('reads the periods people use', () => {      // (it is Tuesday 20 October 2026)
    const span = (q: string) => { const r = parseQuestion('how much did I spend ' + q, L, '2026-10-20').range; return r.start + ' ' + r.end; };
    expect(span('yesterday')).toBe('2026-10-19 2026-10-19');
    expect(span('in the last 2 weeks')).toBe('2026-10-07 2026-10-20');
    expect(span('in 2025')).toBe('2025-01-01 2025-12-31');
    expect(span('in the past month')).toBe('2026-09-21 2026-10-20');
    expect(read('how much did I spend in march?')).toBe('spent//in March 2026');
  });
  it('says which part it can’t work with', () => {
    expect(read('how much did I spend on groceries since june')).toBe('beyond/Groceries/since june');
    expect(read('how much did I spend on weekends')).toBe('beyond//on weekends');
    expect(read('how much did I earn from Acme this year')).toBe('beyond//from acme');
    expect(read('how much did I spend 3 days ago')).toBe('beyond//3 days ago');
    expect(read('what did I spend on things over $50')).toBe('beyond//over $50');
    expect(read('how much did I spend on weekend trips this year')).toBe('spentOn/Weekend trips/this year');      // a name, not a day
    expect(read('how much did I spend over the last 3 months')).toBe('spent//the last 3 months');
    expect(read('did I spend more than last month')).toBe('why//last month');
  });
  it('works out an average from whole months', async () => {
    const said = await ask('What’s my average spending per month?'), [, avg, sum, n] = /^You spend about \$([\d,]+) a month\. .*?: \$([\d,]+) from Apr 1, 2026 to Sep 30, 2026, divided by (\d) months/.exec(said)!.map(x => +x.replace(/,/g, ''));
    expect(n).toBe(6); expect(Math.abs(avg - sum / 6)).toBeLessThan(1);
    expect(await ask('how much do I spend on groceries a week')).toMatch(/^You spend about \$\d+ a week on Groceries\./);
  });
  it('compares a price with what is safe to spend', async () => {
    expect(await ask('Can I afford a $5 coffee?')).toMatch(/^Yes: \$5 fits in the \$[\d,]+ that is safe to spend/);
    expect(await ask('Can I afford a $90,000 car?')).toMatch(/^Not safely: only \$[\d,]+ is safe to spend from .*, \$[\d,]+ less than that/);
    expect(await ask('Can I afford $400 a month?')).toContain('I can’t work with “a month” yet');
  });
  it('sets this month against the same days of the last one, and names what the biggest expense is of', async () => {
    expect(await ask('What was my biggest expense on groceries last month?')).toMatch(/^Your biggest expense on Groceries last month was/);
    const d = document.createElement('div'); d.innerHTML = String(await App.askCard('How much did I spend on groceries this month?'));
    expect(d.querySelector('.list')!.textContent).toContain('The same days last month');
  });
});
