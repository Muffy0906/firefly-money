import { describe, expect, it } from 'vitest';
import { shareChart } from '../app/src/features/charts';
import { normGroup, txRows } from '../app/src/core/feed';

describe('the smaller parts of a breakdown', () => {
  const rows = [50, 20, 10, 8, 6, 3, 2, 1].map((v, i) => ({ name: 'C' + (i + 1), v }));
  it('lists only what comes after the ones left out, with shares of the whole', () => {
    const d = document.createElement('div'); d.innerHTML = String(shareChart(rows, '', 'x', { skip: 6, limit: 18 }));
    expect([...d.querySelectorAll('.part')].map(p => p.querySelector('.name')!.textContent + ' ' + p.querySelector('.num')!.textContent)).toEqual(['C7 2%', 'C8 1%']);
    expect(d.querySelector('.donut')).toBeNull();
    expect((d.querySelector('.fill') as HTMLElement).style.width).toBe('100%');
  });
});
describe('the height kept for a day that is off screen', () => {
  it('follows how many rows the day has', () => {
    const g = (id: string, date: string) => normGroup({ id, attributes: { transactions: [{ type: 'withdrawal', date, amount: '5', description: 'x', tags: [] }] } });
    const h = String(txRows([g('1', '2026-10-02'), g('2', '2026-10-02'), g('3', '2026-10-01')]));
    expect([...h.matchAll(/--rows:(\d+)/g)].map(m => m[1])).toEqual(['2', '1']);
  });
});
