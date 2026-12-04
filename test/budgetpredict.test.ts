import { describe, expect, it } from 'vitest';
import { budgetOutlook, paceStatus, pickMonths } from '../app/src/features/budgetpredict';
import { budgetPace } from '../app/src/pages/budgets';

// Rent-like: 900 on the 1st, then 10 a day
const month = () => Array.from({ length: 30 }, (_, i) => i ? 10 : 900);

describe('budget outlook from daily spending', () => {
  const past = [month(), month(), month()];
  it('does not stretch a payment on the 1st over the whole month', () => {
    const o = budgetOutlook(950, 6, 30, past);
    expect(o.history).toBe(true);
    expect(o.ahead).toBeLessThan(1250);               // a straight line would say 4750
    expect(paceStatus(950, 1300, o)).toBe('on');
  });
  it('says ahead, under and likely to go over', () => {
    const even = [Array(30).fill(10), Array(30).fill(10)];
    expect(paceStatus(150, 600, budgetOutlook(150, 10, 30, even))).toBe('under');
    expect(paceStatus(260, 700, budgetOutlook(260, 10, 30, even))).toBe('ahead');
    expect(paceStatus(250, 320, budgetOutlook(250, 10, 30, even))).toBe('likely');
  });
  it('falls back to a straight line without two earlier months', () => {
    expect(budgetOutlook(100, 10, 30, [])).toMatchObject({ ahead: 300, history: false });
    expect(budgetOutlook(100, 2, 30, []).ahead).toBeNull();
  });
  it('learns from the picked months only', () => {
    const ms = [{ start: '2026-06-01' }, { start: '2026-07-01' }];
    expect(pickMonths(ms, ['2026-07'])).toEqual([ms[1]]);
    expect(pickMonths(ms, ['2020-01'])).toEqual(ms);
  });
  it('drives the budget row', () => {
    expect(budgetPace(950, 1300, '2026-12-01', '2026-12-30', '2026-12-06', 85, past)!.text).toBe('On pace');
    expect(budgetPace(950, 1100, '2026-12-01', '2026-12-30', '2026-12-06', 90, past)!.tone).toBe('warn');
  });
});
