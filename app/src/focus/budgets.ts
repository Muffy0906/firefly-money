import { type Html, html } from '../core/html';
import { api } from '../core/api';
import { arrive } from '../core/arrive';
import { S, arr, money0, sumDiff, todayIso, viewPeriod, viewYM } from '../core/base';
import { emptyState } from '../core/dom';
import { FOCUS_VIEWS } from '../core/router';
import { budgetAlert, daysBetween } from '../core/helpers';
import { lists } from '../core/lists';
import { budgetsLessRefunds, insight, refundsIn } from '../features/refunds';
import { pickMonths } from '../features/budgetpredict';
import { LS } from '../core/helpers';
import { budgetHistory, budgetLimits, budgetPace, normBudget } from '../pages/budgets';
import { card, head, line, month, more, type Num, numbers, type Row, rows, waitChart } from './parts';
import { dayPoints, dayTicks, monthBars, perDay, running, span } from './data';

/* Budgets: what is left for the month against how fast it is going, then each budget with the ones nearest their amount first. */
FOCUS_VIEWS.budgets = async (r, paint) => {
  const L = await lists(), cur = viewPeriod(r), [vy, vm] = viewYM(r), t = todayIso(), rs = refundsIn(cur.start, cur.end);
  const live = cur.start <= t && t <= cur.end, future = cur.start > t;
  // The amounts and the history are the slow ones (Firefly adds up what was spent against each amount)
  const parts = {
    res: Promise.all([api('/budgets', { params: span(cur) }), rs]).then(([b, x]) => budgetsLessRefunds(arr(b), x, cur)), limits: budgetLimits(cur, L),
    outside: insight('/insight/expense/no-budget', span(cur), rs).then(sumDiff).catch(() => 0), history: budgetHistory(vy, vm, 6, L).catch(() => null),
  };
  await arrive(r, paint, parts, ['res'], ({ res, limits, outside = 0, history }) => {
  const all = arr(res).map(b => normBudget(b, limits || {})), on = all.filter(b => b.active), set = on.filter(b => b.lim && b.lim.amount), unset = on.filter(b => !b.lim || !b.lim.amount);
  if (paint.live) { if (limits) S.budgetLimits = limits; S.budgetCache = Object.fromEntries(all.map(b => [b.id, b])); }
  const add = { label: 'New budget', click: html`data-onclick="App.budgetForm()"` };
  if (!on.length)
    return paint(html`${head('Budgets', month())}<section class="panel">${
      emptyState('budgets', 'No budgets yet', 'Give a category a monthly limit and see how fast you are using it, with a warning before you go over.',
        html`<button class="btn primary" data-onclick="App.budgetForm()">+ New budget</button>`)
      }</section>`);

  const total = set.reduce((s, b) => s + b.lim!.amount, 0), spent = set.reduce((s, b) => s + b.spent, 0), left = total - spent;
  // No amounts yet: what each budget has spent, and room for the rest
  if (!limits)
    return paint(html`${
      head('Budgets', month())
      }<section class="panel fm-top"><div class="fm-nums fm-n1"><div class="fm-num"><span class="fm-k">Spent</span><strong class="big num">${
      money0(on.reduce((s, b) => s + b.spent, 0))}</strong></div></div>${waitChart}</section>${
      card('Your budgets', rows(on.map(b => ({ name: b.name, value: money0(b.spent) + ' spent', href: '#/transactions?budget=' + b.id })), { two: true }),
        { cls: 'fm-wide' })
      }`);
  const wait = (chart: Num['chart']) => history === undefined ? waitChart : chart;
  // The month so far adding up toward the total, and the last six months next to theirs
  const mine = history ? set.map(b => history[b.id]).filter(Boolean) : [], n = daysBetween(cur.start, cur.end) + 1, upTo = live ? daysBetween(cur.start, t) + 1 : n;
  const sum = running(Array.from({ length: n }, (_, d) => mine.reduce((s, ms) => s + (ms[ms.length - 1].daily[d] || 0), 0))).slice(0, upTo);
  const past = mine.length ? mine[0].map((m, i) => ({ short: m.short, label: m.label, y: +m.start.slice(0, 4), m: +m.start.slice(5, 7) - 1, v: mine.reduce((s, ms) => s + ms[i].spent, 0), limit: mine.reduce((s, ms) => s + ms[i].limit, 0) })) : [];
  const nums: Num[] = !set.length ? [] : [
    { key: 'left', label: left < 0 ? 'Over budget' : live || future ? 'Left to spend' : 'Left over', value: money0(Math.abs(left)), count: Math.abs(left), bad: left < 0, sub: live && left > 0 ? perDay(left, daysBetween(t, cur.end) + 1) : 'of ' + money0(total),
      chart: future ? '' : wait(sum.length ? line('left', dayPoints(sum, cur), { label: 'Spent', zero: true, limit: { v: total, name: 'Budgeted' }, len: n, ticks: dayTicks(cur.start, n) }) : '') },
    { key: 'spent', label: 'Spent', value: money0(spent), count: spent, sub: 'of ' + money0(total),
      chart: wait(past.some(p => p.v) ? monthBars(past, v => 'Spent ' + money0(v), 'Spent each month', { limit: past.map(p => p.limit || null), limitName: 'Budgeted', name: 'Spent', tip: i => 'Spent ' + money0(past[i].v) + (past[i].limit ? ' of ' + money0(past[i].limit) : '') }) : '') },
    ...(outside >= 1 ? [{ key: 'out', label: 'Outside budgets', value: money0(outside), count: outside }] : []),
  ];
  // Over first, then the ones likely to go over, then by how much is used
  const alertPct = budgetAlert(), picked: string[] = LS.get('budgetMonths', []);
  const list = set.map(b => {
    const h = history && history[b.id], used = b.spent / b.lim!.amount * 100, past = h ? pickMonths(h.slice(0, -1).filter(m => m.spent > 0), picked).reverse().map(m => m.daily) : [];
    return { b, used, pace: budgetPace(b.spent, b.lim!.amount, cur.start, cur.end, t, alertPct, past, h ? h[h.length - 1].daily : undefined) };
  }).sort((x, y) => +(y.used > 100) - +(x.used > 100) || +(y.pace?.tone === 'warn') - +(x.pace?.tone === 'warn') || y.used - x.used);
  const rowOf = ({ b, used, pace }: typeof list[0]): Row => {
    const over = b.spent - b.lim!.amount, risky = !!pace && pace.tone === 'warn';
    return { name: b.name, value: over > 0 ? html`<span class="up">${money0(over)} over</span>` : money0(-over) + ' left', sub: risky ? pace!.text : '',
      pct: used, tone: over > 0 ? 'over' : risky ? 'warn' : undefined, mark: pace && !future ? pace.at * 100 : undefined,
      href: '#/transactions?budget=' + b.id };
  };
  // One with no amount yet: type it here
  const blank = (b: typeof on[0]): Row => ({ name: b.name, sub: b.spent >= 1 ? 'Spent ' + money0(b.spent) : '', href: '#/transactions?budget=' + b.id,
    act: html`<input class="inline num" type="number" min="0" step="1" placeholder="Set…" data-onchange="App.setLimit('${b.id}', this)" aria-label="Budget for ${b.name}">` });
  const unsetRows: Html | string = !unset.length ? '' : set.length ? more('No amount set · ' + unset.length, rows(unset.map(blank), { two: true })) : rows(unset.map(blank), { two: true });
  paint(html`${head('Budgets', month())}${nums.length ? numbers('budgets', nums) : ''}${card('Your budgets', html`${set.length ? rows(list.map(rowOf), { two: true, add }) : ''}${unsetRows}${set.length ? '' : rows([], { add })}`, { cls: 'fm-wide' })}`);
  });
};
