import { describe, expect, it } from 'vitest';
import { activityTrends, weekdayTrends } from '../app/src/features/agtrends';

const week = (total: number) => [{ v: total, n: total ? 1 : 0 }, ...Array.from({ length: 6 }, () => ({ v: 0, n: 0 }))];
const busy = (total: number) => Array.from({ length: 7 }, () => ({ v: total / 7, n: 1 }));
const days = (totals: number[]) => totals.flatMap(busy);

describe('Activity grid trends', () => {
  it('marks two or more weeks well above or below a usual week, and not a single odd one', () => {
    const t = activityTrends(days([100, 100, 300, 300, 100, 100, 20, 20, 20, 100, 400, 100, 100]), 0);
    expect(t.map(x => [x.kind, x.col, x.cols, x.pct])).toEqual([['heavy', 2, 2, 200], ['quiet', 6, 3, 80]]);
  });
  it('marks a run of days with nothing spent, but not the time before the first purchase', () => {
    const t = activityTrends([...week(0), ...days([70, 70, 70, 70]), ...week(70), ...days([70, 70, 70, 70])], 0);
    expect(t.map(x => [x.kind, x.from, x.to])).toEqual([['streak', 36, 41]]);
  });
  it('says nothing with under eight full weeks', () => {
    expect(activityTrends(days([100, 100, 500, 500, 100, 100, 100]), 0)).toEqual([]);
  });
});

describe('Activity grid weekday trends', () => {
  // ten weeks of 10 a day, with the sixth day from week 2 on at 40 and the second day of weeks 3 to 7 empty
  const grid = Array.from({ length: 70 }, (_, i) => {
    const w = Math.floor(i / 7), d = i % 7, v = d === 5 && w >= 2 ? 40 : d === 1 && w >= 3 && w <= 7 ? 0 : 10;
    return { v, n: v ? 1 : 0 };
  });
  it('finds a weekday that is heavy, or empty, several weeks running', () => {
    const { runs } = weekdayTrends(grid, 0);
    expect(runs.map(x => [x.kind, x.row, x.col, x.cols]).sort()).toEqual([['free', 1, 3, 5], ['heavy', 5, 2, 8]]);
  });
  it('names the busiest weekday only when it is well above the average day', () => {
    expect(weekdayTrends(grid, 0).habit?.row).toBe(5);
    expect(weekdayTrends(grid.map(d => ({ v: d.v ? 10 : 0, n: d.n })), 0).habit).toBeNull();
  });
});
