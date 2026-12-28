import { type Html, html } from '../core/html';
import { READ_MS, api, getAll, sleep } from '../core/api';
import { arrive } from '../core/arrive';
import { App, PAGE_SIZE, S, arr, cents, fmtD, fmtDate, fmtDay, money, money0, monthOf, parseIso, todayIso, viewPeriod, viewYM } from '../core/base';
import { backLink, head as pageHead, onPhone } from '../core/dom';
import { type Group, type Split, normGroup } from '../core/feed';
import { FOCUS_VIEWS, hashWith, loadLazy, type Paint, type RouteInfo } from '../core/router';
import { addDays, daysBetween } from '../core/helpers';
import { type Lists, billsWindow, lists } from '../core/lists';
import { amountQuery } from '../features/amountquery';
import { nameRow } from '../features/namesearch';
import { movesIn } from '../features/flows';
import { refundsIn, spentRows } from '../features/refunds';
import { billAmount, billOnce, nextBillDate } from '../pages/bills';
import type { BMonth } from '../features/budgetinsight';
import { type BudgetLimit, budgetHistory, budgetLimits } from '../pages/budgets';
import { type TxScope, rangePeriod, txBar, txRange, txScope } from '../pages/transactions';
import { arrow, bars, delta, editBtn, feed, head, iconLink, month, monthsTo, type Num, numbers, waitChart, waitValue } from './parts';
import { dayTicks, earnedIn, inList, monthBars, perDay, spentDays, spentIn, usualOf } from './data';
import type { FFBill, FFGroup } from '../core/firefly';

/* Transactions: what the month came to over its spending day by day, then the list with only who, what for and how much.
   One category, budget, tag or bill is a page of its own: its trend over the last year and what it is made of. */
FOCUS_VIEWS.transactions = async (r, paint) => {
  const L = await lists(), q = r.q, type = q.type || 'all', search = (q.search || '').trim();
  const range = r.at ? null : txRange(q), cur = range ? rangePeriod(range.start, range.end) : viewPeriod(r), sc = txScope(q, L);
  if (q.view === 'map' && !search) return mapPage(r, paint, sc);
  if (sc.kind && !search) return onePage(r, paint, L, sc);
  const query = amountQuery(search) + (type !== 'all' ? ' transaction_type:' + type : '');
  const load = (pg: number) => search ? api('/search/transactions', { params: { query, search: query, page: pg, limit: PAGE_SIZE } })
    : api('/transactions', { params: { start: cur.start, end: cur.end, type, page: pg, limit: PAGE_SIZE } });
  // (figures that can't be read are left out, as on the usual page: the list is what this one is for)
  const topP = search ? null : top(cur).catch(() => '' as const), res = await load(1);
  if (r.at) { await topP; return; }
  const found = search ? nameRow(search, L) : '', groups = arr(res).map(normGroup), pages = (res && res.meta && res.meta.pagination && res.meta.pagination.total_pages) || 1;
  const build = (nums: Html | '' | null) => {
    if (paint.live) { S.txPage = groups; S.feed = { next: 2, pages, opts: {}, more: async n => arr(await load(n)).map(normGroup) }; }
    const early = !search && !groups.length && cur.start > todayIso(), none = search ? (found ? 'No transaction says that. Try one of the matches above.' : 'No match. Try a shorter search.') : early ? cur.label + ' hasn’t started yet.' : 'A quiet month so far.';
    const bar = range ? '' : txBar(search, type), barFirst = !!bar && onPhone();     // as on the usual page
    return html`${range ? backLink('#/transactions', 'Transactions') : ''}${
      head(search ? 'Search results' : range ? cur.label : 'Transactions',
        search || range ? '' : html`${iconLink('map', 'Map', hashWith({ view: 'map', type: '', page: '' }))}${month()}`, [], barFirst ? bar || undefined : undefined)
      }${
      search || early ? '' : nums ?? html`<section class="panel fm-top fm-tight"><div class="sk fm-sk"></div></section>`}${barFirst ? '' : bar}${
      found}${feed(groups, { empty: none, more: pages > 1 })}`;
  };
  const quick = search ? null : await Promise.race([topP, sleep(Math.min(READ_MS, paint.wait ?? 300)).then(() => null)]);
  if (quick == null && (search || paint.live)) paint(build(null));
  if (topP) paint(build(quick ?? await topP));
};
// Spent, earned and kept in the period, and a bar for each day's spending: pressing one goes to that day in the list
async function top(x: { start: string, end: string }): Promise<Html> {
  const rs = refundsIn(x.start, x.end), n = daysBetween(x.start, x.end) + 1;
  const [spent, earned, days] = await Promise.all([spentIn(x, rs), earnedIn(x, rs), n > 1 && n <= 45 ? spentDays(x).catch(() => null) : null]);
  const chart = days && bars(days.map((v, i) => {
    const d = addDays(x.start, i), name = fmtD(d, { weekday: 'short', month: 'short', day: 'numeric' });
    return { label: name, v, tip: name + '\n' + (v ? money0(v) + ' spent' : 'Nothing spent'), go: 'day:' + d };
  }), { label: 'Spending each day', thin: true, low: true, ticks: dayTicks(x.start, n) });
  return numbers('transactions', [
    { key: 'spent', label: 'Spent', value: money0(spent), count: spent, chart: chart || '' },
    { key: 'earned', label: 'Earned', value: money0(earned), count: earned },
    { key: 'kept', label: 'Kept', value: money0(earned - spent), count: earned - spent, bad: earned < spent },
  ], { tight: true });
}

