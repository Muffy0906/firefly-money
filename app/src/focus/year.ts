import { html } from '../core/html';
import { fmtD, isoDate, money0, todayIso, txHref } from '../core/base';
import { arrive } from '../core/arrive';
import { ICON_NEXT, ICON_PREV } from '../core/dom';
import { lists } from '../core/lists';
import { FOCUS_VIEWS } from '../core/router';
import { refundsIn } from '../features/refunds';
import { isCashOut } from '../pages/year';
import { card, cards, head, none, type Num, numbers, rows, waitChart, waitRows } from './parts';
import { type Share, BY_PAYEE, type MonthBar, against, catHref, earnedIn, monthBars, shareRows, sharesIn, spentIn, sumsOf } from './data';

/* Year in Money, as a page instead of a story: what the year kept, earned and spent month by month, and where it went. */
FOCUS_VIEWS.year = async (r, paint) => {
  await lists();
  const t = todayIso(), thisY = +t.slice(0, 4), y = Math.min(thisY, Math.max(1990, +r.q.y || thisY)), done = y < thisY, x = { start: y + '-01-01', end: done ? y + '-12-31' : t };
  const last = { start: y - 1 + '-01-01', end: done ? y - 1 + '-12-31' : y - 1 + (t.slice(5) === '02-29' ? '-02-28' : t.slice(4)) }, rs = refundsIn(last.start, x.end);
  const ms = Array.from({ length: 12 }, (_, i) => ({ y, m: i, start: isoDate(new Date(y, i, 1, 12)), end: [isoDate(new Date(y, i + 1, 0, 12)), x.end].sort()[0], short: fmtD(new Date(y, i, 15), { month: 'short' }), label: fmtD(new Date(y, i, 15), { month: 'long', year: 'numeric' }) }));
  const parts = { earned: earnedIn(x, rs), spent: spentIn(x, rs), wasEarned: earnedIn(last, rs).catch(() => 0), wasSpent: spentIn(last, rs).catch(() => 0),
    earnedBy: sumsOf(ms, 'deposit').catch(() => null), spentBy: sumsOf(ms, 'withdrawal').catch(() => null), cats: sharesIn(x, [last], rs), places: sharesIn(x, [last], rs, BY_PAYEE).catch(() => []) };
  await arrive(r, paint, parts, ['earned', 'spent'], ({ earned, spent, wasEarned, wasSpent, earnedBy, spentBy, cats, places = [] }) => {
  const kept = earned - spent, what = done ? 'the year before' : 'last year';
  const chart = (v: ((i: number) => number) | null | undefined, did: string) => {
    if (!v) return v === undefined ? waitChart : '';
    const xs: MonthBar[] = ms.map((m, i) => ({ ...m, v: m.start > t ? 0 : v(i) }));
    return xs.some(m => m.v) ? monthBars(xs, n => did + ' ' + money0(n), did + ' each month', { go: (_, i) => 'report:' + ms[i].start + ':' + ms[i].end, on: done ? -1 : +t.slice(5, 7) - 1 }) : '';
  };
  const nums: Num[] = [
    { key: 'kept', label: 'Kept', value: money0(kept), count: kept, bad: kept < 0,
      sub: earned > 0 && kept >= 0 ? Math.round(kept / earned * 100) + '% of income' : '',
      chart: chart(earnedBy && spentBy ? (i => earnedBy[i] - spentBy[i]) : earnedBy === undefined || spentBy === undefined ? undefined : null, 'Kept') },
    { key: 'earned', label: 'Earned', value: money0(earned), count: earned, sub: wasEarned ? against(earned - wasEarned, what, false) : '', chart: chart(earnedBy && (i => earnedBy[i]), 'Earned') },
    { key: 'spent', label: 'Spent', value: money0(spent), count: spent, sub: wasSpent ? against(spent - wasSpent, what) : '', chart: chart(spentBy && (i => spentBy[i]), 'Spent') },
  ];
  const to = (n: number) => html`href="#/year${n === thisY ? '' : '?y=' + n}" aria-label="${n}"`, few = (xs: Share[]) => xs.filter(c => c.v >= 1).slice(0, 5);
  const top = few(cats || []), shops = few(places.filter(p => p.name && !isCashOut({ destination_name: p.name })));
  paint(html`${
    head('Year in Money', html`<div class="month"><a class="round" ${to(y - 1)}>${ICON_PREV}</a><span>${y}</span>${
      done ? html`<a class="round" ${to(y + 1)}>${ICON_NEXT}</a>`
        : html`<button type="button" class="round" aria-label="${y + 1}" disabled>${ICON_NEXT}</button>`
      }</div>`)
    }${
    numbers('year', nums)}${cards(
    card('Where it went', !cats ? waitRows : top.length ? rows(shareRows(top, catHref(x))) : none('Nothing spent yet.'), { link: { href: txHref({ type: 'withdrawal' }, x), label: 'All' } }),
    shops.length ? card('Top places', rows(shareRows(shops, p => '#/account/' + p.id + '?start=' + x.start + '&end=' + x.end))) : '')}`);
  });
};
