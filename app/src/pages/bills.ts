import { Html, html, htmlList, raw } from '../core/html';
import { api, getAll } from '../core/api';
import { busy, withAuth } from '../core/auth';
import { App, approx, el, type Field, fmtDate, fmtDay, isoDate, leadDays, money, money0, moneyIn, monthOf, monthRange, nowMonth, num, parseIso, type Period, S, todayIso, viewYM, weekOrder } from '../core/base';
import { closeDrawer, formError, head, monthNav, openDrawer, opt, toast, emptyState, viewBtn, viewSwitch } from '../core/dom';
import { normGroup } from '../core/feed';
import { patchChildren } from '../core/patch';
import { LS, addDays, daysBetween } from '../core/helpers';
import { invalidate, isLiab, lists } from '../core/lists';
import { convertFromPrimary, convertToPrimary, inPrimary, isForeign } from '../core/fx';
import { billCurrencies, billPayload } from '../features/billform';
import { blankSplit, doneBar, newTx, renderTxForm } from '../features/txform';
import { type BillItem, billPart, groupBills } from '../features/billparts';
import { revealRows } from '../core/motion';
import { VIEWS, hashWith, parseHash, route } from '../core/router';
import { billRises, type Charge, findRecurring, payeeKey } from '../features/subs';
import { auditSubs } from '../features/subaudit';
import { subAuditPanel } from '../features/subauditview';
import { recurringPanel } from '../features/recurring';
import { kpi as kpiCard, emptyNote } from '../core/ui';
import type { At, FFBill, FFGroup, FFPaid, FFSplit, Page } from '../core/firefly';

/* ================= Bills ================= */
const FREQ: Record<string, [string, number]> = { daily: ['day', 30.44], weekly: ['week', 4.35], monthly: ['month', 1], quarterly: ['quarter', 1 / 3], 'half-year': ['6 months', 1 / 6], yearly: ['year', 1 / 12] };
const EVERY: Record<string, string> = { daily: 'day(s)', weekly: 'week(s)', monthly: 'month(s)', quarterly: 'quarter(s)', 'half-year': 'half-year(s)', yearly: 'year(s)' };
// What a bill usually costs, in the main currency (a bill in another currency is converted, core/fx.ts), so the
// monthly total, Safe to spend and the forecast can add bills together
export const billAmount = (at: At<FFBill>) => inPrimary(at.amount_avg != null ? num(at.amount_avg) : (num(at.amount_min) + num(at.amount_max)) / 2, at.currency_code);
// On the button of a bill or a card that is owed: one word where there is little room (money.css)
export const recordLabel = html`<span class="rp-l">Record payment</span><span class="rp-s">Record</span>`;
// What a bill comes to, as text. One in another currency with no exchange rate can't be added up, so it keeps its own amount
export function billMoney(amount: number, parts: FFBill[], fmt: (n: number) => string = money) {
  const code = String(parts[0].attributes.currency_code || '');
  return amount || !isForeign(code) ? fmt(amount) : moneyIn(parts.reduce((s, p) => s + (num(p.attributes.amount_min) + num(p.attributes.amount_max)) / 2, 0), code);
}
/* A bill's due dates still to pay in `range`. Firefly lists pay_dates for the range asked for: every due date later than the
   latest payment in that range, and paid_dates: only the payments inside it. A bill is therefore asked for from before the period
   (billsFrom), so a payment made just before it arrives in paid_dates. Each payment then settles the due date it is paying for:
   the next one on or after it, when it falls in the nearer half of the cycle before that date (paid early, past or still to come). It can also list dates
   past the end of the range (a yearly bill's next date), so a page about one period keeps only the dates in it. */
export type Due = { date: string, state: 'open' | 'part' | 'paid', got: number, approx: boolean, payments: FFPaid[] }
// What a payment covered, in the bill's currency: its own amount when that is the bill's currency, else its foreign amount when that is, else the
// amount converted at today's rate (approx: true). v is null when it can't be told (no rate): the link to the bill is then taken as it is.
export function billPayInfo(at: At<FFBill>, p: FFPaid): { v: number | null, approx: boolean } {
  if (p.amount == null || p.amount === '') return { v: null, approx: false };
  const B = String(at.currency_code || '').toUpperCase(), cur = String(p.currency_code || '').toUpperCase(), fc = String(p.foreign_currency_code || '').toUpperCase();
  if (B && fc === B && p.foreign_amount != null && num(p.foreign_amount) > 0) return { v: num(p.foreign_amount), approx: false };
  if (!B || !cur || cur === B) return { v: num(p.amount), approx: false };
  const prim = convertToPrimary(p.amount, cur), v = prim == null ? null : convertFromPrimary(prim, B);
  return { v, approx: v != null };
}
export const billPayAmount = (at: At<FFBill>, p: FFPaid): number | null => billPayInfo(at, p).v;
/* Every due date Firefly lists for a bill, with the payments that settle it. Each linked payment belongs to the due date whose half-cycle window it
   falls in (from half a cycle before the date to half a cycle before the next), so a payment made early counts for the date it was early for, and
   a bill paid in several parts has all of them on one date. A date is paid once the payments cover its lowest amount (within 10%, since that is
   the least the bill is expected to cost); a payment in another currency with no amount in the bill's own can't be checked, so its link counts. */
export function billDues(at: At<FFBill>): Due[] {
  // Firefly can list dates past the bill's end date: nothing is due after it
  const end = at.end_date ? String(at.end_date).slice(0, 10) : '';
  const dates = [...new Set((at.pay_dates || []).map(d => String(d).slice(0, 10)))].filter(d => !end || d <= end).sort();
  const pays = (at.paid_dates || []).map(p => ({ p, d: String(p.date).slice(0, 10) }));
  const min = num(at.amount_min);
  return dates.map(d => {
    const lo = half(cycleStep(at, d, -1), d), hi = half(d, cycleStep(at, d, 1));
    const mine = pays.filter(x => x.d >= lo && x.d < hi).map(x => x.p), infos = mine.map(p => billPayInfo(at, p)), amts = infos.map(i => i.v);
    const got = amts.reduce<number>((s, x) => s + (x || 0), 0);
    const state = !mine.length ? 'open' : amts.some(x => x === null) || got >= min * 0.9 ? 'paid' : 'part';
    return { date: d, state, got, approx: infos.some(i => i.approx), payments: mine } as Due;
  });
}
const half = (a: string, b: string) => addDays(a, Math.floor(daysBetween(a, b) / 2));
const inRange = (d: string, range?: { start?: string, end?: string }) => (!range || !range.start || d >= range.start) && (!range || !range.end || d <= range.end);
/* A bill's due dates still to pay in `range`: Firefly lists the dates after the latest payment; those a payment already covers (paid early, or in parts) are left out. */
export const billDueDates = (at: At<FFBill>, range?: { start?: string, end?: string }) => billDues(at).filter(x => x.state !== 'paid' && inRange(x.date, range)).map(x => x.date);
/* The due dates in `range` that payments have covered (the Dec 1 date a bill was paid for on Nov 28) */
export const billSettled = (at: At<FFBill>, range: { start?: string, end?: string }) => billDues(at).filter(x => x.state === 'paid' && inRange(x.date, range));
/* Firefly lists about 32 due dates at most, so a daily or weekly bill runs out long before a long forecast does: carry on
   at the bill's own rhythm from the last one it listed */
