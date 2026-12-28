import { html } from '../core/html';
import { type Range, fmtDate, money0, monthOf, monthRange, parseIso, todayIso, txHref } from '../core/base';
import { arrive } from '../core/arrive';
import { backLink } from '../core/dom';
import { lists } from '../core/lists';
import { FOCUS_VIEWS } from '../core/router';
import { refundsIn } from '../features/refunds';
import { compareRange, reportRange } from '../pages/reports';
import { card, cards, head, month, monthsTo, none, type Num, numbers, rows, waitChart, waitRows } from './parts';
import { type MonthBar, against, catHref, changeRows, earnedIn, lastMonthSoFar, laterSpent, monthBars, shareRows, sharesIn, type Span, spentIn, sumsOf, unstarted } from './data';

/* Reports: what was kept, earned and spent, each beside the months before it, then what moved the most and where it all went.
   A longer range (from a link or a saved report) reads the same way over its own months. */
FOCUS_VIEWS.reports = async (r, paint) => {
  await lists();
  const R = reportRange(r.q), M = R.month, t = todayIso(), live = !!M && M.start <= t && t <= M.end, name = M ? M.label : fmtDate(R.start) + ' – ' + fmtDate(R.end);
  const top = M ? head('Reports', month()) : html`${backLink('#/reports', 'Reports')}${head(name)}`;
  if (R.start > t) return paint(html`${top}${unstarted(name)}`);
  const ms = M ? monthsTo(M.y, M.m, 12) : monthsIn(R), prior = M ? null : compareRange(R.start, R.end, 'prev');
  // A month is set against the three before it (their average), up to the same day while it is still going; a longer range against the one before it
  const was: Span[] = M ? [1, 2, 3].map(k => { const p = monthRange(M.y, M.m - k); return live ? lastMonthSoFar(M, p, t) : p; }) : prior ? [prior] : [];
  const rs = refundsIn([ms[0].start, ...was.map(w => w.start)].sort()[0], R.end);
  const parts = { earned: earnedIn(R, rs), spent: spentIn(R, rs), inBy: sumsOf(ms, 'deposit').catch(() => null), outBy: sumsOf(ms, 'withdrawal').catch(() => null), shares: sharesIn(R, was, rs, undefined, live), later: live ? laterSpent(M) : 0, cameIn: Promise.all(live ? [] : was.map(w => earnedIn(w, rs).catch(() => 0))) };
  await arrive(r, paint, parts, ['earned', 'spent'], ({ earned, spent, inBy, outBy, shares, cameIn = [], later = 0 }) => {
  const cats = shares || [], last = (by: number[] | null | undefined, v: number) => by && (M ? [...by.slice(0, 11), v] : by), earnedBy = last(inBy, earned), spentBy = last(outBy, spent);
  const kept = earned - spent, usually = cats.reduce((s, c) => s + c.was, 0), some = cameIn.filter(v => v), typical = some.reduce((s, v) => s + v, 0) / (some.length || 1), what = M ? 'usual' : 'before';
  const chart = (v: ((i: number) => number) | null | undefined, did: string) => {
    if (ms.length < 2) return '';
    if (!v) return v === undefined ? waitChart : '';
    const xs: MonthBar[] = ms.map((m, i) => ({ ...m, v: v(i) }));
    return xs.some(x => x.v) ? monthBars(xs, n => did + ' ' + money0(n), did + ' each month', M ? {} : { go: (_, i) => 'report:' + ms[i].start + ':' + ms[i].end, on: -1 }) : '';
  };
  const nums: Num[] = [
    { key: 'kept', label: 'Kept', value: money0(kept), count: kept, bad: kept < 0,
      sub: earned > 0 && kept >= 0 ? Math.round(kept / earned * 100) + '% of income' : '',
      chart: chart(earnedBy && spentBy ? (i => earnedBy[i] - spentBy[i]) : inBy === undefined || outBy === undefined ? undefined : null, 'Kept') },
    { key: 'earned', label: 'Earned', value: money0(earned), count: earned, sub: typical >= 1 ? against(earned - typical, what, false) : '', chart: chart(earnedBy && (i => earnedBy[i]), 'Earned') },
    { key: 'spent', label: 'Spent', value: money0(spent), count: spent, sub: usually >= 1 ? against(spent - later - usually, what) : '', chart: chart(spentBy && (i => spentBy[i]), 'Spent') },
  ];
  const link = catHref(M ? null : R), moves = changeRows(cats, link, M ? 'Usually ' : 'Before '), most = cats.filter(c => c.v >= 1).slice(0, 5);
  paint(html`${top}${numbers('reports', nums)}${cards(
    usually >= 1 ? card('What changed', moves.length ? rows(moves) : none('About the same as usual.')) : '',
    card('Where it went', !shares ? waitRows : most.length ? rows(shareRows(most, link, { still: true })) : none('Nothing spent yet.'), M ? { link: { href: '#/categories', label: 'All' } } : { link: { href: txHref({ type: 'withdrawal' }, R), label: 'All' } }))}`);
  });
};
// The months a longer range covers, cut to its first and last day
function monthsIn(x: Range) {
  const out: ReturnType<typeof monthRange>[] = [], [y, m] = monthOf(parseIso(x.start));
  for (let k = 0; k < 36; k++) { const p = monthRange(y, m + k); if (p.start > x.end) break; out.push({ ...p, start: p.start < x.start ? x.start : p.start, end: p.end > x.end ? x.end : p.end }); }
  return out;
}
