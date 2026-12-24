import { html } from '../core/html';
import { api, getAll, sleep } from '../core/api';
import { App, arr, fmtDay, money0, monthRange, spentSum, todayIso, viewPeriod, viewYM } from '../core/base';
import { billsWindow, isAsset, isLiab, lists } from '../core/lists';
import { budgetsLessRefunds, refundsIn } from '../features/refunds';
import { gettingStarted } from '../features/started';
import { nwWords } from '../features/networth';
import { budgetLimits } from '../pages/budgets';
import { comingBills } from '../pages/overview';
import { fcHorizon, forecastModel, horizonText } from '../pages/forecast';
import { FOCUS_VIEWS } from '../core/router';
import { LS, daysBetween } from '../core/helpers';
import { card, cards, delta, head, line, month, none, type Num, numbers, rows } from './parts';
import { balanceLine, billMoney, catHref, changeRows, dayPoints, dayTicks, earnedIn, late, lastMonthSoFar, running, shareRows, sharesIn, span, spentDays, spentIn, unstarted, worthLine } from './data';

/* Overview: how this month is going, what is safe to spend and what you're worth, each with its trend; where the money
   went and what is due next. A month that is over shows what was kept and what changed instead. Anything that can't wait
   (a late bill, a budget passed) is one line at the top, or not there. */
FOCUS_VIEWS[''] = async (r, paint) => {
  const L = await lists(), t = todayIso(), cur = viewPeriod(r), [vy, vm] = viewYM(r), prev = monthRange(vy, vm - 1);
  if (cur.start > t) return r.at ? undefined : paint(html`${head('Overview', month())}${unstarted(cur.label, html`<a class="link" href="#/bills">See what is due</a>`)}`);
  const live = cur.start <= t && t <= cur.end, then = live ? lastMonthSoFar(cur, prev, t) : prev, rs = refundsIn(prev.start, cur.end);
  const coreP = Promise.all([
    spentIn(cur, rs), spentIn(then, rs).catch(() => 0), earnedIn(cur, rs), sharesIn(cur, [then], rs), getAll('/bills', billsWindow()),
    live ? Promise.all([api('/budgets', { params: span(cur) }), rs]).then(([b, x]) => budgetsLessRefunds(arr(b), x)).catch(() => []) : [],
  ]);
  // Only the "over budget" line needs the amounts, and Firefly can be slow to give them: they come with the charts
  const limitsP = live ? budgetLimits(cur, L).catch(() => ({})) : Promise.resolve({});
  const slowP = Promise.all([
    Promise.all([spentDays(cur), spentDays(prev)]).catch(() => null),
    live ? forecastModel(LS.get('fcAccount', ''), fcHorizon()).catch(() => null) : null,
    coreP.then(() => App.netWorthHistory()).catch(() => null),
    limitsP,
  ]);
  if (r.at) { await Promise.all([coreP, slowP]); return; }
  const [spent, before, earned, cats, bills, budgets] = await coreP;
  const worthNow = L.own.filter(a => isAsset(a) && a.netWorth).reduce((s, a) => s + a.balance, 0) - L.own.filter(a => isLiab(a) && a.netWorth).reduce((s, a) => s + a.debt, 0);

  const build = (slow: Awaited<typeof slowP> | null) => {
    const [days, safe, worthAll, limits = {}] = slow || [], wait = (v: unknown) => (slow ? v || '' : html`<div class="sk fm-sk"></div>`) as Num['chart'];
    // Spent: this month's running total against last month's
    const len = days ? days[0].length : 0, now = days ? running(days[0]).slice(0, live ? daysBetween(cur.start, t) + 1 : len) : [], was = days ? running(days[1]) : [];
    const nums: Num[] = [{ key: 'spent', label: live ? 'Spent so far' : 'Spent', value: money0(spent), count: spent,
      sub: before ? delta(spent - before, (a, more) => a + (more ? ' more' : ' less') + ' than ' + (live ? 'this time last month' : 'in ' + prev.short)) : '',
      chart: wait(days && line('spent', dayPoints(now, cur, (d, v, i) => fmtDay(d) + '\n' + cur.short + ' ' + money0(v) + (i < was.length ? '\n' + prev.short + ' ' + money0(was[i]) : '')),
        { label: 'Spending so far against ' + prev.label, zero: true, past: { v: was, name: prev.label, now: cur.label }, len, ticks: dayTicks(cur.start, len) })) }];
    // Safe to spend while the month is running; what was kept once it is over
    if (live) nums.push({ key: 'safe', label: 'Safe to spend', bad: !!(safe && safe.short), value: slow ? (safe ? money0(safe.short ? -safe.short : safe.safe) : '—') : html`<span class="sk fm-skn"></span>`, count: safe ? (safe.short ? -safe.short : safe.safe) : undefined,
      sub: !safe ? '' : safe.short ? 'below zero on ' + fmtDay(safe.firstNeg || safe.minDate) : 'over the next ' + horizonText(safe.horizon), chart: wait(safe && balanceLine('safe', safe)) });
    else nums.push({ key: 'kept', label: 'Kept', value: money0(earned - spent), count: earned - spent, bad: earned < spent, sub: 'of ' + money0(earned) + ' earned' });
    // Net worth, as it was at the end of a month that is over
    const pts = (worthAll || []).filter(p => live || p.date <= cur.end), worth = pts.length ? pts[pts.length - 1].net : worthNow;
    nums.push({ key: 'worth', label: 'Net worth', value: money0(worth), count: worth, bad: worth < 0, sub: pts.length > 1 ? delta(worth - pts[0].net, a => a + ' over ' + nwWords(), false) : '', chart: wait(worthLine('worth', pts, p => p.net, 'Net worth')) });

    const top = cats.filter(c => c.v >= 1).slice(0, 5), moves = live ? [] : changeRows(cats, catHref(null), 'Before '), up = comingBills(bills).slice(0, 5);
    const overdue = live ? up.filter(b => b.next < t) : [], over = budgets.filter(b => { const l = (limits as Record<string, { amount: number }>)[String(b.id)]; return l && l.amount && spentSum(b) > l.amount; });
    const alerts = [
      ...(overdue.length ? [{ text: overdue.length === 1 ? overdue[0].i.name + ' is overdue' : overdue.length + ' bills are overdue', href: '#/bills' }] : []),
      ...(over.length ? [{ text: over.length === 1 ? over[0].attributes.name + ' is over budget' : over.length + ' budgets are over', href: '#/budgets' }] : []),
    ];
    return html`${head('Overview', month(), alerts)}${gettingStarted()}${numbers('overview', nums)}${cards(
      card('Where it went', top.length ? rows(shareRows(top, catHref(null), { still: !live })) : none('Nothing spent yet.'), { link: { href: '#/categories', label: 'All' } }),
      !live ? (moves.length ? card('What changed', rows(moves), { link: { href: '#/reports', label: 'Report' } }) : '') : card('Coming up', up.length ? rows(up.map(b => ({ name: b.i.name, sub: late(b.next), value: billMoney(b.amount, b.i.parts), href: '#/bills' }))) : none('Nothing due soon.'), { link: { href: '#/bills', label: 'All' } }))}`;
  };
  const quick = await Promise.race([slowP, sleep(paint.month || paint.relayout ? 2500 : 80).then(() => null)]);
  if (!quick && paint.live) paint(build(null));
  paint(build(quick || await slowP));
};