export function billDatesTo(at: At<FFBill>, to: string) {
  const dates = billDueDates(at, { end: to }), st = STEP[at.repeat_freq], end = at.end_date ? String(at.end_date).slice(0, 10) : '';
  if (dates.length < 28 || !st || st[0]) return dates;
  const step = st[1] * ((at.skip || 0) + 1);
  for (let d = addDays(dates[dates.length - 1], step); d <= to && (!end || d <= end); d = addDays(d, step)) dates.push(d);
  return dates;
}
/* The payments inside a period (Firefly's paid_dates may reach back before it, see billsFrom) */
export const billPaidIn = (at: At<FFBill>, range: { start: string, end: string }) =>
  (at.paid_dates || []).filter(p => { const d = String(p.date).slice(0, 10); return d >= range.start && d <= range.end; });
function cycleStep(at: At<FFBill>, d: string, dir: 1 | -1): string {
  const st = STEP[at.repeat_freq], k = ((at.skip || 0) + 1) * dir;
  if (!st) return d;
  const [mo, dd] = st;
  if (!mo) return addDays(d, dd * k);
  const y = +d.slice(0, 4), m = +d.slice(5, 7) - 1 + mo * k, day = +d.slice(8, 10);
  return isoDate(new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()), 12));
}
/* A bill that ends before it would come round a second time (Firefly has no one-time bill, so one is made with an end date) */
export function billOnce(at: At<FFBill>) {
  const end = at.end_date ? String(at.end_date).slice(0, 10) : '', first = at.date ? String(at.date).slice(0, 10) : '';
  return !!(end && first && STEP[at.repeat_freq] && cycleStep(at, first, 1) > end);
}
/* The Bills page's monthly figure: a repeating bill's average per month, and a one-time bill in full in the month it's due
   (even once its end date has passed, so that month still adds up) */
export function billsMonthly(bills: FFBill[], cur: { start: string, end: string }, t: string) {
  const counted = bills.filter(b => { const at = b.attributes; return at.active !== false && (billOnce(at) ? inRange(String(at.date).slice(0, 10), cur) : !(at.end_date && String(at.end_date).slice(0, 10) < t)); });
  const total = counted.reduce((s, b) => { const at = b.attributes; return s + billAmount(at) * (billOnce(at) ? 1 : (FREQ[at.repeat_freq] || ['', 1])[1] / ((at.skip || 0) + 1)); }, 0);
  return { total, count: counted.length };
}
/* The next date a bill is due on or after `from`. Firefly doesn't always send next_expected_match, and pay_dates only covers the range asked
   for, so the date is worked out from the bill's own schedule (first date, how often, how many to skip) when neither has one. null when the bill has ended. */
