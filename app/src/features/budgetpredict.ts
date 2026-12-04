/* Where a budget's month is heading, from its day-by-day spending: each earlier month says how much of it was gone by
   this day and what was still spent after it, so rent on the 1st isn't read as a month of rent every day.
   Pure logic, tested in test/budgetpredict.test.ts. */
import { median, monthEnd } from './predict';
import { sum } from '../core/helpers';

export type Outlook = {
  ahead: number | null;                 // expected month-end total
  lo: number | null; hi: number | null; // likely range, from how far off the same method was on earlier months
  share: number;                        // share of a usual month spent by this day
  history: boolean;                     // worked out from earlier months, not a straight line
};
// past: daily spending of earlier months, newest first. gone: days of this month so far, today included.
export function budgetOutlook(spent: number, gone: number, len: number, past: number[][]): Outlook {
  const used = past.filter(p => sum(p) > 0), even = len ? Math.min(1, gone / len) : 0;
  const share = used.length >= 2 ? median(used.map(p => gone >= len ? 1 : sum(p.slice(0, gone)) / sum(p))) : even;
  const e = used.length >= 2 ? monthEnd(spent, gone, len, used) : null;
  if (e) return { ahead: e.mid, lo: e.lo, hi: e.hi, share, history: true };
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
