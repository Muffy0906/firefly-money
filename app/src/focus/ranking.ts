import { money0, monthRange, todayIso, viewPeriod, viewYM } from '../core/base';
import { arrive } from '../core/arrive';
import type { Paint, RouteInfo } from '../core/router';
import { refundsIn } from '../features/refunds';
import { type By, type Share, earnedIn, lastMonthSoFar, laterSpent, monthBars, sharesIn, spentIn, sumsOf, usualOf } from './data';
import { delta, monthsTo, type Num, waitChart } from './parts';

/* What a month's money went on, or came from: the total with a bar for each of the last twelve months, then every name
   behind it, the biggest first. Categories, payees and income sources are all this page. */
export type Ranked = { nums: Num[], on: Share[], none: string };
// draw: called with the month's figures as soon as they are in, and again with the twelve months behind them
export async function ranking(r: RouteInfo, paint: Paint, out: boolean, by: By, draw: (d: Ranked) => void) {
  const cur = viewPeriod(r), [vy, vm] = viewYM(r), t = todayIso(), live = cur.start <= t && t <= cur.end, prev = monthRange(vy, vm - 1), before = live ? lastMonthSoFar(cur, prev, t) : prev;
  const ms = monthsTo(vy, vm, 12), rs = refundsIn(ms[0].start, cur.end), all = out ? spentIn : earnedIn, did = out ? 'Spent' : 'Earned';
  if (cur.start > t) { if (!r.at) draw({ nums: [], on: [], none: cur.label + ' hasn’t started yet.' }); return; }
  const parts = { xs: sharesIn(cur, [before], rs, by, live), year: sumsOf(ms, out ? 'withdrawal' : 'deposit').catch(() => null), total: all(cur, rs), was: all(before, rs).catch(() => 0), later: live && out ? laterSpent(cur) : 0 };
  await arrive(r, paint, parts, ['xs', 'total'], ({ xs, year, total, was, later = 0 }) => {
  const sums = year && [...year.slice(0, 11), total];
  const usual = sums ? usualOf(sums) : 0;
  const nums: Num[] = [
    { key: 'now', label: live && out ? 'Spent so far' : did, value: money0(total), count: total,
      sub: was && (out || !live) ? delta(total - later - was, (a, more) => a + (more ? ' more' : ' less') + ' than ' + (live ? 'this time last month' : 'in ' + prev.short), out) : '',
      chart: sums && sums.some(v => v) ? monthBars(ms.map((m, i) => ({ ...m, v: sums[i] })), v => did + ' ' + money0(v), did + ' each month') : year === undefined ? waitChart : '' },
    ...(usual >= 1 ? [{ key: 'usual', label: 'Usual month', value: money0(usual), count: usual }] : []),
  ];
  draw({ nums, on: xs.filter(x => Math.abs(x.v) >= .5), none: out ? 'Nothing spent yet.' : 'Nothing earned yet.' });
  });
}