const STEP: Record<string, [number, number]> = { daily: [0, 1], weekly: [0, 7], monthly: [1, 0], quarterly: [3, 0], 'half-year': [6, 0], yearly: [12, 0] };
export function nextBillDate(at: At<FFBill>, from: string): string | null {
  const end = at.end_date ? String(at.end_date).slice(0, 10) : '', listed = [...billDueDates(at), at.next_expected_match ? String(at.next_expected_match).slice(0, 10) : ''].filter(d => d >= from).sort()[0];
  const first = at.date ? String(at.date).slice(0, 10) : '', st = STEP[at.repeat_freq];
  let next = listed || '';
  if (!next && first && st) {
    const k = (at.skip || 0) + 1, [mo, dd] = st, y0 = +first.slice(0, 4), m0 = +first.slice(5, 7) - 1, d0 = +first.slice(8, 10);
    for (let i = 0; i < 2000 && !next; i++) {
      let d: string;
      if (mo) { const mm = m0 + mo * k * i, last = new Date(y0, mm + 1, 0).getDate(), t = new Date(y0, mm, Math.min(d0, last), 12); d = isoDate(t); }
      else d = addDays(first, dd * k * i);
      if (d >= from) next = d;
      if (end && d > end) break;
    }
  }
  return next && (!end || next <= end) ? next : null;
}
/* The part of a split bill that comes round next on or after `from`, with its date; null once every part is over */
export function nextPart(parts: FFBill[], from: string): { part: FFBill, date: string } | null {
  return parts.map(part => ({ part, date: nextBillDate(part.attributes, from) || '' })).filter(x => x.date).sort((a, b) => a.date.localeCompare(b.date))[0] || null;
}
// Bills are asked for from 45 days before the month starts: a payment made just before it then still comes back (as paid_dates) and
// settles the due date it was for, and one due earlier and not paid yet is still listed as overdue
export const billsFrom = (day: string) => addDays(day.slice(0, 8) + '01', -45);
/* An unpaid due date from before the month that's already past: it is carried into the month's list as overdue */
export const carriedDue = (at: At<FFBill>, cur: { start: string }, t: string) => billDueDates(at).find(d => d < cur.start && d < t) || '';
const oneTimeParts = (i: BillItem) => i.parts.length > 1 && i.parts.every(b => billOnce(b.attributes));
/* A bill belongs in a month's list when it has a due date or a payment in it, or an earlier date still unpaid. The rest is "not due this month" */
export function billScope(bills: FFBill[], cur: { start: string, end: string }, t: string) {
  const due: FFBill[] = [], rest: FFBill[] = [];
  const inMonth = (b: FFBill) => { const at = b.attributes; return at.active !== false && !!(billDueDates(at, cur).length || billPaidIn(at, cur).length || billSettled(at, cur).length || carriedDue(at, cur, t)); };
  groupBills(bills).forEach(i => {
    // The parts of a split bill stay together: all of them are in the month's list when any one is
    if (!oneTimeParts(i)) { (i.parts.some(inMonth) ? due : rest).push(...i.parts); return; }
    // Instalments (one-time parts) don't: the month lists its own, each under its own name, and the finished ones drop out while others are to come
    const here = i.parts.filter(inMonth), other = i.parts.filter(b => !here.includes(b)), ahead = other.filter(b => String(b.attributes.end_date).slice(0, 10) >= cur.start);
    due.push(...here);
    rest.push(...(here.length || ahead.length ? ahead : other));
  });
  return { due, rest };
}
VIEWS.bills = async (r, paint) => {
  await lists();
  // Bills are a schedule, so All time shows this month's due and paid status
  const cur = S.all && !r.at ? monthRange(...nowMonth()) : monthRange(...viewYM(r));
  const recurring = r.at ? null : recurringPanel();      // asked for along with the bills, but never waited for
  const bills = await getAll('/bills', { start: billsFrom(cur.start), end: cur.end });
  if (r.at) return;     // loading a month ahead
  const t = todayIso(), monthly = billsMonthly(bills, cur, t);
  const grp = (b: FFBill) => b.attributes.object_group_title || '';
  const showAll = S.all || !!LS.get('billsAll', false), { due: dueNow, rest } = billScope(bills, cur, t);
  const list = showAll ? bills : dueNow;
  // Where a bill stands in the month: its next unpaid date, and whether payments (even early ones for a date in the month) have covered it
  const info = (b: FFBill) => {
    const at = b.attributes, dues = billDues(at).filter(x => x.state !== 'paid' && inRange(x.date, cur)), settled = billSettled(at, cur), paidN = billPaidIn(at, cur).length;
    const due = dues[0] ? dues[0].date : (paidN || settled.length ? '' : carriedDue(at, cur, t));
    return { b, at, dues, paidN, due, approx: !!dues[0] && dues[0].approx, paid: (paidN || settled.length) && !due ? paidN || settled.length : 0, early: !paidN && !!settled.length, got: dues[0] && dues[0].state === 'part' ? dues[0].got : 0 };
  };
  type Info = ReturnType<typeof info>;
  const statusOf = (x: Info, parts = 0) => {
    const { at, dues, paidN, due, paid, early, got, approx: ap } = x, bc = String(at.currency_code || '');
    const tail = parts ? html` <span class="sub-s">· ${parts} parts</span>` : '';
    return at.active === false ? html`<span class="chip">Inactive</span>` : paid ? html`<span class="chip good">${early ? 'Paid early' : 'Paid'}</span>${tail}` :
      due ? html`${due < t ? html`<span class="chip bad">Overdue since ${fmtDay(due)}</span>` : html`<span class="chip warn">Due ${fmtDay(due)}</span>`}${
        got ? html` <span class="sub-s">${ap ? '≈ ' : ''}${moneyIn(got, bc)} of ${moneyIn(num(at.amount_min), bc)} paid</span>`
          : paidN ? html` <span class="sub-s">${paidN} of ${paidN + dues.length} paid</span>` : ''
        }${
        tail}`
      : (next => html`<span class="chip">${
          next ? 'Next ' + fmtDate(next) : at.end_date && String(at.end_date).slice(0, 10) < t ? 'Ended' : 'Next —'
          }</span>${tail}`)(nextBillDate(at, cur.start > t ? cur.start : t));
  };
  const unconverted = (amount: string) => html`${amount}<div class="sub-s">not converted</div>`;
  const amtOf = (at: At<FFBill>) => {
    const fc = isForeign(at.currency_code) ? String(at.currency_code) : '';
    const own = fc && moneyIn(num(at.amount_min), fc) + (num(at.amount_min) === num(at.amount_max) ? '' : '–' + moneyIn(num(at.amount_max), fc));
    return fc ? convertToPrimary(1, fc) == null ? unconverted(own) : own + '\u00a0· ' + approx(billAmount(at)).replace(' ', '\u00a0') : num(at.amount_min) === num(at.amount_max) ? money(num(at.amount_min)) : money0(num(at.amount_min)) + '–' + money0(num(at.amount_max));
  };
  const everyOf = (at: At<FFBill>) => { if (billOnce(at)) return 'One time'; const f = FREQ[at.repeat_freq] || [at.repeat_freq, 1]; return at.skip ? 'Every ' + (at.skip + 1) + ' ' + f[0] + 's' : 'Every ' + f[0]; };
  const rowOf = (x: Info, part = false, key = '') => {
    const { b, at, paid } = x, status = statusOf(x);
    return html`<tr${at.active === false ? html` style="opacity:.5"` : ''}${
      part ? html` class="bill-part" data-parts="${key}" hidden` : ''}><td><a class="desc" href="#/transactions?bill=${b.id}" style="text-decoration:none">${
      at.name}</a><div class="sub-s">${everyOf(at)}${billEnds(at)}</div><div class="show-s">${status}</div></td><td class="hide-s">${
      status}</td><td class="amt">${amtOf(at)}</td><td class="act">${
      at.active !== false && !paid ? html`<button class="btn small primary" data-onclick="App.billPay('${b.id}')" aria-label="Record a payment for ${
        at.name}">${recordLabel}</button> ` : ''
      }<button class="btn small" data-onclick="App.billForm('${
      b.id}')">Edit</button></td></tr>`;
  };
  // A bill split into parts is one row: the total, the earliest unpaid date and how many parts are paid. It opens in place to the parts, each with its own Record payment and Edit.
  const groupRow = (item: BillItem) => {
    const xs = item.parts.map(info), live = xs.filter(x => x.at.active !== false), open = live.filter(x => !x.paid), pending = open.filter(x => x.due).sort((a, c) => a.due.localeCompare(c.due)), n = xs.length;
    const total = xs.reduce((s, x) => s + billAmount(x.at), 0), paidParts = live.filter(x => x.paid).length;
    // With nothing left to pay this month, the row speaks for the part paid in it, else the next one to come (the first part may be long over)
    const ahead = nextPart(open.map(x => x.b), cur.start > t ? cur.start : t);
    const lead = live.find(x => x.paid) || open.find(x => x.b === ahead?.part) || open[0] || xs[0];
    const status = !live.length ? html`<span class="chip">Inactive</span>` : !open.length ? html`<span class="chip good">${xs.every(x => x.early) ? 'Paid early' : 'Paid'}</span> <span class="sub-s">· ${n} parts</span>` :
      pending.length ? html`${
        pending[0].due < t ? html`<span class="chip bad">Overdue since ${fmtDay(pending[0].due)}</span>`
          : html`<span class="chip warn">Due ${fmtDay(pending[0].due)}</span>`
        } <span class="sub-s">${
        paidParts ? paidParts + ' of ' + n + ' paid' : n + ' parts'}</span>`
      : statusOf(lead);
    const pay = pending.map(x => x.b.id), same = new Set(xs.map(x => x.at.currency_code)).size === 1;
    const fc = same && isForeign(xs[0].at.currency_code) ? String(xs[0].at.currency_code) : '';
    const money$ = same && !fc ? money(total) : fc && convertToPrimary(1, fc) == null ? unconverted(moneyIn(xs.reduce((s, x) => s + (num(x.at.amount_min) + num(x.at.amount_max)) / 2, 0), fc)) : approx(total);
    const heading = html`<tr><td><button type="button" class="link desc bill-parts-toggle" aria-expanded="false" data-onclick="App.billParts('${
      item.key}', this)">${item.name}<span class="chev" aria-hidden="true"> ›</span></button><div class="sub-s">${
      xs.every(x => billOnce(x.at)) ? '' : everyOf(xs[0].at) + ' · '}${n} parts</div><div class="show-s">${status}</div></td><td class="hide-s">${
      status}</td><td class="amt">${money$}</td><td class="act">${
      pay.length ? html`<button class="btn small primary" data-onclick="App.billPayAll('${pay.join(',')}')"${
        pay.length > 1 ? '' : html` aria-label="Record a payment for ${item.name}"`}>${pay.length > 1 ? 'Record all' : recordLabel}</button> ` : ''
      }<button class="btn small" data-onclick="App.billParts('${
      item.key}', this)">Parts</button></td></tr>`;
    return html`${heading}${htmlList(xs.map(x => rowOf(x, true, item.key)))}`;
  };
  const rowsOf = (items: FFBill[]) => {
    const earliest = (i: BillItem) => i.parts.map(p => info(p)).map(x => x.due).filter(Boolean).sort()[0] || '9';
    const gs = groupBills(items).sort((a, c) => grp(a.parts[0]).localeCompare(grp(c.parts[0])) || earliest(a).localeCompare(earliest(c)));
    return htmlList(gs.map((g, i) => {
      const heading = grp(g.parts[0]) && (i === 0 || grp(gs[i - 1].parts[0]) !== grp(g.parts[0])) ? html`<tr><td colspan="4" class="eyebrow bills-grp" data-user-content>${grp(g.parts[0])}</td></tr>` : '';
      return html`${heading}${g.parts.length > 1 ? groupRow(g) : rowOf(info(g.parts[0]))}`;
    }));
  };
  // What isn't due this month stays one row away, with its count, in the same table so the columns line up
  const restRows = !showAll && rest.length ? html`<tbody><tr class="bills-more"><td colspan="4"><button type="button" aria-expanded="false" data-onclick="App.billsRest(this)">Not due this month <span class="chip">${
    rest.length}</span></button></td></tr></tbody><tbody class="bills-rest" hidden>${rowsOf(rest)}</tbody>` : '';
  const table = (items: FFBill[]) => html`<table class="tbl bills-tbl">${items.length ? html`<thead><tr><th>Bill</th><th class="hide-s">${S.all ? 'This month’s status' : cur.label}</th><th class="r">Amount</th><th></th></tr></thead><tbody>${rowsOf(items)}</tbody>` : ''}${restRows}</table>`;
  const rows = list.length;
  S.billCache = Object.fromEntries(bills.map(b => [String(b.id), b.attributes]));
  const cal = (r.q.view || LS.get('billsView', 'list')) === 'calendar' && bills.length;
  const sw = bills.length ? viewSwitch('View', html`${viewBtn(!cal, 'viewlist', 'List', html`data-onclick="App.billsView('list')"`)}${viewBtn(!!cal, 'viewcal', 'Calendar', html`data-onclick="App.billsView('calendar')"`)}`) : '';
  paint(html`${
    head('Bills', 'About ' + money0(monthly.total) + ' a month across ' + monthly.count + ' active bill' + (monthly.count === 1 ? '' : 's'),
      html`${monthNav(true, undefined, true)}${sw}<button class="btn primary" data-add="New bill" data-onclick="App.billForm()">+ New bill</button>`)
    }${
    bills.length && !cal && !S.all ? html`<label class="check bills-all"><input type="checkbox" aria-label="Show all bills"${
      showAll ? ' checked' : ''} data-onchange="App.billsAll(this.checked)"> Show all bills</label>` : ''
    }${
    cal ? billCalendar(bills, cur)
      : html`<section class="panel flush">${bills.length ? html`${rows ? '' : emptyNote(html`Nothing due in ${cur.label}.`)}${table(list)}`
      : emptyState('bills', 'No bills yet', 'Add rent, subscriptions or insurance and Money shows what is due next and keeps your safe-to-spend honest.',
        html`<button class="btn primary" data-onclick="App.billForm()">+ New bill</button>`)
      }</section>`
      }<p class="sub-s" style="margin-top:16px">Firefly marks a bill paid when a transaction is linked to it — pick the bill in the transaction form, or let your rules do it.</p><div id="recurBox">${
      kept('recurBox')}</div><div id="subsBox">${kept('subsBox')}</div>`);
  const tok = S.tok;
  // The page may still be animating in when the answer arrives, so wait a moment for the box to exist
  const put = (id: string, markup: Html | string, n = 0) => {
    if (tok !== S.tok || parseHash().name !== 'bills') return;
    const box = el(id), next = document.createElement('div');
    if (!box) { if (n < 40) setTimeout(() => put(id, markup, n + 1), 50); return; }
    next.innerHTML = String(markup); patchChildren(box, next);
  };
  recurring!.then(m => put('recurBox', m));
  subsPanel(bills).then(m => put('subsBox', m)).catch(() => {});
};
// What a box under the bills holds on screen: a redraw starts from it, so it doesn't blink while it is worked out again
const kept = (id: string) => raw(document.getElementById(id)?.innerHTML || '');

