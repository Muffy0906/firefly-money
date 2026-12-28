import { html, htmlList, type Html } from '../core/html';
import { AuthError, getAll } from '../core/api';
import { App, fmtD, fmtDate, fmtDay, isoDate, leadDays, money, money0, num, parseIso, S, sameName, todayIso, weekOrder } from '../core/base';
import { head, ICON_X, opt, toast } from '../core/dom';
import { type Group, type Split, catDot, normGroup } from '../core/feed';
import { catColors } from '../features/catcolors';
import { LS, addDays, bizDay, daysBetween, monthsFrom } from '../core/helpers';
import { isAsset, isCard, isLiab, lists } from '../core/lists';
import { convertToPrimary, inPrimary, isForeign } from '../core/fx';
import { VIEWS, hashWith, route } from '../core/router';
import { billAmount, billDatesTo, billsFrom, recentSpending } from './bills';
import { loanHistory } from './loans';
import { isRefundTag } from '../features/refunds';
import { findRecurring, payeeKey } from '../features/subs';
import { cashBands } from '../features/predict';
import { CAL_DAYS, cashCalendar } from '../features/cashcal';
import { projectMonthly, usualDay, type Hist } from '../features/projections';
import { leavesOut, panelHead } from '../core/ui';
import { bigLimit, cardEstimates, dayProfile, chosenMonths, spendMonths, typicalMonth, weeklySpend } from '../features/everyday';
import { median } from '../features/predict';
import type { At, FFBill, FFGroup, FFSplit } from '../core/firefly';

