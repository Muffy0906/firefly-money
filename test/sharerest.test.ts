import { describe, expect, it } from 'vitest';
import { shareChart } from '../app/src/features/charts';
import { normGroup, txRows } from '../app/src/core/feed';
import { raw } from './support/raw';

describe('the smaller parts of a breakdown', () => {
  const rows = [50, 20, 10, 8, 6, 3, 2, 1].map((v, i) => ({ name: 'C' + (i + 1), v }));
  const draw = (n: number, o = {}) => { const d = document.createElement('div'); d.innerHTML = String(shareChart(Array.from({ length: n }, (_, i) => rows[i] || { name: 'C' + (i + 1), v: .5 }), '', 'x', { limit: 6, ...o })); return d; };
  const text = (ps: Iterable<Element>) => [...ps].map(p => p.querySelector('.name')!.firstChild!.textContent + ' ' + p.querySelector('.num')!.textContent);
  it('stay one row, which opens to list them with shares of the whole', () => {
    const d = draw(8, { more: 'rest' }), fold = d.querySelector('details#rest')!;
    expect(text([fold.querySelector('summary')!])).toEqual(['Everything else 3%']); expect(fold.querySelector('summary .sub-s')!.textContent).toBe('2 more');
    expect(text(fold.querySelectorAll(':scope > .parts .part'))).toEqual(['C7 2%', 'C8 1%']);
    // the bars keep the scale of the list above, and pointing at a row lights the ring's grey slice, which it is part of
    expect((fold.querySelector(':scope > .parts .fill') as HTMLElement).style.width).toBe('4%'); expect(fold.querySelector<HTMLElement>(':scope > .parts .part')!.dataset.cat).toBe('Everything else');
  });
  it('are a plain row without an id, nothing to open for just one, and stop at the biggest fifty', () => {
    expect(draw(8).querySelector('details')).toBeNull(); expect(draw(7, { more: 'rest' }).querySelector('details')).toBeNull();
    const many = draw(80, { more: 'rest' }).querySelector('details')!; expect(many.querySelectorAll(':scope > .parts .part')).toHaveLength(50); expect(many.textContent).toContain('24 more');
  });
});
describe('the height kept for a day that is off screen', () => {
  it('follows how many rows the day has', () => {
    const g = (id: string, date: string) => normGroup(raw({ id, attributes: { transactions: [{ type: 'withdrawal', date, amount: '5', description: 'x', tags: [] }] } }));
    const h = String(txRows([g('1', '2026-10-02'), g('2', '2026-10-02'), g('3', '2026-10-01')]));
    expect([...h.matchAll(/--rows:(\d+)/g)].map(m => m[1])).toEqual(['2', '1']);
  });
});