/* ---------- Calendar: the month's bills on the days they're due or were paid ---------- */
// Firefly gives each bill the charges that paid it in the month (paid_dates) and its due dates still unpaid (pay_dates,
// which never include the paid ones). Those are still due, or overdue once the day has passed. Only the month's own dates count.
type BillState = 'paid' | 'due' | 'late';
// own: the amount in the bill's own currency, when there is no rate to convert it with (amt is 0 then)
export type BillDay = { id: string, name: string, amt: number, state: BillState, gid?: string, key?: string, n?: number, own?: { v: number, code: string } };
export function billDays(bills: FFBill[], t: string, range: { start: string, end: string }) {
  const days: Record<string, BillDay[]> = {}, sum = { paid: 0, due: 0, late: 0 };
  const keyOf: Record<string, BillItem> = {};
  groupBills(bills).forEach(i => i.parts.forEach(p => { keyOf[String(p.id)] = i; }));
  bills.filter(b => b.attributes.active !== false).forEach(b => {
    const at = b.attributes, amt = billAmount(at), paid = at.paid_dates || [], item = keyOf[String(b.id)], split = item && item.parts.length > 1;
    // What a payment covered: its own amount in the bill's currency. One in another currency with no such amount takes what is left of the bill's amount on its date.
    const toP = (v: number | null) => (v == null ? null : inPrimary(v, at.currency_code)), share = new Map<FFPaid, number>();
    billDues(at).forEach(x => { const known = x.payments.map(p => toP(billPayAmount(at, p))), rest = x.payments.filter((_p, i) => known[i] === null);
      const left = Math.max(0, amt - known.reduce<number>((s, v) => s + (v || 0), 0)); rest.forEach(p => share.set(p, left / rest.length)); });
    const code = String(at.currency_code || ''), noRate = isForeign(code) && convertToPrimary(1, code) == null, usual = (num(at.amount_min) + num(at.amount_max)) / 2;
    const put = (d: string, x: { state: BillState, gid?: string }, a: number, o = usual) => {
      const list = (days[d] = days[d] || []), same = list.find(y => y.state === x.state && y.key === (item ? item.key : String(b.id)));
      sum[x.state] += a;
      // Two bills of a split bill on one day go under its name; a single instalment keeps its own
      if (same) { same.amt += a; if (noRate && same.own && same.own.code === code) same.own.v += o; if (split && same.id !== String(b.id)) { same.n = (same.n || 1) + 1; same.name = item.name; } return; }
      list.push({ id: String(b.id), name: split && !oneTimeParts(item) ? item.name : at.name, amt: a, key: item ? item.key : String(b.id), n: 1, ...x, ...(noRate ? { own: { v: o, code } } : {}) });
    };
    paid.filter(p => { const d = String(p.date).slice(0, 10); return d >= range.start && d <= range.end; })
      .forEach(p => { const own = toP(billPayAmount(at, p)); put(String(p.date).slice(0, 10), { state: 'paid', gid: String(p.transaction_group_id || '') }, own != null ? own : share.has(p) ? share.get(p)! : amt, billPayAmount(at, p) ?? undefined); });
    billDueDates(at, range).forEach(d => put(d, { state: d < t ? 'late' : 'due' }, amt));
  });
  Object.values(days).forEach(list => list.sort((a, b) => a.name.localeCompare(b.name)));
  return { days, sum };
}
const CAL_STATE: Record<string, string[]> = { paid: ['good', 'Paid'], due: ['warn', 'Due'], late: ['bad', 'Overdue'] };
function billCalendar(bills: FFBill[], cur: Period) {
  const t = todayIso(), { days, sum } = billDays(bills, t, cur);
  const amtOf = (x: BillDay, fmt: (n: number) => string) => x.own ? fmt === money0 ? moneyIn(Math.round(x.own.v), x.own.code).replace(/[.,]00(?!\d)/, '') : moneyIn(x.own.v, x.own.code) : fmt(x.amt);
  // A paid bill opens the charge that paid it; one still due opens the bill. Either way its right-click menu is the bill's
  const ctx = (x: BillDay) => '#/transactions?bill=' + x.id;
  const pill = (x: BillDay) => {
    const cls = 'bpill ' + CAL_STATE[x.state][0], tip = x.name + (x.n! > 1 ? ' (' + x.n + ' parts)' : '') + ' · ' + CAL_STATE[x.state][1] + ' · ' + amtOf(x, money), inner = html`<span class="nm">${x.name}</span><span class="num">${amtOf(x, money0)}</span>`;
    return x.gid ? html`<button type="button" class="${cls}" title="${tip}" data-ctx="${ctx(x)}" data-onclick="App.editTx('${x.gid}')">${inner}</button>` : html`<button type="button" class="${cls}" title="${tip}" data-onclick="App.billForm('${x.id}')">${inner}</button>`;
  };
  const row = (x: BillDay) => {
    const inner = html`<span class="name">${x.name}${x.n! > 1 ? ' · ' + x.n + ' parts' : ''} <span class="chip ${CAL_STATE[x.state][0]}" data-ui>${CAL_STATE[x.state][1]}</span></span><span class="num">${amtOf(x, money)}</span>`;
    return x.gid ? html`<button type="button" class="row" data-ctx="${ctx(x)}" data-onclick="App.editTx('${x.gid}')">${inner}</button>` : html`<button type="button" class="row" data-onclick="App.billForm('${x.id}')">${inner}</button>`;
  };
  // The month's own days, from where it starts (a month can start on any day, see cycleDay) to where it ends
  const lead = leadDays(parseIso(cur.start)), n = daysBetween(cur.start, cur.end) + 1;
  const cells: Html[] = [];
  for (let i = 0; i < lead; i++) cells.push(html`<div class="bcal-day pad"></div>`);
  for (let i = 0; i < n; i++) {
    const iso = addDays(cur.start, i), list = days[iso] || [], d = +iso.slice(8, 10);
    cells.push(html`<div class="bcal-day${iso === t ? ' today' : ''}${iso < t ? ' past' : ''}" data-ctx="day:${iso}"><span class="d">${d}</span>${htmlList(list.map(pill))}</div>`);
  }
  // On a phone the grid is too narrow for names, so the same month shows as a list of days
  const agenda = htmlList(Object.keys(days).sort().map(d => html`<div class="bcal-agenda-day" data-ctx="day:${d}"><div class="eyebrow">${fmtDay(d)}${d === t ? ' · today' : ''}</div>${htmlList(days[d].map(row))}</div>`));
  const left = [...new Set(Object.values(days).flat().flatMap(x => x.own ? [x.own.code] : []))];
  const kpi = (label: string, v: number, cls = '') => kpiCard(label, money0(v), null, cls);
  return html`<div class="kpis">${kpi('Paid', sum.paid, 'pos')}${kpi('Still due', sum.due)}${
    sum.late ? kpi('Overdue', sum.late, 'neg') : ''}</div><section class="panel bcal"><div class="bcal-dow">${
    htmlList(weekOrder(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']).map(d => html`<span>${d}</span>`))}</div><div class="bcal-grid">${
    htmlList(cells)}</div></section><section class="panel bcal-agenda">${
    agenda ? html`<div class="list">${agenda}</div>` : html`${emptyNote(html`Nothing due in ${cur.label}.`)}`
    }</section><p class="sub-s" style="margin-top:12px">Amounts are each bill’s expected amount. Tap a paid bill to open the charge that paid it.</p>${
    left.length ? html`<p class="sub-s">Leaves out ${left.join(', ')} (not converted)</p>` : ''}`;
}
function billsRest(b: HTMLElement) { const open = b.getAttribute('aria-expanded') !== 'true', body = b.closest('table')!.querySelector<HTMLElement>('.bills-rest'); b.setAttribute('aria-expanded', String(open)); if (body) revealRows([body], open); }
function billsAll(on: boolean) { LS.set('billsAll', !!on); route(); }
function billsView(v: string) { LS.set('billsView', v); location.hash = hashWith({ view: v }); }

