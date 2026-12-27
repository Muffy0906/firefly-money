// Reports: one category or tag month by month.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../app/src/core/base';
import { route } from '../app/src/core/router';
import { overMonths } from '../app/src/features/overtime';
import { freshApp, startApp, text, until, view } from './support/app';

const card = () => view().querySelector('#overTime');
async function open(hash: string) { history.replaceState(null, '', hash); await route(); await until(() => card()?.querySelector('svg'), 'the chart'); }

beforeAll(startApp);
beforeEach(freshApp);
afterAll(async () => { await new Promise(r => setTimeout(r, 300)); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('category over time', () => {
  it('shows the year up to a single month, and the report’s own months otherwise', () => {
    const oct = { start: '2026-10-01', end: '2026-10-31', label: 'Oct' };
    expect(overMonths([oct]).map(m => m.start)).toHaveLength(12);
    const q4 = ['10', '11', '12'].map(m => ({ start: '2026-' + m + '-01', end: '2026-' + m + '-28', label: m }));
    expect(overMonths(q4).map(m => m.label)).toEqual(['10']);      // (months still to come are left out)
  });
  it('draws a bar a month and swaps to the one picked', async () => {
    await open('#/reports?preset=last-3');
    expect(card()!.querySelectorAll('.barchart path.bar')).toHaveLength(3);
    const select = card()!.querySelector('select')!, next = select.options[1];
    App.reportOverTime(next.value);
    expect(card()!.querySelector('select')!.value).toBe(next.value);
    expect(text(card()!.querySelector('.lead'))).toContain('a month on average');
  });
  it('puts several side by side, and back to one', async () => {
    await open('#/reports?preset=last-3');
    const add = () => card()!.querySelector<HTMLSelectElement>('select[aria-label="Compare with…"]')!;
    App.reportOverTimeAdd(add().options[1].value);
    App.reportOverTimeAdd(add().options[1].value);
    expect(card()!.querySelectorAll('.ot-picks .chip')).toHaveLength(3);
    expect(card()!.querySelectorAll('svg.pairbars path.bar').length).toBeGreaterThan(3);
    App.reportOverTimeDrop(card()!.querySelector<HTMLButtonElement>('.ot-picks .chip button')!.dataset.key!);
    expect(card()!.querySelectorAll('.ot-picks .chip')).toHaveLength(2);
    App.reportOverTimeDrop(card()!.querySelector<HTMLButtonElement>('.ot-picks .chip button')!.dataset.key!);
    expect(card()!.querySelector('select[aria-label="Category or tag"]')).toBeTruthy();
    expect(card()!.querySelectorAll('.barchart path.bar')).toHaveLength(3);
  });
  it('draws one line when Customize asks for it', async () => {
    localStorage.setItem('money.pageOpts', JSON.stringify({ reports: { overStyle: 'line' } }));
    await open('#/reports?preset=last-3');
    expect(card()!.querySelectorAll('svg.lines path.draw')).toHaveLength(1);
    expect(card()!.querySelectorAll('.legend span')).toHaveLength(1);
  });
});
