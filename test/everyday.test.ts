import { describe, expect, it } from 'vitest';
import { bigLimit, cardEstimates, chosenMonths, spendMonths, dayProfile, typicalMonth, weeklySpend } from '../app/src/features/everyday';
import { cashBands } from '../app/src/features/predict';
import { projectMonthly } from '../app/src/features/projections';

const months = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];

describe('forecast: months used', () => {
  it('lists the complete months of the past year that had spending', () => {
    expect(spendMonths(['2025-11-30', '2025-12-02', '2026-11-05', '2026-11-20', '2026-12-01'], '2026-12-04')).toEqual(['2025-12', '2026-11']);
  });
  it('uses the picked months, and the last 6 when none picked still has data', () => {
    const all = ['2026-04', '2026-05', ...months];
    expect(chosenMonths(all, ['2026-11', '2026-06'])).toEqual({ months: ['2026-06', '2026-11'], custom: true });
    expect(chosenMonths(all, [])).toEqual({ months, custom: false });
    expect(chosenMonths(all, ['2024-01'])).toEqual({ months, custom: false });
  });
});

describe('forecast: everyday spending', () => {
  const charges = [100, 200, 300, 4000, 400, 500].map((amount, i) => ({ date: months[i] + '-10', amount }));
  it('takes the middle month of the ones used', () => {
    expect(typicalMonth(charges, months).amount).toBe(350);
    expect(typicalMonth(charges, ['2026-06', '2026-07']).amount).toBe(150);
  });
  it('treats only unusually large charges as one-offs', () => {
    expect(bigLimit([...Array(99).fill(20), 5000])).toBe(120);
    expect(bigLimit([5000])).toBe(Infinity);
  });
  it('spreads a month over weeks, the last part week in proportion', () => {
    const w = weeklySpend(304.4, '2026-12-01', '2026-12-11');
    expect(w).toEqual([{ date: '2026-12-08', amount: 70 }, { date: '2026-12-11', amount: 30 }]);
  });
  it('pays card spending that has built up since the payment before', () => {
    expect(cardEstimates(304.4, '2026-12-01', ['2026-12-11', '2026-12-31'])).toEqual([{ date: '2026-12-11', amount: 100 }, { date: '2026-12-31', amount: 200 }]);
  });
  it('widens the likely range with the swing of the months used', () => {
    const ev = [10, 20, 30].map(day => ({ day, amount: -100, kind: 'Everyday', ratios: [.5, 1, 2] }));
    const b = cashBands(1000, 30, ev)!;
    expect(b.p90[30] - b.p10[30]).toBeGreaterThan(100);
  });
  it('projects a variable payment from the picked months', () => {
    const hist = [['2026-06-05', 50], ['2026-07-05', 500], ['2026-09-05', 70]].map(([date, amount]) => ({ date: String(date), amount: Number(amount) }));
    const p = projectMonthly({ key: 'k', name: 'Power', day: 5, hist, months: ['2026-06', '2026-09'] }, '2026-12-01', '2027-01-31');
    expect(p.map(x => [x.date, x.amount, x.basis])).toEqual([['2026-12-05', 60, 'chosen months'], ['2027-01-05', 60, 'chosen months']]);
  });
  it('puts spending where the chosen months spent it', () => {
    // every month: half the spending on the 1st, half on the 20th
    const c = [['2026-06', 50], ['2026-07', 80]].flatMap(([m, a]) => [{ date: m + '-01', amount: Number(a) }, { date: m + '-20', amount: Number(a) }]);
    const pr = dayProfile(c, ['2026-06', '2026-07']);
    expect(pr![1]).toBeCloseTo(.5); expect(pr![20]).toBeCloseTo(.5); expect(dayProfile(c, ['2025-01'])).toBeNull();
    expect(weeklySpend(1000, '2026-12-01', '2026-12-10', pr)).toEqual([{ date: '2026-12-08', amount: 0 }, { date: '2026-12-10', amount: 0 }]);
    expect(weeklySpend(1000, '2026-12-14', '2026-12-20', pr)).toEqual([{ date: '2026-12-20', amount: 500 }]);
    expect(cardEstimates(1000, '2026-12-01', ['2026-12-31'], pr)).toEqual([{ date: '2026-12-31', amount: 500 }]);
  });
});