/* ---------- Charges that repeat: the ones that aren't bills yet, and bills whose price went up ---------- */
// Looks through the last 13 months of spending. The months that have ended are one request that stays saved
// (see settled() in api.ts), so only this month is fetched again each time.
// The last 13 months of spending, as two requests: the months that have ended (saved for a day) and this month.
// The forecast asks for the same two, to see which account pays each bill.
export async function recentSpending() {
  const t = todayIso(), m0 = t.slice(0, 8) + '01', [y, m] = monthOf(parseIso(m0)), from = monthRange(y, m - 13).start;
  return (await Promise.all([getAll('/transactions', { start: from, end: addDays(m0, -1), type: 'withdrawal' }), getAll('/transactions', { start: m0, end: t, type: 'withdrawal' })])).flat().map(normGroup);
}
// The payees taken off the list of repeating charges
export const dismissedSubs = (): string[] => LS.get('subsOff', []);
// The past year's withdrawals as plain charges (the Repeating charges card on Overview asks for the same)
export async function subCharges(): Promise<Charge[]> {
  const gs = await recentSpending();
  return gs.flatMap(g => g.splits.filter(x => x.type === 'withdrawal').map(x => ({ date: x.date, amount: x.amount, payeeId: x.destination_id, payee: x.destination_name, billId: x.bill_id })));
}
// What the list is drawn from, kept so that dismissing an entry redraws it at once
let subsFrom: { bills: FFBill[], charges: Charge[] } | null = null;
async function subsPanel(bills: FFBill[]) {
  subsFrom = { bills, charges: await subCharges() };
  return subsHtml();
}
function subsHtml() {
  const { bills, charges } = subsFrom!, off = dismissedSubs();
  const skip = new Set([...LS.get('subsHidden', []), ...off]), names = new Set(bills.map(b => String(b.attributes.name).trim().toLowerCase()));
  const found = findRecurring(charges, todayIso()).filter(r => !skip.has(payeeKey(r)) && !names.has(r.payee.trim().toLowerCase()));
  const live = bills.filter(b => b.attributes.active !== false && !isForeign(b.attributes.currency_code)), rises = billRises(charges, live.map(b => ({ id: String(b.id), max: num(b.attributes.amount_max) })));
  S.subs = found; S.billRises = rises;
  const list = live.filter(b => rises[String(b.id)]).map(b => ({ id: String(b.id), name: String(b.attributes.name), max: num(b.attributes.amount_max), ...rises[String(b.id)] }));
  return subAuditPanel(auditSubs(charges, todayIso(), off), list, found, !bills.length);
}
function drawSubs() {
  const box = el('subsBox'); if (!box || !subsFrom) return;
  const next = document.createElement('div');
  next.innerHTML = String(subsHtml()); patchChildren(box, next);
}
// Takes an entry off the list and out of its totals, or puts it back. Its bill, if it is one, and the forecast stay as they are
function subOff(key: string, off: boolean) {
  const rest = dismissedSubs().filter(k => k !== key);
  LS.set('subsOff', off ? [...rest, key] : rest); drawSubs();
}
const subName = (b: HTMLElement) => b.closest('.row')!.querySelector('.desc')!.textContent!;
function subDismiss(b: HTMLElement) {
  const key = b.dataset.sub!, text = subName(b) + ' dismissed', at = [...document.querySelectorAll('#subsBox .round')].indexOf(b);
  subOff(key, true);
  if (!doneBar(text, () => subOff(key, false))) toast(text);
  // The keyboard stays in the list: on the entry that took this one's place, or the last one
  const left = document.querySelectorAll<HTMLElement>('#subsBox .round'); (left[Math.min(at, left.length - 1)] || document.querySelector<HTMLElement>('#subsOff > summary'))?.focus({ preventScroll: true });
}
function subBack(b: HTMLElement) { const text = subName(b) + ' is back on the list'; subOff(b.dataset.sub!, false); toast(text); }
function subAdd(i: number) {
  const r = S.subs && S.subs[i]; if (!r) return;
  billForm('', { name: r.payee, amount_min: r.min, amount_max: r.max, date: r.next, repeat_freq: r.freq, skip: r.skip, object_group_title: 'Subscriptions', payee: r.payee, since: r.last });
}
// Not a bill: it stays on the list, but isn't offered as one again and the forecast no longer plans it on a day
function subIgnore(i: number) {
  const r = S.subs && S.subs[i]; if (!r) return;
  const key = payeeKey(r), text = r.payee + ' won’t be suggested again', put = (on: boolean) => { const rest = (LS.get('subsHidden', []) as string[]).filter(k => k !== key); LS.set('subsHidden', on ? [...rest, key] : rest); drawSubs(); };
  put(true);
  if (!doneBar(text, () => put(false))) toast(text);
}
async function billRaise(id: string) {
  const at = (S.billCache || {})[id], r = (S.billRises || {})[id]; if (!at || !r) return;
  const fixed = num(at.amount_min) === num(at.amount_max);
  await withAuth(async () => {
    await api('/bills/' + id, { method: 'PUT', body: { amount_max: String(r.last), ...(fixed ? { amount_min: String(r.last) } : {}) } });
    invalidate(); toast(at.name + ' updated to ' + money(r.last)); route();
  });
}
// A rule that links the payee's future charges (and, run once now, the past year's) to the new bill
async function billRule(name: string, payee: string) {
  const groups = await getAll('/rule-groups');
  let g = groups.find(x => x.attributes.title === 'Bill rules');
  if (!g) g = (await api('/rule-groups', { method: 'POST', body: { title: 'Bill rules', description: 'Created by Money when a bill is added from a repeating charge.', active: true } })).data;
  const one = (o: { type: string, value: string }) => ({ ...o, active: true, stop_processing: false });
  const res = await api('/rules', { method: 'POST', body: { title: payee + ' → bill ' + name, rule_group_id: String(g.id), trigger: 'store-journal', strict: true, stop_processing: false, active: true,
    triggers: [one({ type: 'destination_account_is', value: payee }), one({ type: 'transaction_type', value: 'withdrawal' })], actions: [one({ type: 'link_to_bill', value: name })] } });
  if (res && res.data) await api('/rules/' + res.data.id + '/trigger', { method: 'POST', params: { start: addDays(todayIso(), -400), end: todayIso() } }).catch(() => {});
}
// pre: values for a new bill (from a repeating charge), with the payee to link it to
// "Ends Mar 1" / "Ended Mar 1", and the date to renew or cancel by, for a bill with a contract
export function billEnds(at: At<FFBill>) {
  const e = at.end_date ? String(at.end_date).slice(0, 10) : '', x = at.extension_date ? String(at.extension_date).slice(0, 10) : '', t = todayIso();
  return (e ? ' · ' + (e < t ? 'Ended ' : 'Ends ') + fmtDate(e) : '') + (x && (!e || e >= t) && x >= t ? ' · Renew or cancel by ' + fmtDate(x) : '');
}
type BillPre = Partial<Omit<At<FFBill>, 'amount_min' | 'amount_max'>> & { amount_min?: number | string, amount_max?: number | string, payee?: string, since?: string };
async function billForm(id?: string, pre?: BillPre) {
  const at: BillPre | null = id ? (S.billCache || {})[id] : pre || null;
  S.form = { id, payee: !id && pre ? pre.payee : '' };
  const L = await lists().catch(() => null), cur = String(at && at.currency_code || S.currency), codes = L ? billCurrencies(L.currencies, cur) : [];
  S.form.cur0 = cur;
  const curBox = codes.length > 1 ? html`<label>Currency<select id="bl-cur" data-onchange="App.billCur()">${
    htmlList(codes.map(c => opt(c.code, c.code + ' · ' + c.name + (c.code === S.currency ? ' (main)' : ''), cur)))
    }</select></label><p class="hint" id="bl-curnote">${
    htmlList(curNote(cur, cur).map(x => html`<span>${x}</span> `))}</p>` : '';
  openDrawer(id ? 'Edit bill' : 'New bill',
    html`<form id="billForm" data-onsubmit="event.preventDefault();App.saveBill()"><label>Name<input type="text" id="bl-name" value="${
      at ? at.name : ''}" required></label>${curBox}<div class="grid2"><label>Amount<span class="sub-s" id="bl-minc">${
      amtCode(cur)}</span><input type="number" step="0.01" min="0" id="bl-min" value="${
      at ? num(at.amount_min) : ''}" required></label><label>Up to (optional)<span class="sub-s" id="bl-maxc">${
      amtCode(cur)}</span><input type="number" step="0.01" min="0" id="bl-max" value="${
      at && num(at.amount_max) !== num(at.amount_min) ? num(at.amount_max) : ''
      }"></label></div><p class="hint">For a bill that varies, such as electricity: the least it comes to, then the most.</p><label>${
      id ? 'First due date' : 'Next due date'}<input type="date" id="bl-date" value="${
      at ? String(at.date).slice(0, 10) : todayIso()
      }" required></label><label>Repeats every<div style="display:flex;gap:8px;margin-top:4px"><input type="number" min="1" step="1" id="bl-every" value="${
      (at && at.skip || 0) + 1}" style="width:70px"><select id="bl-freq" aria-label="Repeats" style="flex:1">${
      htmlList(Object.entries(EVERY).map(([k, l]) => opt(k, l, at ? at.repeat_freq : 'monthly')))
      }</select></div></label><div class="grid2 ends"><label>Ends on (optional)<input type="date" id="bl-end" value="${
      at && at.end_date ? String(at.end_date).slice(0, 10) : ''}"></label><label>Renew or cancel by (optional)<input type="date" id="bl-ext" value="${
      at && at.extension_date ? String(at.extension_date).slice(0, 10) : ''
      }"></label></div><p class="hint">For a contract or trial: after the end date Firefly stops expecting the bill. The second date is a reminder to renew or cancel.</p><label>Group (optional)<input type="text" id="bl-group" list="dl-groups" value="${
      at ? at.object_group_title || '' : ''}" placeholder="e.g. Housing, Subscriptions"></label><datalist id="dl-groups">${
      htmlList([...new Set(Object.values(S.billCache || {}).map(x => x.object_group_title).filter(Boolean))].map(g => html`<option value="${g}">`))
      }</datalist><label>Notes<textarea id="bl-notes" rows="3">${
      at ? at.notes || '' : ''}</textarea></label><label class="check"><input type="checkbox" id="bl-active"${
      !at || at.active !== false ? ' checked' : ''}> Active</label>${
      S.form.payee ? html`<label class="check"><input type="checkbox" id="bl-rule" checked> Link charges from ${
        S.form.payee} to this bill, past and future (creates a rule)</label>` : ''
      }<button type="submit" hidden></button></form>`,
    html`${
      id ? html`<button class="btn danger" data-onclick="App.deleteThing('bills','${id}','bill')">Delete</button>` : ''
      }<span class="grow"></span><button class="btn" data-onclick="App.closeDrawer()">Cancel</button><button class="btn primary" id="billSave" data-onclick="App.submit('billForm')">${
      id ? 'Save' : 'Create bill'}</button>`);
}
// The currency beside the amount labels once there is more than one to pick from, and what a change of currency does
const amtCode = (code: string) => isForeign(code) || (S.lists && S.lists.currencies.filter(c => c.enabled).length > 1) ? ' · ' + code : '';
const curNote = (code: string, was: string) => [
  code === was ? isForeign(code) ? 'Amounts are in ' + code + ', shown beside the ' + S.currency + ' value at today’s rate.' : 'Amounts are in ' + code + '.' : 'Changing to ' + code + ': enter the amounts in ' + code + ', for example ' + moneyIn(100000, code) + '.',
  S.form && S.form.id ? 'Payments already linked to this bill stay linked.' : 'Enable more currencies in Settings.'];