/* ================= Safe-to-spend forecast ================= */
type Income = { name: string, amount: number, p: { kind: 'semimonthly', days: [number, number] } | { kind: 'every', n: number } | { kind: 'monthly', day: number }, last: string, salary: boolean };
function detectIncome(groups: Group[], accIds: string[], months: string[] = []) {
  const by: Record<string, { name: string, list: { d: string, a: number, cat: string }[] }> = {};
  groups.forEach(g => g.splits.forEach(s => {
    if (s.type !== 'deposit' || s.tags.some(isRefundTag) || !accIds.includes(s.destination_id)) return;
    const src = S.lists!.byId[s.source_id]; if (src && isLiab(src)) return;          // loan money isn't income
    (by[s.source_id] = by[s.source_id] || { name: s.source_name, list: [] }).list.push({ d: String(s.date).slice(0, 10), a: s.amount, cat: s.category });
  }));
  const out: Income[] = [];
  Object.values(by).forEach(({ name, list }) => {
    if (list.length < 3) return;
    list.sort((a, b) => a.d.localeCompare(b.d));
    const recent = list.slice(-6), amts = recent.map(x => x.a).sort((a, b) => a - b), typical = amts[Math.floor(amts.length / 2)];
    if (!(typical > 0) || recent.filter(x => Math.abs(x.a - typical) / typical < .2).length < 3) return;   // needs a usual amount: the median, so a double-pay month doesn't hide the salary
    const gaps = recent.slice(1).map((x, i) => daysBetween(recent[i].d, x.d)).sort((a, b) => a - b), gap = gaps[Math.floor(gaps.length / 2)];
    const doms = recent.map(x => +x.d.slice(8, 10));
    let p: Income['p'];
    if (gap >= 12 && gap <= 17) {
      // Semimonthly pay lands either on the 15th and the last day of the month, or the 1st and the 15th.
      const late = doms.filter(d => d >= 25).length, mid = doms.filter(d => d >= 11 && d <= 18).length, early = doms.filter(d => d <= 3).length;
      const lateMid = late && mid && late + mid >= doms.length - 1, earlyMid = early && mid && early + mid >= doms.length - 1;
      p = lateMid ? { kind: 'semimonthly', days: [15, 31] } : earlyMid ? { kind: 'semimonthly', days: [1, 15] } : { kind: 'every', n: 14 };
    } else if (gap >= 26 && gap <= 35) { const s = doms.slice().sort((a, b) => a - b), med = s[Math.floor(s.length / 2)]; p = { kind: 'monthly', day: med >= 28 ? 31 : med }; }
    else if (gap >= 6 && gap <= 8) p = { kind: 'every', n: 7 };
    else return;
    const last = recent[recent.length - 1].d;
    if (daysBetween(last, todayIso()) > gap * 1.8) return;                                  // stopped arriving
    const inMonths = list.filter(x => months.includes(x.d.slice(0, 7))).map(x => x.a);      // months picked on the Forecast page set the amount
    out.push({ name, amount: inMonths.length ? median(inMonths) : typical, p, last, salary: recent.some(x => /salary|payroll/i.test(x.cat)) });
  });
  return out;
}
function incomeDates(inc: Income, from: string, to: string) {
  const out: string[] = [], p = inc.p;
  if (p.kind === 'every') { for (let d = addDays(inc.last, p.n); d <= to; d = addDays(d, p.n)) if (d >= from) out.push(d); }
  else monthsFrom(from, to).forEach(([y, m]) => (p.kind === 'semimonthly' ? p.days : [p.day]).forEach(day => { const d = bizDay(y, m, day); if (d > inc.last && d >= from && d <= to) out.push(d); }));
  return out.sort();
}
// A planned purchase, raise or subscription on the Forecast page (money.fcWhatIf)
type WhatIf = { id: string, label: string, amount: number, date: string, repeat: string };
type FcEvent = { date: string, label: string, kind: string, amount: number, key: string, off?: boolean, after?: number, note?: string, ratios?: number[] };
// How far ahead the forecast looks: the range picked on the Forecast page, which the Overview's card and Ask use too
export const fcHorizon = () => +LS.get('fcDays', 60) || 60;
export const horizonText = (h: number) => h === 365 ? '12 months' : h === 180 ? '6 months' : h + ' days';
// "… is projected to drop below zero on Nov 3, reaching its lowest, -$1,858, on Jan 10." The low point is named when it's later
export function shortText(m: { sel: string, name: string, firstNeg: string, min: number, minDate: string }) {
  // "All bank accounts" is added up into one balance, so the sentence speaks of that balance
  return (m.sel === 'all' ? 'your combined bank balance' : m.name) + ' is projected to drop below zero on ' + fmtDate(m.firstNeg || m.minDate)
    + (m.firstNeg && m.firstNeg !== m.minDate ? ', reaching its lowest, ' + money0(m.min) + ', on ' + fmtDate(m.minDate) : ', to ' + money0(m.min)) + '.';
}
export async function forecastModel(sel: string, horizon: number, withWhatIfs = false) {
  const L = await lists();
  const banks = L.own.filter(a => isAsset(a) && !isCard(a));
  const from = todayIso(), to = addDays(from, horizon);
  const spendingP = recentSpending(), picked: string[] = LS.get('fcMonths', []);
  const monthsList = spendMonths((await spendingP).flatMap(g => g.splits.map(x => String(x.date))), from), used = chosenMonths(monthsList, picked);
  const only = used.custom ? used.months : [];
  // Deposits reach back to the earliest picked month, so its pay amounts can be used
  const depStart = only.length && only[0] + '-01' < addDays(from, -120) ? only[0] + '-01' : addDays(from, -120);
  const [deps, recs, bills, xfers, ahead] = await Promise.all([
    getAll('/transactions', { type: 'deposit', start: depStart, end: from }),
    getAll('/recurrences'),
    getAll('/bills', { start: billsFrom(from), end: to }),     // from the 1st, to see bills still unpaid from earlier this month
    getAll('/transactions', { type: 'transfer', start: addDays(from, -400), end: from }),     // card payments, for projecting the next ones
    getAll<FFGroup>('/transactions', { type: 'all', start: addDays(from, 1), end: to }),     // what is entered already, dated later: not in today's balance
    catColors(),
  ]);
  const depGroups = deps.map(normGroup);
  // Default account: the one your salary lands in.
  if (!sel) {
    const guess = detectIncome(depGroups, banks.map(a => a.id)).sort((a, b) => (+b.salary - +a.salary) || b.amount - a.amount)[0];
    const hit = guess && depGroups.flatMap(g => g.splits).find(s => s.source_name === guess.name);
    sel = hit ? hit.destination_id : (banks[0] || {}).id;
  }
  const accIds = sel === 'all' ? banks.map(a => a.id) : [sel];
  const start = accIds.reduce((s, id) => s + ((L.byId[id] || {}).balance || 0), 0);
  const ev: FcEvent[] = [];
  const add = (date: string, label: string, kind: string, amount: number, series: string, note?: string, ratios?: number[]) => { if (date >= from && date <= to && amount) ev.push({ date, label, kind, amount, key: kind + ':' + series, note, ratios }); };
  const incomes = detectIncome(depGroups, accIds, only);
  incomes.forEach(inc => incomeDates(inc, from, to).forEach(d => add(d, inc.name, inc.salary ? 'Payday' : 'Income', inc.amount, inc.name)));
  recs.forEach(r => {
    const at = r.attributes; if (at.active === false) return;
    if (bills.some(b => b.attributes.active !== false && sameName(String(b.attributes.name), String(at.title)))) return;      // the same payment is already a bill: count it once
    const t: Partial<FFSplit> = (at.transactions || [])[0] || {}, occ = (at.repetitions || []).flatMap(x => x.occurrences || []).map(d => String(d).slice(0, 10));
    // a transfer between two of the accounts in view moves money inside them: it isn't money out or in
    const sign = accIds.includes(String(t.source_id)) ? (accIds.includes(String(t.destination_id)) ? 0 : -1) : accIds.includes(String(t.destination_id)) ? 1 : 0;
    if (sign) recurDates([...new Set(occ)].sort(), to, at.repeat_until ? String(at.repeat_until).slice(0, 10) : '').forEach(d => add(d, at.title, 'Recurring', sign * inPrimary(t.amount, t.currency_code), 'rec' + r.id));
  });
  const loans = L.own.filter(a => isLiab(a) && a.debt > 0), [hist, spending] = await Promise.all([loanHistory(loans, true), spendingP]);
  const fcLoans: FcLoan[] = loans.map(l => {
    const h = hist[l.id], p = l.plan, last = h && h.last ? h.last : null;
    // The account the payments come from: the one named in the loan's plan, or the one that paid it last
    const named = p && p.amount > 0 && p.from ? L.accounts.find(x => sameName(x.name, p.from)) : null;
    return { id: l.id, name: l.name, debt: l.debt, plan: p && p.amount > 0 ? { amount: p.amount, day: p.day || 0 } : null,
      src: named ? named.id : p && p.amount > 0 && p.from ? null : last ? last.from : null, last, pays: h ? h.pays : [] };
  });
  scheduledPayments({ from, to, accIds, loans: fcLoans, bills, payers: billPayers(spending.flatMap(g => g.splits)) })
    .forEach(e => add(e.date, e.label, e.kind, e.amount, e.series));
  // Bills and recurring transactions in a currency with no exchange rate can't be in the balance: say so
  const left = [...new Set([...bills.map(b => b.attributes), ...recs.map(r => ({ active: r.attributes.active, ...(r.attributes.transactions || [])[0] }))]
    .filter(x => x.active !== false && isForeign(x.currency_code) && convertToPrimary(1, x.currency_code) == null).map(x => String(x.currency_code)))];
  const firstPay = ev.filter(e => e.kind === 'Payday' || e.kind === 'Income').map(e => e.date).sort()[0];
  // The card is paid from the account that paid it last; one paid from another bank account isn't taken out of this one
  const lastPayer: Record<string, { d: string, from: string }> = {};
  xfers.map(normGroup).forEach(g => g.splits.forEach(x => { const d = String(x.date).slice(0, 10); if (x.type === 'transfer' && (!lastPayer[x.destination_id] || d > lastPayer[x.destination_id].d)) lastPayer[x.destination_id] = { d, from: x.source_id }; }));
  L.own.filter(a => isCard(a) && a.balance < 0).forEach(c => {
    const payer = lastPayer[c.id]; if (payer && !accIds.includes(payer.from)) return;
    let d;
    if (c.paymentDate) { const day = +String(c.paymentDate).slice(8, 10); d = monthsFrom(from, to).map(([y, m]) => isoDate(new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()), 12))).find(x => x >= from); }
    add(d || firstPay || addDays(from, 7), 'Pay off ' + c.name, 'Card', c.balance, 'card' + c.id);
  });
  // Projected: later card payments and monthly bills with no fixed amount (utilities), from last month and the same month last year
  const proj = (day: number, hist: Hist[], key: string, name: string, src: string, known?: Record<string, number>) => {
    if (!accIds.includes(src)) return;
    projectMonthly({ key, name, day, hist, known, months: only }, from, to).forEach(p => add(p.date, p.name, 'Projected', -p.amount, p.key, 'from ' + p.basis));
  };
  const recToCards = new Set(recs.map(r => String(((r.attributes.transactions || [])[0] || {}).destination_id)));
  const paysBy: Record<string, { d: string, a: number, from: string }[]> = {};
  xfers.map(normGroup).forEach(g => g.splits.forEach(x => { if (x.type === 'transfer' && L.byId[x.destination_id] && isCard(L.byId[x.destination_id])) (paysBy[x.destination_id] = paysBy[x.destination_id] || []).push({ d: String(x.date).slice(0, 10), a: x.amount, from: x.source_id }); }));
  const everyday = !!LS.get('fcEveryday', true);
  // Without the day-to-day estimate, later card payments are projected from what was paid before
  L.own.filter(a => !everyday && isCard(a) && paysBy[a.id] && !recToCards.has(a.id)).forEach(c => {
    const pays = paysBy[c.id].sort((a, b) => a.d.localeCompare(b.d)), payoff = ev.find(e => e.key === 'Card:card' + c.id);
    const day = c.paymentDate ? +String(c.paymentDate).slice(8, 10) : usualDay(pays.map(p => ({ date: p.d, amount: p.a })));
    // This month's payoff, if still to come, is the card's current balance
    proj(day, pays.map(p => ({ date: p.d, amount: p.a })), 'card' + c.id, 'Pay off ' + c.name, pays[pays.length - 1].from, payoff ? { [payoff.date.slice(0, 7)]: -payoff.amount } : undefined);
  });
  const billNames = new Set(bills.map(b => String(b.attributes.name).trim().toLowerCase())), hidden = new Set(LS.get('subsHidden', []));
  const charges = spending.flatMap(g => g.splits.filter(x => x.type === 'withdrawal').map(x => ({ date: x.date, amount: x.amount, payeeId: x.destination_id, payee: x.destination_name, billId: x.bill_id, src: x.source_id })));
  const toLoan = (x: { destination_id: string }) => !!L.byId[x.destination_id] && isLiab(L.byId[x.destination_id]);      // (its payments are planned above, up to what is still owed)
  const monthly = findRecurring(charges, from).filter(r => r.freq === 'monthly' && !r.skip && !toLoan({ destination_id: r.payeeId }) && !hidden.has(payeeKey(r)) && !billNames.has(r.payee.trim().toLowerCase()));
  monthly.forEach(r => {
    const cs = charges.filter(c => c.payeeId === r.payeeId).sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const hist = cs.map(c => ({ date: String(c.date).slice(0, 10), amount: c.amount }));
    proj(usualDay(hist), hist, 'pay' + r.payeeId, r.payee, cs[cs.length - 1].src);
  });
  // Day-to-day spending: the usual month of the chosen months, without one-offs and the categories left out.
  // Counted: what leaves the accounts in view other than payments already scheduled, and everything on the cards they pay
  const splits = spending.flatMap(g => g.splits.filter(x => x.type === 'withdrawal')).map(x => ({ ...x, date: String(x.date).slice(0, 10) }));
  const limit = bigLimit(splits.filter(x => !toLoan(x)).map(x => x.amount)), skipCats = new Set<string>(LS.get('fcSkipCats', []));
  const billed = new Set(splits.filter(x => x.bill_id).map(x => x.destination_id)), projected = new Set(monthly.map(r => r.payeeId));
  const recTo = new Set(recs.map(r => String(((r.attributes.transactions || [])[0] || {}).destination_id)));
  const scheduled = (x: typeof splits[number]) => !!x.bill_id || billed.has(x.destination_id) || projected.has(x.destination_id) || recTo.has(x.destination_id) || billNames.has(x.destination_name.trim().toLowerCase());
  const cards = L.own.filter(a => isCard(a) && !recToCards.has(a.id) && lastPayer[a.id] && accIds.includes(lastPayer[a.id].from));
  const fromBank = (x: typeof splits[number]) => accIds.includes(x.source_id) && !(L.byId[x.source_id] && isCard(L.byId[x.source_id])) && !scheduled(x);
  const flexible = splits.filter(x => used.months.includes(x.date.slice(0, 7)) && !toLoan(x) && (fromBank(x) || cards.some(c => c.id === x.source_id)));
  const usual = flexible.filter(x => x.amount <= limit && !skipCats.has(x.category));
  const bigOnes = flexible.filter(x => x.amount > limit && !scheduled(x)).sort((a, b) => b.amount - a.amount).slice(0, 5).map(x => ({ date: x.date, payee: x.destination_name, amount: x.amount }));
  const within = flexible.filter(x => x.category && x.amount <= limit);
  const cats = [...new Set(within.map(x => x.category))].map(name => ({ name, amount: within.filter(x => x.category === name).reduce((s, x) => s + x.amount, 0) / used.months.length, off: skipCats.has(name) }))
    .sort((a, b) => b.amount - a.amount).slice(0, 12);
  let everydayMonth = 0;
  if (everyday && used.months.length) {
    const ratios = (t: { amount: number, totals: number[] }) => t.amount > 0 ? t.totals.map(v => v / t.amount) : undefined;
    const bank = typicalMonth(usual.filter(fromBank), used.months);
    if (bank.amount > 0) { everydayMonth += bank.amount; weeklySpend(bank.amount, from, to, dayProfile(usual.filter(fromBank), used.months)).forEach(p => add(p.date, 'Everyday spending', 'Everyday', -p.amount, 'bank', 'estimate', ratios(bank))); }
    // On cards: paid on the card's due date, or on paydays when it has none
    const paydays = [...new Set(ev.filter(e => e.kind === (ev.some(x => x.kind === 'Payday') ? 'Payday' : 'Income')).map(e => e.date))].sort();
    cards.forEach(c => {
      const t = typicalMonth(usual.filter(x => x.source_id === c.id), used.months); if (!(t.amount > 0)) return;
      const payoff = ev.find(e => e.key === 'Card:card' + c.id), after = payoff ? payoff.date : from;
      let days: string[] = paydays;
      if (c.paymentDate) { const day = +String(c.paymentDate).slice(8, 10); days = monthsFrom(from, to).map(([y, m]) => isoDate(new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()), 12))); }
      else if (!days.length) { days = []; for (let d = addDays(after, 30); d <= to; d = addDays(d, 30)) days.push(d); }
      everydayMonth += t.amount;
      cardEstimates(t.amount, from, days.filter(d => d > after && d <= to), dayProfile(usual.filter(x => x.source_id === c.id), used.months)).forEach(p => add(p.date, 'Pay off ' + c.name + ' (new spending)', 'Everyday', -p.amount, 'card' + c.id, 'estimate', ratios(t)));
    });
  }
  enterAhead(ev, ahead.flatMap(g => normGroup(g).splits), accIds, from, to);
  // Your what-ifs: a purchase, a raise, a new subscription... (only on the Forecast page, not in the Overview's card)
  const whatIfs: WhatIf[] = withWhatIfs ? LS.get('fcWhatIf', []) : [];
  whatIfs.forEach(w => whatIfDates(w, from, to).forEach(d => add(d, w.label, 'What if', w.amount, 'whatif' + w.id)));
  const excluded = new Set(LS.get('fcExclude', []));
  ev.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);
  // base: the same balance without the what-ifs, to show what they change
  let bal = start, min = start, minDate = from, base = start, minBase = start, firstNeg = '';
  const byDay: Record<string, number> = {}, baseDay: Record<string, number> = {};
  ev.forEach(e => {
    e.off = excluded.has(e.key); if (!e.off) { bal += e.amount; if (e.kind !== 'What if') base += e.amount; }
    e.after = bal; byDay[e.date] = bal; baseDay[e.date] = base; if (bal < min) { min = bal; minDate = e.date; } if (bal < 0 && !firstNeg) firstNeg = e.date; minBase = Math.min(minBase, base);
  });
  const series: { d: string, v: number, b: number }[] = []; let run = start, runB = start;
  for (let d = from; d <= to; d = addDays(d, 1)) { if (byDay[d] !== undefined) { run = byDay[d]; runB = baseDay[d]; } series.push({ d, v: run, b: runB }); }
  const careful = scenario(start, from, to, ev, 'careful'), hopeful = scenario(start, from, to, ev, 'hopeful');
  // The likely range (Forecast page only): the scheduled events replayed with realistic misses in the flexible ones
  const likely = withWhatIfs ? cashBands(start, horizon, ev.filter(e => !e.off).map(e => ({ day: daysBetween(from, e.date), amount: e.amount, kind: e.kind, ratios: e.ratios }))) : null;
  const buffer = +LS.get('fcBuffer', 100), whatIfOn = ev.some(e => e.kind === 'What if' && !e.off);
  const nextPay = ev.find(e => !e.off && (e.kind === 'Payday' || e.kind === 'Income'));
  return { sel, accIds, name: sel === 'all' ? 'all bank accounts' : sel && (L.byId[sel] || {}).name || 'your account', banks, start, ev, series, min, minDate, buffer,
    safe: Math.max(0, Math.floor(min - buffer)), short: min < 0 ? -min : 0, firstNeg, nextPay, incomes, horizon, whatIfs, whatIfOn, left,
    safeBase: Math.max(0, Math.floor(minBase - buffer)), minBase, careful, hopeful, likely,
    basis: { everyday, everydayMonth, available: monthsList, months: used.months, custom: used.custom, cats, bigOnes } };
}
/* ---------- Loan payments and bills ----------
   A loan payment is often a Firefly bill too (the bill tracks it; the loan knows what's still owed), so the same payment
   would show up twice. The link is the bill on the loan's own payments: a payment into the loan that Firefly matched
   to a bill. A bill that has never been matched to one is linked by name (the bill's name holds the loan's whole
   name), but only when its amount is within 10% of the loan's monthly payment too. A linked pair becomes one "Payment to <loan>" on the bill's due dates (Firefly works those out,
   and knows which are paid), for the loan's planned payment if it has one, and never more than is still owed. */
