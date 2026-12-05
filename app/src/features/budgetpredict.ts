/* Where a budget's month is heading, from its day-by-day spending: each earlier month says how much of it was gone by
   this day and what was still spent after it, so rent on the 1st isn't read as a month of rent every day.
   Pure logic, tested in test/budgetpredict.test.ts. */
import { median, monthEnd, quantile } from './predict';
import { sum } from '../core/helpers';

export type Outlook = {
  ahead: number | null;                 // expected month-end total
  lo: number | null; hi: number | null; // likely range, from how far off the same method was on earlier months
  share: number;                        // share of a usual month spent by this day
  history: boolean;                     // worked out from earlier months, not a straight line
};
/* One-off charges (a single day far above this budget's usual days, and not on the same day every month) are kept out of
   the pace learning: scaled up by "share of the month gone" a single early purchase would be read as a month of them.
   They stay in the total, and the top of the range allows for one more still to come. */
const oneOffLimit = (past: number[][]) => { const nz = past.flat().filter(x => x > 0); return nz.length >= 20 ? Math.max(median(nz) * 4, quantile(nz, .95)) : Infinity; };
const recurs = (past: number[][], day: number, lim: number) => past.filter(p => p.slice(Math.max(0, day - 1), day + 2).some(x => x > lim)).length >= Math.ceil(past.length / 2);
// past: daily spending of earlier months, newest first. gone: days of this month so far, today included.
// daily: this month's day-by-day spending, when known (lets one-offs be set apart).
export function budgetOutlook(spent: number, gone: number, len: number, past: number[][], daily?: number[]): Outlook {
  const used = past.filter(p => sum(p) > 0), even = len ? Math.min(1, gone / len) : 0;
  const share = used.length >= 2 ? median(used.map(p => gone >= len ? 1 : sum(p.slice(0, gone)) / sum(p))) : even;
  const lim = daily && used.length >= 2 ? oneOffLimit(used) : Infinity, odd = (d: number) => !recurs(used, d, lim);
  const clean = lim === Infinity ? used : used.map(p => p.map((x, d) => x > lim && odd(d) ? 0 : x));
  const big = lim === Infinity ? 0 : sum(daily!.slice(0, gone).filter((x, d) => x > lim && odd(d)));
  const e = used.length >= 2 ? monthEnd(spent - big, gone, len, clean.filter(p => sum(p) > 0)) : null;
  if (e) {
    // Another one-off still to come: how much the earlier months had after this day (their 90th percentile)
    const more = lim === Infinity ? 0 : quantile(used.map(p => sum(p.slice(gone).filter((x, d) => x > lim && odd(d + gone)))), .9);
    return { ahead: e.mid + big, lo: e.lo + big, hi: e.hi + big + more, share, history: true };
  }
  return { ahead: gone >= len ? spent : gone >= 3 && spent > 0 ? spent / gone * len : null, lo: null, hi: null, share, history: false };
}
export type PaceStatus = 'likely' | 'ahead' | 'under' | 'on';
// Likely to go over: the expected total is above the amount. Ahead or under: more than 10% (and 3% of the amount) away
// from where a usual month would be by today.
export function paceStatus(spent: number, limit: number, o: Outlook): PaceStatus {
  if (o.ahead != null && o.ahead > limit) return 'likely';
  const expected = o.share * limit, gap = spent - expected, slack = Math.max(expected * .1, limit * .03);
  return gap > slack ? 'ahead' : gap < -slack ? 'under' : 'on';
}
export const PACE_TEXT: Record<PaceStatus, string> = { likely: 'Likely to go over', ahead: 'Ahead of pace', under: 'Under pace', on: 'On pace' };
// The months to learn from: the picked ones among those given, else all of them
export function pickMonths<T extends { start: string }>(months: T[], picked: string[]) {
  const some = months.filter(m => picked.includes(m.start.slice(0, 7)));
  return some.length ? some : months;
}