function billCur() {
  const code = el<HTMLSelectElement>('bl-cur').value, f = S.form || {};
  el('bl-minc').textContent = amtCode(code); el('bl-maxc').textContent = amtCode(code);
  el('bl-curnote').replaceChildren(...curNote(code, f.cur0 || code).flatMap(x => { const sp = document.createElement('span'); sp.textContent = x; return [sp, document.createTextNode(' ')]; }));
}
async function saveBill() {
  const id = S.form.id, v = (x: string) => el<Field>(x).value.trim();
  const r = billPayload({ name: v('bl-name'), min: v('bl-min'), max: v('bl-max'), date: v('bl-date'), freq: v('bl-freq'), every: v('bl-every'), end: v('bl-end'), ext: v('bl-ext'), group: v('bl-group'),
    notes: el<HTMLTextAreaElement>('bl-notes').value, active: el<HTMLInputElement>('bl-active').checked, currency: el('bl-cur') ? v('bl-cur') : S.form.cur0 || S.currency }, !!id,
    { end: String(((S.billCache || {})[id] || {}).end_date || '').slice(0, 10), ext: String(((S.billCache || {})[id] || {}).extension_date || '').slice(0, 10) });
  if (!r.body) return formError(r.error!);
  const body = r.body;
  await busy(el('billSave'), async () => {
    await api(id ? '/bills/' + id : '/bills', { method: id ? 'PUT' : 'POST', body });
    const linked = !id && S.form.payee && el<HTMLInputElement>('bl-rule') && el<HTMLInputElement>('bl-rule').checked;
    if (linked) await billRule(body.name, S.form.payee);
    invalidate(); closeDrawer(); toast(id ? 'Bill saved' : linked ? 'Bill created · past charges linked' : 'Bill created'); route();
  });
}