export type FcLoan = { id: string, name: string, debt: number, plan: { amount: number, day: number } | null, src: string | null,
  last: { d: string, a: number, from: string } | null, pays: { d: string, a: number, bill?: string }[] };
// What an event is about, for its right-click menu (data-ctx, features/menuitems.ts)
export const eventCtx = (e: { kind: string, key: string }) => {
  const id = e.key.slice(e.key.indexOf(':') + 1), n = id.replace(/^[a-z]+/, '');
  return ({ Bill: '#/transactions?bill=' + n, Card: '#/account/' + n, Loan: '#/account/' + n, Recurring: 'recur:' + n, Payday: 'payee:' + id, Income: 'payee:' + id } as Record<string, string>)[e.kind] || '';
};
/* What is entered in Firefly already with a later date takes its day in the forecast, in place of the bill, pay or usual
   payment it was entered for: the nearest one of the same kind within ten days. */
export function enterAhead(ev: FcEvent[], splits: Split[], accIds: string[], from: string, to: string) {
  const fits = (e: FcEvent, s: Split, amount: number) => {
    const id = e.key.slice(e.key.indexOf(':') + 1), called = (x: string) => sameName(e.label, x);
    if (e.amount > 0 !== amount > 0) return false;
    return e.kind === 'Bill' ? id === 'bill' + s.bill_id || !s.bill_id && (called(s.description) || called(s.destination_name)) : e.kind === 'Loan' ? id === 'loan' + s.destination_id : e.kind === 'Card' ? id === 'card' + s.destination_id
      : e.kind === 'Projected' ? id === 'pay' + s.destination_id || id === 'card' + s.destination_id : e.kind === 'Recurring' ? called(s.description) : e.kind === 'Payday' || e.kind === 'Income' ? id === s.source_name : false;
  };
  splits.forEach(s => {
    const date = String(s.date).slice(0, 10), out = accIds.includes(s.source_id), into = accIds.includes(s.destination_id), amount = out === into ? 0 : out ? -Math.abs(s.amount) : Math.abs(s.amount);
    if (!amount || date <= from || date > to) return;
    const away = (e: FcEvent) => Math.abs(daysBetween(date, e.date)), it = ev.filter(e => away(e) <= 10 && fits(e, s, amount)).sort((a, b) => away(a) - away(b))[0];
    if (it) ev.splice(ev.indexOf(it), 1);
    ev.push({ date, label: s.description || s.destination_name, kind: 'Upcoming', amount, key: 'Upcoming:tx' + s.jid });
  });
}
type Scheduled = { date: string, label: string, kind: string, amount: number, series: string };
const norm = (s: unknown) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export function loanBills(loans: FcLoan[], bills: FFBill[]) {
  const out: Record<string, string> = {}, billIds = new Set(bills.map(b => String(b.id)));
  loans.forEach(l => l.pays.forEach(p => { if (p.bill && billIds.has(String(p.bill)) && !out[p.bill]) out[p.bill] = l.id; }));
  const linked = new Set(Object.values(out));
  bills.forEach(b => {
    const id = String(b.id), name = norm(b.attributes.name), amt = billAmount(b.attributes); if (out[id] || !name) return;
    const l = loans.find(l => {
      if (linked.has(l.id)) return false;
      const ln = norm(l.name), monthly = l.plan ? l.plan.amount : l.last ? l.last.a : 0;
      const sameish = ln === name || (ln.length >= 5 && ` ${name} `.includes(` ${ln} `));      // "Harbor Loan", "Payment to Harbor Loan"
      return sameish && monthly > 0 && Math.abs(amt - monthly) <= monthly * .1;
    });
    if (l) { out[id] = l.id; linked.add(l.id); }
  });
  return out;
}
// The account each bill is paid from: the source of the latest charge Firefly linked to it
export function billPayers(splits: { bill_id: string, source_id: string, date: string }[]) {
  const out: Record<string, { from: string, d: string }> = {};
  splits.forEach(s => { if (s.bill_id && (!out[s.bill_id] || String(s.date) > out[s.bill_id].d)) out[s.bill_id] = { from: s.source_id, d: String(s.date) }; });
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.from]));
}
export function scheduledPayments(o: { from: string, to: string, accIds: string[], loans: FcLoan[], bills: FFBill[], payers: Record<string, string> }) {
  const { from, to, accIds } = o, out: Scheduled[] = [], done = new Set<string>();
  const add = (date: string, label: string, kind: string, amount: number, series: string) => { if (date >= from && date <= to && amount) out.push({ date, label, kind, amount, series }); };
  // A bill's dates up to the end, with any still unpaid from before today counted today (once each: overdue)
  const billDates = (at: At<FFBill>) => billDatesTo(at, to).map(d => ({ d: d < from ? from : d, late: d < from }));
  const links = loanBills(o.loans, o.bills.filter(b => b.attributes.active !== false));
  o.loans.forEach(l => {
    const h = l.last, p = l.plan;
    const bill = o.bills.find(b => links[String(b.id)] === l.id);
    if (bill && l.src) {
      done.add(String(bill.id));
      if (!accIds.includes(l.src)) return;                               // paid from another account
      const amount = p ? p.amount : billAmount(bill.attributes);
      let left = l.debt;
      billDates(bill.attributes).forEach(({ d, late }) => {
        if (left <= 0) return;
        const amt = Math.min(amount, left); left -= amt;
        add(d, 'Payment to ' + l.name + (late ? ' (overdue)' : ''), 'Loan', -amt, 'loan' + l.id);
      });
      return;
    }
    if (p) {
      if (!l.src || !accIds.includes(l.src)) return;
      const day = p.day || (h ? +h.d.slice(8, 10) : 1);
      let left = l.debt;
      monthsFrom(addDays(from, -31), to).forEach(([y, m]) => {
        const d = isoDate(new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()), 12));
        if (left <= 0 || d > to) return;
        if (h && h.d >= addDays(d, -20)) return;                          // already paid for this month
        if (d < from && daysBetween(d, from) > 10) return;                // long past: not counted
        const amt = Math.min(p.amount, left); left -= amt;
        add(d < from ? from : d, 'Payment to ' + l.name, 'Loan', -amt, 'loan' + l.id);
      });
      return;
    }
    if (!h || daysBetween(h.d, from) > 75) return;
    if (!accIds.includes(h.from)) return;
    let left = l.debt;
    const day = +h.d.slice(8, 10);
    monthsFrom(addDays(h.d, 20), to).forEach(([y, m]) => {
      const d = isoDate(new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()), 12));
      if (d <= h.d || left <= 0) return;
      const amt = Math.min(h.a, left); left -= amt;
      add(d < from ? from : d, 'Payment to ' + l.name, 'Loan', -amt, 'loan' + l.id);
    });
  });
  o.bills.forEach(b => {
    const at = b.attributes, id = String(b.id);
    if (at.active === false || done.has(id)) return;
    // Charged to a card or another account: it comes out of this one only when that's paid (the card payoff)
    const payer = o.payers[id]; if (payer && !accIds.includes(payer)) return;
    billDates(at).forEach(({ d, late }) => add(d, at.name + (late ? ' (overdue)' : ''), 'Bill', -billAmount(at), 'bill' + b.id));
  });
  return out;
}
/* Scenarios around the likely line. Careful: income that isn't a steady paycheck doesn't come, and bills and recurring
   payments run 10% higher. Hopeful: bills and recurring payments come in 10% lower. */
