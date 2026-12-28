import { html } from '../core/html';
import { getAll } from '../core/api';
import { apart, arrive, gone, sorry } from '../core/arrive';
import { App, fmtDay, money0, monthRange, spentSum, todayIso, viewPeriod, viewYM } from '../core/base';
import { billsWindow, isAsset, isLiab } from '../core/lists';
import { budgetsIn, refundsIn } from '../features/refunds';
import { gettingStarted } from '../features/started';
import { netWorthOn, nwWords } from '../features/networth';
import { type BudgetLimit, budgetLimits } from '../pages/budgets';
import { billMoney } from '../pages/bills';
import { comingBills } from '../pages/overview';
import { fcHorizon, forecastModel, horizonText } from '../pages/forecast';
import { FOCUS_VIEWS } from '../core/router';
import { LS, daysBetween } from '../core/helpers';
import { card, cards, delta, head, line, month, none, type Num, numbers, rows, waitChart, waitRows, waitValue } from './parts';
import { balanceLine, catHref, changeRows, dayPoints, dayTicks, earnedIn, late, lastMonthSoFar, laterSpent, running, shareRows, sharesIn, span, spentDays, spentIn, unstarted, worthLine } from './data';
import type { FFBudget } from '../core/firefly';

/* Overview: how this month is going, what is safe to spend and what you're worth, each with its trend; where the money
   went and what is due next. A month that is over shows what was kept and what changed instead. Anything that can't wait
   (a late bill, a budget passed) is one line at the top, or not there. */