/* Record payment: opens the new-transaction form filled in from the bill (name, today, the bill link) and from its latest charge (the amount, and the
   account, category and budget it was paid with). It moves no money, and nothing is saved until the form is confirmed. */
// The bill's latest charge: the parts of that transaction that paid this bill, and what they come to in the bill's own currency.
// Firefly's own figures: this goes into a transaction, so it is never the converted one.
async function lastCharge(id: string, at: At<FFBill>): Promise<{ part: FFSplit, amount: number | null } | null> {
  try {
    const gs = await api<Page<FFGroup>>('/bills/' + id + '/transactions?limit=1'), all: FFSplit[] = gs.data && gs.data[0] && gs.data[0].attributes.transactions || [];
    const mine = all.filter(t => String(t.bill_id) === id), parts = (mine.length ? mine : all.slice(0, 1)).filter(t => t.type === 'withdrawal'), B = String(at.currency_code || '');
    if (!parts.length) return null;
    const own = parts.map(t => String(t.currency_code || '') === B || !B ? num(t.amount) : String(t.foreign_currency_code || '') === B && num(t.foreign_amount) > 0 ? num(t.foreign_amount) : null);
    return { part: parts[0], amount: own.includes(null) ? null : own.reduce<number>((s, v) => s + v!, 0) };
  } catch { return null; }      // the form still opens without it
}
// What it cost last time, as a price can have gone up since the bill was set up. For a fixed bill a last charge well under it was only part of a payment.
function payAmount(at: At<FFBill>, last: number | null | undefined) {
  const min = num(at.amount_min), max = num(at.amount_max), v = last && (min !== max || last >= min * .9) ? last : at.amount_avg != null ? num(at.amount_avg) : (min + max) / 2;
  return Math.round(v * 100) / 100;
}
async function billPay(id: string) {
  const at = S.billCache && S.billCache[id]; if (!at) return;
  await lists();
  const charge = await lastCharge(id, at), last = charge && charge.part, L = S.lists!, B = String(at.currency_code || ''), amount = payAmount(at, charge && charge.amount);
  const own = last && L.own.some(a => String(a.id) === String(last.source_id)) ? String(last.source_id) : '';
  // Nothing paid on it yet: the payee is the loan with the bill's name (less its part number), so the payment comes off what's owed.
  // Without such a loan it's the name without the number, so each part doesn't become a payee of its own.
  const base = billPart(at.name)?.base || at.name, loan = L.own.find(a => isLiab(a) && a.name.trim().toLowerCase() === base.toLowerCase());
  newTx({ type: 'withdrawal', description: at.name, amount: String(amount), counter: last && last.destination_name || loan?.name || base, bill: id,
    category: last && last.category_name || '', budget: last && last.budget_id ? String(last.budget_id) : '', ...(own ? { account: own } : {}), ...(B ? { fa: String(amount), fc: B } : {}) });
  // Paid from an account in another currency: the bill's amount is the foreign amount and the account's own amount is an estimate at today's rate
  const f = S.form, sc = f && L.byId[f.src] && L.byId[f.src].currency;
  if (f && B && sc && String(sc) !== B) { const pr = convertToPrimary(amount, B), est = pr == null ? null : convertFromPrimary(pr, String(sc)); f.splits[0].amount = est == null ? '' : String(Math.round(est * 100) / 100); renderTxForm(); }
}