export function scenarioAmount(e: { kind: string, amount: number }, kind: 'careful' | 'hopeful') {
  const flexible = e.amount < 0 && (e.kind === 'Bill' || e.kind === 'Recurring' || e.kind === 'Projected' || e.kind === 'Everyday');
  if (kind === 'careful') return e.kind === 'Income' ? 0 : flexible ? e.amount * 1.1 : e.amount;
  return flexible ? e.amount * .9 : e.amount;
}
function scenario(start: number, from: string, to: string, ev: FcEvent[], kind: 'careful' | 'hopeful') {
  const byDay: Record<string, number> = {}; let bal = start, min = start, minDate = from;
  ev.forEach(e => { if (e.off) return; bal += scenarioAmount(e, kind); byDay[e.date] = bal; if (bal < min) { min = bal; minDate = e.date; } });
  const v: number[] = []; let run = start;
  for (let d = from; d <= to; d = addDays(d, 1)) { if (byDay[d] !== undefined) run = byDay[d]; v.push(run); }
  return { v, min, minDate, end: run };
}
/* Firefly lists only the next few dates of a recurring transaction, so a long forecast carries on at the same rhythm:
   monthly on the same day, every n days for weekly-ish gaps, or yearly. */
export function recurDates(occ: string[], to: string, until: string) {
  const out = occ.slice(), end = until && until < to ? until : to;
  if (occ.length >= 2) {
    const gaps = occ.slice(1).map((d, i) => daysBetween(occ[i], d)).sort((a, b) => a - b), gap = gaps[Math.floor(gaps.length / 2)];
    const last = occ[occ.length - 1], day = +last.slice(8, 10);
    if (gap >= 27 && gap <= 32) monthsFrom(addDays(last, 1), end).forEach(([y, m]) => { const d = isoDate(new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()), 12)); if (d > last && d <= end) out.push(d); });
    else if (gap >= 360 && gap <= 370) { for (let y = +last.slice(0, 4) + 1, d = y + last.slice(4); d <= end; y++, d = y + last.slice(4)) out.push(d); }
    else if (gap >= 1 && gap <= 92) for (let d = addDays(last, gap); d <= end; d = addDays(d, gap)) out.push(d);
  }
  return out.filter(d => d <= end);
}
// The days a what-if happens between from and to: once, every month on its day, or every two weeks
export function whatIfDates(w: WhatIf, from: string, to: string) {
  if (w.repeat === 'monthly') { const day = +w.date.slice(8, 10); return monthsFrom(w.date, to).map(([y, m]) => isoDate(new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()), 12))).filter(d => d >= from && d >= w.date && d <= to); }
  if (w.repeat === 'biweekly') { const out: string[] = []; for (let d = w.date; d <= to; d = addDays(d, 14)) if (d >= from) out.push(d); return out; }
  return w.date >= from && w.date <= to ? [w.date] : [];
}
function forecastChart(m: Awaited<ReturnType<typeof forecastModel>>) {
  const W = innerWidth < 600 ? 420 : 960, H = W < 960 ? 180 : 220, pt = 14, pb = 26, s = m.series, n = s.length;
  const band = LS.get('fcBand', true) ? m : null;
  const lk = band && m.likely && m.likely.p10.length === n ? m.likely : null,
    lo = Math.min(0, ...s.map(x => x.v), ...s.map(x => x.b), ...(band ? band.careful.v : []), ...(lk ? lk.p10 : [])),
    hi = Math.max(...s.map(x => x.v), ...s.map(x => x.b), ...(band ? band.hopeful.v : []), ...(lk ? lk.p90 : []), 1), span = hi - lo || 1;
  const x = (i: number) => (W - 8) * i / Math.max(1, n - 1) + 4, y = (v: number) => pt + (H - pt - pb) * (1 - (v - lo) / span);
  let path = '';
  s.forEach((p, i) => { path += (i ? ' H' + x(i).toFixed(1) + ' V' : 'M' + x(i).toFixed(1) + ' ') + y(p.v).toFixed(1); });
  const area = path + ' V' + y(lo).toFixed(1) + ' H' + x(0).toFixed(1) + ' Z';
  const step = (v: number[]) => v.map((b, i) => (i ? ' H' + x(i).toFixed(1) + ' V' : 'M' + x(i).toFixed(1) + ' ') + y(b).toFixed(1)).join('');
  // The band between careful and hopeful: along the hopeful line, then back along the careful one
  const bandPath = lk ? step(lk.p90) + [...lk.p10.keys()].reverse().map(i => ' L' + x(i).toFixed(1) + ' ' + y(lk.p10[i]).toFixed(1)).join('') + ' Z'
    : band ? step(band.hopeful.v) + [...band.careful.v.keys()].reverse().map(i => ' L' + x(i).toFixed(1) + ' ' + y(band.careful.v[i]).toFixed(1))
      .join('') + ' Z'
    : '';
  let basePath = '';
  if (m.whatIfOn) s.forEach((p, i) => { basePath += (i ? ' H' + x(i).toFixed(1) + ' V' : 'M' + x(i).toFixed(1) + ' ') + y(p.b).toFixed(1); });
  const byDate: Record<string, FcEvent[]> = {};
  m.ev.filter(e => !e.off).forEach(e => { (byDate[e.date] = byDate[e.date] || []).push(e); });
  const dots = htmlList(Object.entries(byDate).map(([d, list]) => {
    const i = daysBetween(s[0].d, d), last = list[list.length - 1], cx = x(i).toFixed(1), cy = y(last.after!).toFixed(1);
    const tip = fmtDate(d) + '\n' + list.map(e => e.label + '  ' + (e.amount > 0 ? '+' : '') + money(e.amount)).join('\n') + '\nBalance after: ' + money(last.after!);
    const net = list.reduce((t, e) => t + e.amount, 0);
    return html`<g class="pt" data-tip="${tip}"><rect x="${+cx - 10}" y="${pt}" width="20" height="${H - pt - pb}" fill="transparent"/><circle class="dot" cx="${cx}" cy="${cy}" r="${list.length > 1 ? 5 : 3.5}" fill="${net > 0 ? 'var(--good)' : 'var(--spend)'}"/></g>`;
  }));
  const every = n > 120 ? Math.ceil(n / (W < 960 ? 5 : 12)) : W < 960 && n > 35 ? 14 : 7,
    ticks = htmlList(s.filter((p, i) => i % every === 0)
      .map(p => {
        const i = daysBetween(s[0].d, p.d); return html`<text x="${x(i)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : 'middle'}">${fmtDay(p.d)}</text>`;
      }));
  return html`<svg viewBox="0 0 ${W} ${
    H
    }" role="img" aria-label="Projected balance"><defs><linearGradient id="fcg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--good)" stop-opacity=".22"/><stop offset="1" stop-color="var(--good)" stop-opacity="0"/></linearGradient></defs>${
    lo < 0 ? html`<rect x="0" y="${y(0)}" width="${W}" height="${y(lo) - y(0)}" fill="var(--alarm)" opacity=".08"/>` : ''}<line x1="0" x2="${W}" y1="${
    y(0)}" y2="${y(0)}" stroke="var(--line)" stroke-dasharray="4 4"/><path class="soft" d="${area}" fill="url(#fcg)" style="color:var(--good)"/>${
    bandPath ? html`<path class="band" d="${bandPath}" fill="var(--muted)" opacity=".12"/><path d="${
      step(band!.careful.v)}" fill="none" stroke="var(--warn)" stroke-width="1.6" stroke-dasharray="2 3"/>` : ''
    }${
    basePath ? html`<path d="${basePath}" fill="none" stroke="var(--muted)" stroke-width="1.6" stroke-dasharray="5 4"/>` : ''}<path d="${
    path}" fill="none" stroke="var(--good)" stroke-width="2.2"/>${dots}${ticks}</svg>`;
}
/* What the estimates are based on: the months, day-to-day spending on or off, categories left out, and the one-offs */
function basisPanel(m: Awaited<ReturnType<typeof forecastModel>>) {
  const b = m.basis; if (!b.available.length) return '';
  const label = (k: string) => fmtD(k + '-01', { month: 'short', year: 'numeric' });
  const priv = !!LS.get('privacy', false);
  const months = htmlList(b.available.map(k => { const on = b.months.includes(k); return html`<button type="button" class="${on ? 'on' : ''}" aria-pressed="${on}" data-month="${k}" data-onclick="App.fcMonth(this.dataset.month)">${label(k)}</button>`; }));
  const cats = htmlList(b.cats.map(c => html`<button type="button" class="${c.off ? '' : 'on'}" aria-pressed="${!c.off}" data-cat="${c.name}" data-ctx="category:${c.name}" data-onclick="App.fcCat(this.dataset.cat)">${catDot(c.name)}${c.name} <span class="num">${priv ? '' : money0(c.amount)}</span></button>`));
  const big = htmlList(b.bigOnes.map(o => html`<div class="row fc-one" data-ctx="payee:${o.payee}"><span class="name">${o.payee}<div class="sub-s" data-ui>${
    fmtDate(o.date)}</div></span><span style="display:flex;gap:12px;align-items:center"><span class="num">${
    money(o.amount)}</span><button type="button" class="btn small" data-payee="${o.payee}" data-amount="${
    o.amount.toFixed(2)}" data-onclick="App.fcExpect(this.dataset.payee, this.dataset.amount)">Expect again</button></span></div>`));
  // Folded on every visit (data-shut: the router closes it when the page is put away); it stays open while you change it
  return html`<details class="panel td-fold" data-shut style="margin-bottom:var(--card-gap)"><summary><h2>Based on these months</h2></summary><label class="check" style="margin:0 0 8px"><input type="checkbox"${
    b.everyday ? ' checked' : ''
    } data-onchange="App.fcEveryday(this.checked)"> Everyday spending</label><p class="lead">Tap a month to use it or leave it out. They set the usual pay, variable payments and everyday spending.${
    b.custom ? html` <button type="button" class="link" data-onclick="App.fcMonthsReset()">Use the last 6 months</button>` : ''
    }</p><div class="picks" role="group" aria-label="Months used">${
    months}</div>${
    b.everyday ? html`<p class="sub-s" style="margin:0 0 12px">Everyday spending, usual month: <strong class="num">${
      money0(b.everydayMonth)
      }</strong>. Tap a category to leave it out (amounts are monthly averages).</p><div class="picks" role="group" aria-label="Categories counted">${
      cats}</div>` : ''
    }${
    big ? html`<h2 style="font-size:15px;margin:0 0 4px">Large one-offs not counted</h2><p class="lead">Is one of these coming again? Add it as a what-if.</p><div class="list">${
      big}</div>` : ''
    }</details>`;
}
/* The next 30 days as a calendar (same cells as Daily spending): shade = chance of being below zero, dots = money in/out, ring = tightest day */
function cashCalPanel(m: Awaited<ReturnType<typeof forecastModel>>) {
  const s = m.series.slice(0, CAL_DAYS), lk = m.likely && m.likely.pNeg.length >= s.length ? m.likely : null;
  const days = cashCalendar({ dates: s.map(x => x.d), bal: s.map(x => x.v), events: m.ev, pNeg: lk ? lk.pNeg : undefined, p10: lk ? lk.p10 : undefined });
  if (days.length < 2) return '';
  const lead = leadDays(parseIso(days[0].iso)), tight = days.find(d => d.tightest)!, risky = days.filter(d => d.risk);
  const priv = !!LS.get('privacy', false);      // hide amounts means hide them from the aria-label too, not just blur them on screen
  let cells: Html | string = '';
  for (let i = 0; i < lead; i++) cells = html`${cells}<span class="hm-cell pad"></span>`;
  days.forEach(d => {
    const pct = d.risk ? Math.round(30 + 70 * Math.min(1, Math.max(d.pNeg, d.bal < 0 ? 1 : 0))) : 0;
    const tip = fmtDay(d.iso) + (d.inn ? '\nIn  ' + (priv ? 'hidden' : '+' + money(d.inn)) : '') + (d.out ? '\nOut  ' + (priv ? 'hidden' : '-' + money(d.out)) : '') + '\nBalance  ' + (priv ? 'hidden' : money(d.bal))
      + (lk ? '\nChance below zero  ' + (d.pNeg < .01 ? 'under 1%' : Math.round(d.pNeg * 100) + '%') : d.bal < 0 ? '\nBelow zero' : '') + (d.tightest ? '\nTightest day' : '');
    cells = html`${cells}<button type="button" class="hm-cell cc-cell${d.i === 0 ? ' today' : ''}${d.tightest ? ' tight' : ''}${d.risk ? ' risk' : ''}"${
      pct ? html` style="--p:${pct}%"` : ''} tabindex="${d.i === 0 ? 0 : -1}" data-ctx="day:${d.iso}" data-tip="${tip}" aria-label="${tip.replace(/\n/g, ', ')}"><span class="cc-n">${
      +d.iso.slice(8, 10)}</span>${
      d.inn || d.out ? html`<i class="cc-dots">${d.inn ? html`<b class="in"></b>` : ''}${d.out ? html`<b class="out"></b>` : ''}</i><span class="cc-amt">${
        d.inn ? html`<em class="in num">+${money0(d.inn)}</em>` : ''}${d.out ? html`<em class="out num">−${money0(d.out)}</em>` : ''}</span>` : ''
      }</button>`;
  });
  for (let i = lead + days.length; i % 7; i++) cells = html`${cells}<span class="hm-cell pad"></span>`;
  const foot = html`<span>Tightest: <strong class="num ${tight.bal < 0 ? 'neg' : ''}">${money0(tight.bal)}</strong> on ${fmtDay(tight.iso)}</span><span>${
    risky.length ? html`<strong class="neg">${risky.length} day${risky.length === 1 ? '' : 's'}</strong> at risk of going below zero`
      : 'No day at risk of going below zero'
    }</span>`;
  return html`<section class="panel cc" style="margin-bottom:var(--card-gap)">${
    panelHead('Cash flow calendar', html`The next ${days.length} days of this forecast · tap a day for what comes in and goes out`)
    }<div class="cc-body"><div class="cc-main"><div class="hm"><div class="hm-dow">${
    htmlList(weekOrder(['S', 'M', 'T', 'W', 'T', 'F', 'S']).map(x => html`<span>${x}</span>`))
    }</div><div class="hm-grid" role="toolbar" data-arrows="7" aria-label="Cash flow calendar">${
    cells
    }</div></div></div><div class="cc-side"><div class="cc-key"><span><b class="in"></b> money in</span><span><b class="out"></b> money out</span><span><i class="sw risk"></i> chance of going below zero</span><span><i class="sw tight"></i> tightest day</span></div><div class="hm-foot">${
    foot}</div></div></div>${
    lk ? '' : html`<p class="sub-s" style="margin:12px 0 0">Too few scheduled payments to estimate the chance of going below zero; shading shows only days projected below zero.</p>`
    }</section>`;
}
VIEWS.forecast = async (r, paint) => {
  const sel = r.q.account || LS.get('fcAccount', ''), horizon = +(r.q.days || fcHorizon());
  const m = await forecastModel(sel, horizon, true);
  if (paint.live && m.sel) { const was = LS.get('fcLog', []), log = logForecast(was, m.sel, todayIso(), m.series.length > 30 ? m.series[30].b : undefined, m.start); if (JSON.stringify(log) !== JSON.stringify(was)) LS.set('fcLog', log); }
  const kinds: Record<string, string> = { Payday: 'good', Income: 'good', Recurring: '', Loan: 'warn', Card: 'warn', Projected: 'warn', Everyday: 'warn', Bill: '', 'What if': 'warn' };
  const rows = htmlList(m.ev.map(e => html`<tr data-ctx="${eventCtx(e)}"${e.off ? html` style="opacity:.45"` : ''}><td class="sel"><input type="checkbox"${
    e.off ? '' : ' checked'} title="Include in the forecast" aria-label="Include in the forecast" data-key="${
    e.key}" data-onchange="App.fcToggle(this.dataset.key, this.checked)"></td><td class="date hide-s">${fmtDay(e.date)}</td><td><div class="desc">${
    e.label}</div><span class="chip ${kinds[e.kind] || ''}">${e.kind}</span>${
    e.note ? html`<span class="sub-s"> ${e.note}</span>` : ''}<span class="sub-s show-s">${
    fmtDay(e.date)}</span></td><td class="amt${e.amount > 0 ? ' pos' : ''}">${
    e.amount > 0 ? '+' : ''}${money(e.amount)}</td><td class="amt ${e.after! < 0 ? 'neg' : ''}">${e.off ? '—' : money(e.after!)}</td></tr>`));
  const headline = m.short
    ? html`<div class="eyebrow">Heads up</div><div class="big num negative" data-count="${-m.short}">${
      money0(-m.short)}</div><div class="sub-s" style="margin-top:8px">Your balance is projected to go below zero on <strong>${
      fmtDate(m.firstNeg || m.minDate)}</strong>${
      m.firstNeg && m.firstNeg !== m.minDate ? html` and reach its lowest, <strong>${money(m.min)}</strong>, on ${fmtDate(m.minDate)}`
        : html`, to <strong>${money(m.min)}</strong>`
      }. Move money in or delay a payment before then.</div>`
    : html`<div class="eyebrow">Safe to spend</div><div class="big num" data-count="${m.safe}">${
      money0(m.safe)}</div><div class="sub-s" style="margin-top:8px">${
      m.nextPay ? 'Across the next ' + horizonText(m.horizon) + ', while still covering everything below' : 'While still covering everything below'
      } and keeping a ${
      money0(m.buffer)} cushion.</div>`;
  const whatIfNote = m.whatIfOn ? html`<div class="sub-s" style="margin-top:8px">Without your what-ifs: ${m.minBase < 0 ? html`<span class="neg">${money0(m.minBase)} at the lowest</span>` : money0(m.safeBase) + ' safe to spend'}.</div>` : '';
  const REPEAT: Record<string, string> = { once: 'once', monthly: 'every month', biweekly: 'every 2 weeks' };
  const wiRows = htmlList(m.whatIfs.map(w => html`<div class="row"><span class="name">${w.label} <span class="sub-s" data-ui>${
    fmtDay(w.date)} · ${REPEAT[w.repeat] || 'once'}</span></span><span style="display:flex;gap:12px;align-items:center"><span class="num${
    w.amount > 0 ? ' pos' : ''}">${w.amount > 0 ? '+' : ''}${
    money(w.amount)}</span><button type="button" class="round" aria-label="Remove" data-onclick="App.fcWhatIfDel('${w.id}')">${ICON_X}</button></span></div>`));
  const whatIfPanel = html`<section class="panel" style="margin-bottom:var(--card-gap)">${
    panelHead('What if…', 'Try a purchase, a raise or a new subscription and see where the balance goes. The dashed line is the forecast without them.')}${
    wiRows ? html`<div class="list" style="margin-bottom:16px">${wiRows}</div>` : ''
    }<form class="whatif" data-onsubmit="event.preventDefault();App.fcWhatIfAdd(this)"><input type="text" name="label" aria-label="What it is" placeholder="e.g. New laptop" required><select name="sign" aria-label="Spend or receive"><option value="-1">I spend</option><option value="1">I receive</option></select><input type="number" name="amount" aria-label="Amount" step="0.01" min="0.01" placeholder="Amount" required><input type="date" name="date" aria-label="Date" value="${
    todayIso()}" required><select name="repeat" aria-label="Repeats">${
    htmlList(Object.entries(REPEAT).map(([k, l]) => opt(k, l, 'once')))}</select><button class="btn">Add</button></form></section>`;
  paint(html`${head('Forecast', m.name + ' over the next ' + horizonText(m.horizon),
      html`<select class="fc-pick" aria-label="Account" data-onchange="App.fcSet('account', this.value)" style="width:auto">${
        htmlList(m.banks.map(a => opt(a.id, a.name, m.sel)))}${
        opt('all', 'All bank accounts', m.sel)}</select><select aria-label="Time span" data-onchange="App.fcSet('days', this.value)" style="width:auto">${
        htmlList([[30, '30 days'], [60, '60 days'], [90, '90 days'], [180, '6 months'], [365, '1 year']].map(([d, l]) => opt(d, l, m.horizon)))}</select>`)
      }<section class="hero" style="margin-bottom:var(--card-gap)"><div>${
      headline}${leavesOut(m.left)}${whatIfNote}</div><div class="stats"><div class="stat"><div class="eyebrow">Balance now</div><div class="val num">${
      money0(m.start)}</div></div><div class="stat"><div class="eyebrow">Lowest point</div><div class="val num ${m.min < 0 ? 'neg' : ''}">${
      money0(m.min)}</div><div class="sub">${
      fmtDay(m.minDate)
      }</div></div><div class="stat"><div class="eyebrow">Keep at least</div><div class="val num"><input type="number" aria-label="Keep at least" min="0" step="10" value="${
      m.buffer
      }" data-onchange="App.fcBuffer(this.value)" style="width:110px;font-size:20px;padding:4px 12px"></div><div class="sub">kept aside, never counted as spendable</div></div></div></section><section class="panel chart" style="margin-bottom:var(--card-gap)"><h2>Projected balance</h2><div class="panel-head"><p class="lead" style="margin:0">Each dot is a scheduled payment or deposit · the shaded area is below zero</p><label class="check" style="margin:0"><input type="checkbox"${
      LS.get('fcBand', true) ? ' checked' : ''} data-onchange="App.fcBand(this.checked)"> Likely range</label></div>${
      forecastChart(m)}${
      LS.get('fcBand', true) ? html`<p class="sub-s" style="margin:12px 0 0">${
        m.likely ? html`Shaded band: where the balance lands in 8 of 10 simulated runs (bills, card payoffs and projected payments vary a little; an odd income may not arrive). ${
            m.basis.everyday ? 'Everyday spending swings like the months used. ' : 'Day-to-day spending isn’t simulated. '}${
            m.likely.pBelowZero > 0 ? html`Went below zero in <strong class="neg">${Math.round(m.likely.pBelowZero * 100)}%</strong> of runs. ` : ''
            }Safe to spend with 90% confidence: <strong>${
            money0(Math.max(0, Math.floor(m.likely.minP10 - m.buffer)))}</strong>.`
          : html`Too few scheduled payments to estimate a range.`
        } Careful (dotted: only steady paychecks arrive and bills run 10% higher): lowest <strong class="${
        m.careful.min < 0 ? 'neg' : ''}">${money0(m.careful.min)}</strong> on ${fmtDay(m.careful.minDate)}.</p>` : ''
      }</section>${
      cashCalPanel(m)}${accuracyPanel(m)}${basisPanel(m)}${
      whatIfPanel
      }<section class="panel flush"><div style="padding:var(--card-pad) var(--card-pad) 8px"><h2 style="font-size:15px;margin:0 0 4px">What’s coming</h2><p class="lead" style="margin-bottom:8px">Untick anything that won’t happen — the forecast remembers.</p></div>${
      rows ? html`<table class="tbl"><thead><tr><th class="sel"></th><th class="hide-s">Date</th><th>What</th><th class="r">Amount</th><th class="r">Balance after</th></tr></thead><tbody>${
          rows}</tbody></table>`
        : html`<div class="center-empty">Nothing scheduled in this period.</div>`
      }</section><p class="sub-s" style="margin-top:16px">How this works: paydays are spotted from deposits that repeat on a schedule${
      m.incomes.length ? ' ('
        + m.incomes.map(i => i.name + ' ' + money0(i.amount) + ' '
          + ({ semimonthly: 'twice a month', monthly: 'monthly', every: 'every ' + (i.p as { n?: number }).n + ' days' }[i.p.kind])).join(', ')
        + ')' : ''
      }. It adds your recurring transactions, bills (except ones charged to a credit card, which are paid with the card), loan payments that repeat monthly (once, when a loan payment is also a bill), and assumes each credit card balance is paid in full on its due date — or on your next payday if the card has no due date in Firefly. ${
      m.basis.everyday ? 'Everyday spending is estimated from the months above, so “safe to spend” is what’s left beyond your usual spending.'
        : 'Day-to-day card spending isn’t predicted: whatever you put on a card also has to come out of this “safe to spend”.'
      }</p>`);
};
function fcToggle(key: string, on: boolean) {
  const s = new Set(LS.get('fcExclude', [])); on ? s.delete(key) : s.add(key); LS.set('fcExclude', [...s]); route();
}
function fcSet(k: string, v: string) { LS.set(k === 'account' ? 'fcAccount' : 'fcDays', v); location.hash = hashWith({ [k]: v }); }
function fcWhatIfAdd(f: HTMLFormElement) {
  const amount = Math.abs(num(f.amount.value)), label = f.label.value.trim();
  if (!amount || !label || !f.date.value) return toast(!label ? 'Give it a name.' : !amount ? 'Enter an amount above zero.' : 'Pick a date', true);
  LS.set('fcWhatIf', [...LS.get('fcWhatIf', []), { id: Date.now().toString(36), label, amount: amount * +f.sign.value, date: f.date.value, repeat: f.repeat.value }]);
  route();
}
function fcWhatIfDel(id: string) { LS.set('fcWhatIf', LS.get('fcWhatIf', []).filter((w: WhatIf) => w.id !== id)); route(); }
function fcMonth(k: string) {
  forecastMonths().then(({ available, months }) => {
    const s = new Set(months); s.has(k) ? s.delete(k) : s.add(k);
    LS.set('fcMonths', available.filter(m => s.has(m))); route();      // none left: back to the last 6
  });
}
async function forecastMonths() {
  const gs = await recentSpending(), available = spendMonths(gs.flatMap(g => g.splits.map(x => String(x.date))), todayIso());
  return { available, ...chosenMonths(available, LS.get('fcMonths', [])) };
}
function fcMonthsReset() { LS.set('fcMonths', []); route(); }
function fcEveryday(on: boolean) { LS.set('fcEveryday', !!on); route(); }
function fcCat(name: string) { const s = new Set<string>(LS.get('fcSkipCats', [])); s.has(name) ? s.delete(name) : s.add(name); LS.set('fcSkipCats', [...s]); route(); }
// A one-off from the past, filled into the what-if form for you to pick the date
function fcExpect(payee: string, amount: string) {
  const f = document.querySelector<HTMLFormElement>('form.whatif'); if (!f) return;
  (f.elements.namedItem('label') as HTMLInputElement).value = payee; (f.elements.namedItem('amount') as HTMLInputElement).value = amount;
  (f.elements.namedItem('sign') as HTMLSelectElement).value = '-1';
  const date = f.elements.namedItem('date') as HTMLInputElement; date.scrollIntoView({ block: 'center' }); date.focus();
}
function fcBuffer(v: string) { LS.set('fcBuffer', Math.max(0, num(v))); route(); }
function fcBand(on: boolean) { LS.set('fcBand', !!on); route(); }

/* ---------- How close past forecasts came ----------
   Once a day per account, the forecast notes the balance it expects 30 days out (without what-ifs). When that day
   comes, the balance then is compared with it. Kept with the synced settings, so every device adds to the record. */
export type FcCheck = { acct: string, made: string, for: string, v: number, actual?: number };
export function logForecast(log: FcCheck[], acct: string, today: string, projected: number | undefined, balance: number) {
  let out = log.map(c => ({ ...c }));
  // Settle the ones due: today's balance stands in for a day up to 3 days late (the app wasn't opened on the day)
  out.forEach(c => { if (c.acct === acct && c.actual == null && c.for <= today && daysBetween(c.for, today) <= 3) c.actual = balance; });
  out = out.filter(c => c.actual != null || c.for >= today);
  if (projected != null && !out.some(c => c.acct === acct && c.made === today)) out.push({ acct, made: today, for: addDays(today, 30), v: Math.round(projected) });
  return out.slice(-80);
}
function accuracyPanel(m: Awaited<ReturnType<typeof forecastModel>>) {
  const done = (LS.get('fcLog', []) as FcCheck[]).filter(c => c.acct === m.sel && c.actual != null).sort((a, b) => b.for.localeCompare(a.for));
  const waiting = (LS.get('fcLog', []) as FcCheck[]).filter(c => c.acct === m.sel && c.actual == null).length;
  if (!done.length) return waiting ? html`<p class="sub-s" style="margin:-8px 0 20px">Checking accuracy: ${waiting} forecast${waiting === 1 ? '' : 's'} noted so far. The first comparison shows up 30 days after the first one.</p>` : '';
  const avg = done.reduce((s, c) => s + Math.abs(c.actual! - c.v), 0) / done.length;
  return html`<section class="panel" style="margin-bottom:var(--card-gap)"><div class="panel-head"><h2>How close past forecasts came</h2><span class="neutral">off by ${
    money0(avg)} on average</span></div><p class="lead">Each one is the balance expected 30 days ahead, next to what it really was.</p><div class="list">${
    htmlList(done.slice(0, 6).map(c => {
      const d = c.actual! - c.v;
      return html`<div class="row"><span class="name">${fmtDay(c.for)} <span class="sub-s" data-ui>forecast on ${
        fmtDay(c.made)}</span></span><span class="num">${money0(c.v)} → ${money0(c.actual!)} <span class="${
        Math.abs(d) < 1 ? 'neutral' : d > 0 ? 'pos' : 'neg'}">${d > 0 ? '+' : ''}${money0(d)}</span></span></div>`;
    }))
    }</div></section>`;
}
async function safeCard() {
  try {
    const m = await forecastModel(LS.get('fcAccount', ''), fcHorizon());
    return html`<section class="panel"><div class="panel-head"><h2>${
      m.short ? 'Heads up' : 'Safe to spend'}</h2><a class="link" href="#/forecast">Forecast</a></div>${
      m.short ? html`<div class="total num neg">${money0(-m.short)}</div><p class="sub-s" style="margin:0">In the next ${horizonText(m.horizon)}, ${
        shortText(m)}</p>`
        : html`<div class="total num pos">${money0(m.safe)}</div><p class="sub-s" style="margin:0">${horizonText(m.horizon)} ahead · after upcoming bills, rent, card payoffs and loan payments</p>`}${leavesOut(m.left)}</section>`;
  } catch (e) {
    if (e instanceof AuthError) return '';      // the sign-in screen is on its way
    return html`<section class="panel"><div class="panel-head"><h2>Safe to spend</h2><a class="link" href="#/forecast">Forecast</a></div><div class="total num">—</div><p class="sub-s" style="margin:0">Can’t be worked out right now: not all of your bills and spending could be loaded.</p></section>`;
  }
}

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  fcToggle,
  fcSet,
  fcBuffer,
  fcBand,
  fcMonth,
  fcMonthsReset,
  fcEveryday,
  fcCat,
  fcExpect,
  fcWhatIfAdd,
  fcWhatIfDel,
  safeCard,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
