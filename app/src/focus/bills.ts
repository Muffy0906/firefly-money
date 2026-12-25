import { html } from '../core/html';
import { getAll } from '../core/api';
import { arrive } from '../core/arrive';
import { S, fmtD, fmtDay, money, money0, num, todayIso, viewPeriod, viewYM } from '../core/base';
import { emptyState } from '../core/dom';
import { isForeign } from '../core/fx';
import { addDays, daysBetween } from '../core/helpers';
import { lists } from '../core/lists';
import { FOCUS_VIEWS } from '../core/router';
import { type BillItem, groupBills } from '../features/billparts';
import { billRises } from '../features/subs';
import { billAmount, billDays, billDueDates, billMoney, billPaidIn, billScope, billSettled, billsFrom, billsMonthly, carriedDue, nextBillDate, subCharges } from '../pages/bills';
import { arrow, bars, card, cards, head, month, monthsTo, more, none, type Num, numbers, type Row, rows, short, waitChart } from './parts';
import { dayTicks, late, monthBars, when } from './data';
import type { At, FFBill } from '../core/firefly';

/* Bills: what is still to pay this month and on which days it falls, then the bills themselves, the next one first. */
FOCUS_VIEWS.bills = async (r, paint) => {
  await lists();
  const cur = viewPeriod(r), t = todayIso(), [vy, vm] = viewYM(r);
  // The last year's charges, to see what the bills came to each month and which one went up
  await arrive(r, paint, { bills: getAll('/bills', { start: billsFrom(cur.start), end: cur.end }), charges: subCharges().catch(() => null) }, ['bills'], ({ bills, charges }) => {
  const add = { label: 'New bill', click: html`data-onclick="App.billForm()"` };
  if (paint.live) S.billCache = Object.fromEntries(bills.map(b => [String(b.id), b.attributes]));
  if (!bills.length)
    return paint(html`${head('Bills', month())}<section class="panel">${
      emptyState('bills', 'No bills yet', 'Add rent, subscriptions or insurance and Money shows what is due next and keeps your safe-to-spend honest.',
        html`<button class="btn primary" data-onclick="App.billForm()">+ New bill</button>`)
      }</section>`);

  const active = bills.filter(b => b.attributes.active !== false), { due, rest } = billScope(active, cur, t), monthly = billsMonthly(active, cur, t), { days, sum } = billDays(active, t, cur);
  // Each bill with its next unpaid date in the month (or one still unpaid from before it), '' once it's paid. The parts of a split bill are one row
  const dueOf = (at: At<FFBill>) => billDueDates(at, cur)[0] || (billPaidIn(at, cur).length || billSettled(at, cur).length ? '' : carriedDue(at, cur, t));
  const items = groupBills(due).map(i => {
    const open = i.parts.map(p => ({ p, d: dueOf(p.attributes) })).filter(x => x.d).sort((a, b) => a.d.localeCompare(b.d));
    return { i, open: open.map(x => String(x.p.id)), next: open.length ? open[0].d : '', amount: (open.length ? open.map(x => x.p) : i.parts).reduce((s, p) => s + billAmount(p.attributes), 0) };
  });
  const open = items.filter(x => x.next).sort((a, b) => a.next.localeCompare(b.next)), paid = items.filter(x => !x.next);
  const carried = open.filter(x => x.next < cur.start).reduce((s, x) => s + x.amount, 0), toPay = sum.due + sum.late + carried, lates = open.filter(x => x.next < t);

  // The month's days: what is still to pay on each stands out, what was paid stays quiet
  const n = daysBetween(cur.start, cur.end) + 1, name = (d: string) => fmtD(d, { weekday: 'short', month: 'short', day: 'numeric' });
  const calendar = bars(Array.from({ length: n }, (_, k) => {
    const d = addDays(cur.start, k), xs = days[d] || [];
    return { label: name(d), v: xs.reduce((s, x) => s + x.amt, 0), on: xs.some(x => x.state !== 'paid'),
      tip: name(d) + '\n' + (xs.length ? xs.map(x =>
          x.name + (x.amt ? ' ' + money0(x.amt) : '') + (x.state === 'paid' ? ' · Paid' : x.state === 'late' ? ' · Overdue' : '')).join('\n')
        : 'Nothing due') };
  }), { label: 'What bills come to each day', thin: true, pick: true, ticks: dayTicks(cur.start, n) });
  const ms = monthsTo(vy, vm, 12), known = charges && charges.length ? charges.map(c => String(c.date).slice(0, 10)).sort()[0].slice(0, 8) + '01' : '';
  const year = charges ? ms.filter(m => m.start >= known).map(m => ({ ...m, v: charges.filter(c => { const d = String(c.date).slice(0, 10); return c.billId && c.billId !== '0' && d >= m.start && d <= m.end; }).reduce((s, c) => s + c.amount, 0) })) : [];
  // A month that is over leads with what was paid, unless something still isn't
  const over = cur.end < t && !open.length, monthly12 = charges === undefined ? waitChart : year.length > 1 && year.some(m => m.v) ? monthBars(year, v => 'Paid ' + money0(v), 'Bills paid each month') : '';
  const nums: Num[] = [
    ...(over ? [] : [{ key: 'due', label: 'Still to pay', value: money0(toPay), count: toPay,
      sub: !open.length ? (paid.length ? 'All paid' : 'Nothing due') : lates.length ? html`<span class="up">${lates.length} overdue</span>`
        : open.length + (open.length === 1 ? ' bill' : ' bills'),
      chart: calendar }]),
    { key: 'paid', label: 'Paid', value: money0(sum.paid), count: sum.paid, sub: paid.length ? paid.length + ' of ' + items.length : '', chart: monthly12 || (over ? calendar : '') },
    { key: 'usual', label: 'Usual month', value: money0(monthly.total), count: monthly.total, sub: monthly.count + (monthly.count === 1 ? ' bill' : ' bills') },
  ];

  // A price that went up is a small note by the amount
  const rises = charges ? billRises(charges, active.filter(b => !isForeign(b.attributes.currency_code)).map(b => ({ id: String(b.id), max: num(b.attributes.amount_max) }))) : {};
  const rose = (i: BillItem) => { const p = i.parts.find(p => rises[String(p.id)]); if (!p) return ''; const up = rises[String(p.id)].last - num(p.attributes.amount_max); return html`<span title="Last charged ${money(rises[String(p.id)].last)}">${arrow(true, true)}${money(up)}</span>`; };
  const link = (i: BillItem) => i.parts.length === 1 ? { href: '#/transactions?bill=' + i.parts[0].id } : { click: html`data-onclick="App.billForm('${i.parts[0].id}')"` };
  const openRow = (x: typeof items[0]): Row => ({ name: x.i.name, sub: late(x.next), note: rose(x.i), value: billMoney(x.amount, x.i.parts, money0), ...link(x.i),
    act: html`<button type="button" class="btn small" data-onclick="App.billPayAll('${x.open.join(',')}')" aria-label="Record a payment for ${x.i.name}">Record</button>` });
  const paidRow = (x: typeof items[0]): Row => {
    const on = x.i.parts.flatMap(p => billPaidIn(p.attributes, cur).map(q => String(q.date).slice(0, 10))).sort().pop();
    return { name: x.i.name, sub: on ? fmtDay(on) : 'Paid early', note: rose(x.i), value: billMoney(x.amount, x.i.parts, money0), ...link(x.i) };
  };
  const restRow = (i: BillItem): Row => { const d = nextBillDate(i.parts[0].attributes, cur.start > t ? cur.start : t); return { name: i.name, sub: d ? when(d) : '', value: billMoney(i.parts.reduce((s, p) => s + billAmount(p.attributes), 0), i.parts, money0), ...link(i) }; };
  // The ones for another month, and a new one, stand under what is left to pay; once all of it is paid, under what was paid
  const others = html`${rest.length ? more('Not due this month · ' + groupBills(rest).length, rows(groupBills(rest).map(restRow))) : ''}${rows([], { add })}`, done = !open.length && !!paid.length;
  paint(html`${head('Bills', month())}${numbers('bills', nums)}${cards(
    done ? '' : card('To pay', html`${open.length ? rows(open.map(openRow)) : none('Nothing due in ' + cur.label + '.')}${others}`),
    paid.length ? card('Paid', html`${short(paid.map(paidRow), done ? 12 : 6, done)}${done ? others : ''}`) : '')}`);
  });
};