/* Record all: every unpaid part of a split bill as one transaction with a split for each part (each linked to its own bill), in the form to confirm.
   Parts paid from different accounts are recorded one by one from the expanded rows instead. */
async function billPayAll(ids: string) {
  const list = ids.split(',').filter(i => S.billCache && S.billCache[i]);
  if (list.length < 2) { if (list[0]) await billPay(list[0]); return; }
  const cache = S.billCache!, [lasts] = await Promise.all([Promise.all(list.slice(1).map(id => lastCharge(id, cache[id]))), billPay(list[0])]);
  const f = S.form;
  if (!f || f.splits.length !== 1) return;
  list.slice(1).forEach((id, i) => {
    f.splits.push({ ...blankSplit(), description: cache[id].name, amount: String(payAmount(cache[id], lasts[i] && lasts[i].amount)), counter: f.splits[0].counter, bill: id, category: f.splits[0].category, budget: f.splits[0].budget });
  });
  const base = billPart(cache[list[0]].name);
  f.title = base ? base.base : cache[list[0]].name;
  renderTxForm();
}
// Opens or closes the parts of a split bill in place: the rows are already on the page, so nothing is redrawn
function billParts(key: string, from?: HTMLElement) {
  const rows = [...document.querySelectorAll<HTMLElement>('tr.bill-part')].filter(r => r.dataset.parts === key);
  const open = !!rows.length && !!rows[0].hidden;
  revealRows(rows, open);
  const tr = from && from.closest('tr');
  const btn = tr && tr.querySelector<HTMLElement>('.bill-parts-toggle');
  if (btn) btn.setAttribute('aria-expanded', String(open));
}

// Record payment on a credit card (Overview): a transfer into the card for what is owed; nothing is saved until the form is confirmed
async function cardPay(id: string) {
  await lists();
  const a = S.lists!.accounts.find(x => String(x.id) === String(id)); if (!a) return;
  // A card in another currency: the form gets what the card is owed in its own currency (exact) and, when it's paid from
  // a main-currency account, today's equivalent as the amount leaving that account, to check against the bank's figure
  const owed = Math.max(0, -(a.nat || a).balance);
  newTx({ type: 'transfer', description: 'Payment to ' + a.name, amount: a.unconv ? '' : String(Math.round(Math.max(0, -a.balance) * 100) / 100), dest: String(a.id), ...(a.nat ? { fa: String(owed), fc: a.currency } : {}) });
}

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  billForm,
  billCur,
  billPay,
  billPayAll,
  billParts,
  cardPay,
  saveBill,
  subAdd,
  subIgnore,
  subDismiss,
  subBack,
  billRaise,
  billsView,
  billsAll,
  billsRest,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
