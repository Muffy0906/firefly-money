import { money0, monthRange, todayIso, viewPeriod, viewYM } from '../core/base';
import type { RouteInfo } from '../core/router';
import { refundsIn } from '../features/refunds';
import { type By, earnedIn, lastMonthSoFar, monthBars, sharesIn, spentIn, sumsOf, usualOf } from './data';
import { delta, monthsTo, type Num } from './parts';

/* What a month's money went on, or came from: the total with a bar for each of the last twelve months, then every name
   behind it, the biggest first. Categories, payees and income sources are all this page. */
export async function ranking(r: RouteInfo, out: boolean, by: By) {
  const cur = viewPeriod(r), [vy, vm] = viewYM(r), t = todayIso(), live = cur.start <= t && t <= cur.end, prev = monthRange(vy, vm - 1), before = live ? lastMonthSoFar(cur, prev, t) : prev;
  const ms = monthsTo(vy, vm, 12), rs = refundsIn(ms[0].start, cur.end), all = out ? spentIn : earnedIn, did = out ? 'Spent' : 'Earned';
  if (cur.start > t) return { nums: [], on: [], none: cur.label + ' hasn’t started yet.' };
  const [xs, sums, total, was] = await Promise.all([sharesIn(cur, [before], rs, by), sumsOf(ms, out ? 'withdrawal' : 'deposit').catch(() => null), all(cur, rs), all(before, rs).catch(() => 0)]);
  if (sums) sums[11] = total;
  const usual = sums ? usualOf(sums) : 0;
  const nums: Num[] = [
    { key: 'now', label: live && out ? 'Spent so far' : did, value: money0(total), count: total,
      sub: was && (out || !live) ? delta(total - was, (a, more) => a + (more ? ' more' : ' less') + ' than ' + (live ? 'this time last month' : 'in ' + prev.short), out) : '',
      chart: sums && sums.some(v => v) ? monthBars(ms.map((m, i) => ({ ...m, v: sums[i] })), v => did + ' ' + money0(v), did + ' each month') : '' },
    ...(usual >= 1 ? [{ key: 'usual', label: 'Usual month', value: money0(usual), count: usual }] : []),
  ];
  return { nums, on: xs.filter(x => x.v >= .5), none: out ? 'Nothing spent yet.' : 'Nothing earned yet.' };
}