FOCUS_VIEWS[''] = async (r, paint) => {
  const each = apart(paint), read = each.read, L = await each.lists(), t = todayIso(), cur = viewPeriod(r), [vy, vm] = viewYM(r), prev = monthRange(vy, vm - 1);
  if (cur.start > t) return r.at ? undefined : paint(html`${head('Overview', month())}${unstarted(cur.label, html`<a class="link" href="#/bills">See what is due</a>`)}`);
  const live = cur.start <= t && t <= cur.end, then = live ? lastMonthSoFar(cur, prev, t) : prev, rs = refundsIn(prev.start, cur.end);
  const spentP = read(spentIn(cur, rs));
  const parts = {
    spent: spentP, before: spentIn(then, rs).catch(() => 0), later: live ? laterSpent(cur) : 0, earned: read(earnedIn(cur, rs)), cats: read(sharesIn(cur, [then], rs, undefined, live)), bills: read(getAll('/bills', billsWindow())),
    budgets: (live ? read(budgetsIn(span(cur), rs)) : []) as Promise<FFBudget[]>,
    limits: (live ? read(budgetLimits(cur, L)) : {}) as Promise<Record<string, BudgetLimit>>,
    days: Promise.all([spentDays(cur), spentDays(prev)]).catch(() => null),
    safe: (live ? forecastModel(LS.get('fcAccount', ''), fcHorizon()).catch(() => null) : null) as Promise<Awaited<ReturnType<typeof forecastModel>> | null>,
    worth: live ? null : read(netWorthOn([cur.end]).then(p => p[0].net)),      // (as it was at the end of a month that is over)
    worthAll: spentP.then(() => App.netWorthHistory()).catch(() => null),
  };
  const worthNow = L.own.filter(a => isAsset(a) && a.netWorth).reduce((s, a) => s + a.balance, 0) - L.own.filter(a => isLiab(a) && a.netWorth).reduce((s, a) => s + a.debt, 0);

  await arrive(r, paint, parts, ['spent', 'earned'], ({ spent, before = 0, later = 0, earned, cats: shares, bills, budgets = [], limits = {}, days, safe, worth: then, worthAll }) => {
    const cats = shares || [], wait = (got: unknown, v: unknown) => (got === undefined ? waitChart : v || '') as Num['chart'];
    // Spent: this month's running total against last month's
    const len = days ? days[0].length : 0, now = days ? running(days[0]).slice(0, live ? daysBetween(cur.start, t) + 1 : len) : [], was = days ? running(days[1]) : [];
    const lost = 'can’t be loaded right now', nums: Num[] = [{ key: 'spent', label: live ? 'Spent so far' : 'Spent', value: gone(spent) ? '—' : money0(spent), count: gone(spent) ? undefined : spent,
      sub: gone(spent) ? lost : before ? delta(spent - later - before, (a, more) => a + (more ? ' more' : ' less') + ' than ' + (live ? 'this time last month' : 'in ' + prev.short)) : '',
      chart: wait(days, days && line('spent', dayPoints(now, cur, (d, v, i) => fmtDay(d) + '\n' + cur.short + ' ' + money0(v) + (i < was.length ? '\n' + prev.short + ' ' + money0(was[i]) : '')),
        { label: 'Spending so far against ' + prev.label, zero: true, past: { v: was, name: prev.label, now: cur.label }, len, ticks: dayTicks(cur.start, len) })) }];
    // Safe to spend while the month is running; what was kept once it is over
    if (live) nums.push({ key: 'safe', label: 'Safe to spend', bad: !!(safe && safe.short), value: safe === undefined ? waitValue : safe ? money0(safe.short ? -safe.short : safe.safe) : '—', count: safe ? (safe.short ? -safe.short : safe.safe) : undefined,
      sub: safe === null ? 'can’t be worked out right now' : !safe ? '' : safe.short ? 'below zero on ' + fmtDay(safe.firstNeg || safe.minDate) : 'over the next ' + horizonText(safe.horizon), chart: wait(safe, safe && balanceLine('safe', safe)) });
    else if (gone(spent, earned)) nums.push({ key: 'kept', label: 'Kept', value: '—', sub: lost });
    else nums.push({ key: 'kept', label: 'Kept', value: money0(earned - spent), count: earned - spent, bad: earned < spent, sub: 'of ' + money0(earned) + ' earned' });
    // Net worth, as it was at the end of a month that is over
    const pts = (worthAll || []).filter(p => live || p.date <= cur.end), worth = live ? worthNow : then ?? 0, worthLost = !live && (then == null || gone(then));
    nums.push(worthLost ? { key: 'worth', label: 'Net worth', value: then === undefined ? waitValue : '—', sub: then === undefined ? '' : lost } : { key: 'worth', label: 'Net worth', value: money0(worth), count: worth, bad: worth < 0, sub: pts.length > 1 ? delta(worth - pts[0].net, a => a + ' over ' + nwWords(live ? undefined : Math.max(1, Math.round(daysBetween(pts[0].date, cur.end) / 30.44))), false) : '', chart: wait(worthAll, worthLine('worth', pts, p => p.net, 'Net worth')) });

    const top = cats.filter(c => c.v >= 1).slice(0, 5), moves = live ? [] : changeRows(cats, catHref(null), 'Before '), up = comingBills(bills || []).slice(0, 5);
    const overdue = live ? up.filter(b => b.next < t) : [], over = budgets.filter(b => { const l = limits[String(b.id)]; return l && l.amount && spentSum(b) > l.amount; });
    const alerts = [
      ...(overdue.length ? [{ text: overdue.length === 1 ? overdue[0].i.name + ' is overdue' : overdue.length + ' bills are overdue', href: '#/bills' }] : []),
      ...(over.length ? [{ text: over.length === 1 ? over[0].attributes.name + ' is over budget' : over.length + ' budgets are over', href: '#/budgets' }] : []),
    ];
    paint(html`${head('Overview', month(), alerts)}${gettingStarted()}${numbers('overview', nums)}${cards(
      card('Where it went', gone(shares) ? sorry() : !shares ? waitRows : top.length ? rows(shareRows(top, catHref(null), { still: !live })) : none('Nothing spent yet.'), { link: { href: '#/categories', label: 'All' } }),
      !live ? (moves.length ? card('What changed', rows(moves), { link: { href: '#/reports', label: 'Report' } }) : '')
        : card('Coming up',
          gone(bills) ? sorry() : !bills ? waitRows
            : up.length ? rows(up.map(b => ({ name: b.i.name, sub: late(b.next), value: billMoney(b.amount, b.due, money0), href: '#/bills', ctx: '#/transactions?bill=' + (b.due[0] || b.i.parts[0]).id })))
            : none('Nothing due soon.'),
          { link: { href: '#/bills', label: 'All' } }))
      }`);
  });
  await each.settle();
};