/* ---------- One category, budget, tag or bill ---------- */
const FROM: Record<string, [string, string]> = { category: ['#/categories', 'Categories'], tag: ['#/categories', 'Categories'], budget: ['#/budgets', 'Budgets'], bill: ['#/bills', 'Bills'] };
const PER = 50;
async function onePage(r: RouteInfo, paint: Paint, L: Lists, sc: TxScope) {
  // Its last twelve months, up to the one in view, are asked for at once: the bars add them up and the list is cut from them
  const range = r.at ? null : txRange(r.q), cur = range ? rangePeriod(range.start, range.end) : viewPeriod(r), [vy, vm] = range ? monthOf(parseIso(range.end)) : viewYM(r);
  const ms = monthsTo(vy, vm, 12), known = sc.name !== '#' + sc.id, budget = sc.kind === 'budget' && known, per = monthsTo(vy, vm, 1)[0];
  // What it came to is added up as everywhere else: refunds off spending, and one-offs left out when Settings says so. What comes in counts apart
  const from = cur.start < ms[0].start ? cur.start : ms[0].start, to = cur.end > ms[11].end ? cur.end : ms[11].end;
  const mine = (s: Split) => !known || (sc.kind === 'category' ? s.category === sc.name : sc.kind === 'budget' ? s.budget_id === sc.id : sc.kind === 'bill' ? s.bill_id === sc.id : s.tags.includes(sc.name));
  const flows = sc.kind === 'bill' || !known ? null : (async () => {
    const rs = refundsIn(from, to), [spent, got, back] = await Promise.all([spentRows(from, to, '', rs), sc.kind === 'budget' ? [] : movesIn('deposit', from, to), rs]), refund = new Set(back.map(x => x.jid));
    if (!got) return null;      // (more than can be loaded: the list's own sum then)
    return { spent: spent.filter(mine), got: got.filter(s => mine(s) && !refund.has(s.jid)) };
  })();
  const parts = {
    flows, res: getAll<FFGroup>(sc.endpoint, { start: cur.start < ms[0].start ? cur.start : ms[0].start, end: cur.end > ms[11].end ? cur.end : ms[11].end }),
    bill: (sc.kind === 'bill' && known ? getAll('/bills', billsWindow()).then(bs => bs.find(b => String(b.id) === sc.id) || null).catch(() => null) : null) as Promise<FFBill | null>,
    history: (budget ? budgetHistory(vy, vm, 6, L).then(h => h[sc.id] || null).catch(() => null) : null) as Promise<BMonth[] | null>,
    limits: (budget ? budgetLimits(per, L).catch(() => null) : null) as Promise<Record<string, BudgetLimit> | null>,
  };
  await arrive(r, paint, parts, ['res', 'bill', 'flows'], ({ res, bill, history, limits, flows }) => {
  const groups = res.map(normGroup).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  // Only this one's part of a transaction split over several
  const out = (gs: Group[]) => gs.reduce((t, g) => t + g.splits.reduce((k, s) => k + (mine(s) ? s.type === 'withdrawal' ? s.amount : s.type === 'deposit' ? -s.amount : 0 : 0), 0), 0);
  const inside = (x: { start: string, end: string }) => groups.filter(g => { const d = String(g.date).slice(0, 10); return d >= x.start && d <= x.end; });
  // A category or tag that money only comes in under reads as money in
  const inc = flows ? !flows.spent.length && flows.got.length > 0 : ms.reduce((t, m) => t + out(inside(m)), 0) < 0, v = (n: number) => inc ? -n : n;
  const come = (x: { start: string, end: string }) => flows ? cents(v((inc ? flows.got : flows.spent).filter(s => s.date >= x.start && s.date <= x.end).reduce((k, s) => k + s.amount, 0))) : out(inside(x));
  const sums = ms.map(come), year = sums.reduce((t, v) => t + v, 0);
  const t = todayIso(), live = !range && cur.start <= t && t <= cur.end, lim = limits && limits[sc.id], at = bill && bill.attributes;
  const now = v(come(cur)), did = inc ? 'Received' : 'Spent', list = sc.kind === 'bill' ? groups : inside(cur);
  const usual = v(usualOf(sums));
  const chart = history === undefined ? waitChart : history && history.some(m => m.limit > 0)
    ? monthBars(history.map(m => ({ short: m.short, label: m.label, y: +m.start.slice(0, 4), m: +m.start.slice(5, 7) - 1, v: m.spent })),
      n => 'Spent ' + money0(n), 'Spent each month',
      { limit: history.map(m => m.limit || null), limitName: 'Budget', name: 'Spent',
        tip: i => 'Spent ' + money0(history[i].spent) + (history[i].limit ? ' of ' + money0(history[i].limit) : '') })
    : monthBars(ms.map((m, i) => ({ ...m, v: v(sums[i]) })), n => did + ' ' + money0(n), did + ' each month', at ? inList(ms) : {});
  const paid = at ? groups.map(g => out([g])) : [], next = at ? nextBillDate(at, t) : null;
  const spentNum: Num = { key: 'spent', label: live && !inc ? 'Spent so far' : did, value: money0(now), count: now, chart, sub: range ? cur.label : usual >= 1 && !live ? delta(now - usual, (a, more) => a + (more ? ' more' : ' less') + ' than usual', !inc) : '' };
  const nums: Num[] = at ? [
    { key: 'spent', label: 'Last 12 months', value: money0(v(year)), count: v(year), chart },
    { key: 'each', label: billOnce(at) ? 'One time' : 'Last paid', value: money(paid[0] || billAmount(at)),
      sub: paid.length > 1 && Math.abs(paid[0] - paid[1]) >= .01 ? html`${arrow(paid[0] > paid[1], paid[0] > paid[1])}${
        money(Math.abs(paid[0] - paid[1])) + (paid[0] > paid[1] ? ' more' : ' less') + ' than before'}` : '' },
    { key: 'next', label: 'Next payment', value: next ? (daysBetween(t, next) < 300 ? fmtDay : fmtDate)(next) : '—' },
  ] : lim && lim.amount ? [
    { key: 'left', label: now > lim.amount ? 'Over budget' : 'Left', value: money0(Math.abs(lim.amount - now)), count: Math.abs(lim.amount - now), bad: now > lim.amount, chart, sub: live && now < lim.amount ? perDay(lim.amount - now, daysBetween(t, cur.end) + 1) : '' },
    { key: 'spent', label: 'Spent', value: money0(now), count: now },
  ] : [spentNum, ...(usual >= 1 ? [{ key: 'usual', label: 'Usual month', value: money0(usual), count: usual }] : [])];
  // A budget's amount for the month is set here, in place
  if (budget && !range)
    nums.push({ key: 'limit', label: 'Budget for ' + cur.short,
      value: limits === undefined ? waitValue
        : html`<input class="inline num" type="number" min="0" step="1" placeholder="Set…" value="${
          lim && lim.amount ? lim.amount : ''}" data-onchange="App.setLimit('${sc.id}', this)" aria-label="Budget for ${sc.name}">` });
  if (paint.live) {
    S.feed = { next: 2, pages: Math.ceil(list.length / PER), opts: {}, more: async n => list.slice((n - 1) * PER, n * PER) };
    if (limits) S.budgetLimits = limits;
    if (bill) S.billCache = { ...S.billCache, [sc.id]: at! };
  }
  const edit = !known ? '' : sc.kind === 'category' ? editBtn(html`data-onclick="App.categoryForm('${sc.id}')"`) : sc.kind === 'budget' ? editBtn(html`data-onclick="App.budgetForm('${sc.id}')"`) : sc.kind === 'bill' ? editBtn(html`data-onclick="App.billForm('${sc.id}')"`) : '';
  paint(html`${backLink(...FROM[sc.kind])}${head(sc.name, html`${range || at ? '' : month()}${edit}`)}${numbers('one', nums)}${feed(list.slice(0, PER), { empty: at ? 'Nothing in the last 12 months.' : 'Nothing in ' + cur.label + '.', more: list.length > PER })}`);
  });
}

/* ---------- The map ---------- */
async function mapPage(r: RouteInfo, paint: Paint, sc: TxScope) {
  if (r.at) return;
  const range = txRange(r.q), cur = range ? rangePeriod(range.start, range.end) : viewPeriod(r);
  const [groups] = await Promise.all([getAll<FFGroup>(sc.endpoint, { start: cur.start, end: cur.end, type: 'withdrawal' }), loadLazy()]);
  return App.txMap(groups.map(normGroup), cur.label, !!paint.live, (sum, body) => paint(html`${pageHead(sc.name || (range ? cur.label : 'Map'), sum, html`${iconLink('viewlist', 'List', hashWith({ view: '' }))}${range ? '' : month()}`)}${body}`));
}
