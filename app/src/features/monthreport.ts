import { Html, html, htmlList, joinHtml } from '../core/html';
import { t as tr } from '../core/spanish';
import { getAll } from '../core/api';
import { App, rowSum, arr, fmtDay, money, money0, monthRange, type Range, sumDiff, todayIso, txHref } from '../core/base';
import { closeDrawer, openDrawer } from '../core/dom';
import { gone, sorry } from '../core/arrive';
import { catDot, keepTx, nameAvatar, normGroup } from '../core/feed';
import { LS, addDays, daysBetween } from '../core/helpers';
import { lists } from '../core/lists';
import { route } from '../core/router';
import { billDays } from '../pages/bills';
import { type Refund, insight, lessRefundTx } from './refunds';
import { barChart } from './charts';
import { pageCard, pageOpt } from './pageopts';
import { type Mover, chargesOf, lessRefundCharges, trends } from './unusual';
import { emptyNote, listMore, panelHead, said } from '../core/ui';
import type { FFBill, FFGroup, FFInsight, Listed } from '../core/firefly';

/* ================= One month's report =================
   What Reports adds when it covers one month: a few plain sentences on top, the month against a usual one, and cards
   for the biggest purchases, new payees, payees up and down, bills and spending week by week.
   "Usual" is the average of the months before (three, unless Customize says otherwise). For a month still under way it is
   the same point in each of them (as the Overview does), not the whole months spread evenly: rent paid on the 1st would
   look like overspending otherwise. A finished month is set against the whole earlier months. */
export type Month = ReturnType<typeof monthRange>;
const shows = (card: string) => pageCard('reports', card);
const usualOver = () => pageOpt('reports', 'usual') as number;
// The earliest date any of it looks at, so the refunds for all its ranges come in one request
export const monthSince = (cur: Month) => monthRange(cur.y, cur.m - 12).start;
// The month's last day so far, and how many days that makes
const soFarOf = (cur: Month) => { const t = todayIso(), soFar = cur.end >= t; return { soFar, days: daysBetween(cur.start, soFar ? t : cur.end) + 1 }; };

// Income sources picked for the first tile ("Earned" counts every deposit; picking only your pay shows what it really is).
// Saved on this device; none picked = every deposit.
export const paySources = () => new Set((LS.get('recapSources', []) as unknown[]).map(String));
export const paidBy = (res: Listed<FFInsight>, on: Set<string>) => arr(res).filter(x => on.has(String(x.id))).reduce((a, x) => a + rowSum(x), 0);
export const payLink = (n: number) => html`<button type="button" class="link" data-onclick="App.payForm()">${n ? n + ' source' + (n === 1 ? '' : 's') : 'Count only my pay'}</button>`;
async function payForm() {
  const L = await lists(), on = paySources();
  openDrawer('Income to count',
    html`<form id="payForm" data-onsubmit="event.preventDefault();App.paySave(this)"><p class="sub-s" style="margin:0 0 12px">Pick the sources that are your pay. The first number on Reports then counts only those; Net and everything else still use all deposits. Pick none to count every deposit.</p>${
      htmlList(L.revenue.map(a => html`<label class="check"><input type="checkbox" name="src" value="${a.id}"${on.has(a.id) ? ' checked' : ''}> ${
        a.name}</label>`))
      }${
      L.revenue.length ? '' : emptyNote('No income sources yet.')}</form>`,
    html`<span class="grow"></span><button type="button" class="btn" data-onclick="App.closeDrawer()">Cancel</button><button type="button" class="btn primary" data-onclick="App.submit('payForm')">Save</button>`);
}
function paySave(f: HTMLFormElement) {
  LS.set('recapSources', [...f.querySelectorAll<HTMLInputElement>('input[name=src]:checked')].map(b => b.value));
  closeDrawer(); route();
}

/* ---------- What it reads, besides the report's own numbers ---------- */
// (past: the usual months that could be read. What the cards need goes through the page's read(), so one that fails says so, see core/arrive.ts)
type MonthData = { before: FFInsight[], sources: FFInsight[], past: [FFInsight[], FFInsight[]][], payees: FFInsight[], spends: FFGroup[], bills: FFBill[], refunds: Refund[] };
export async function loadMonth(cur: Month, rs: Promise<Refund[]>, read: <T>(p: Promise<T>) => Promise<T>): Promise<MonthData> {
  const k = usualOver(), { soFar, days } = soFarOf(cur), last = addDays(cur.start, -1), before = { start: monthRange(cur.y, cur.m - k).start, end: last };
  const g = (path: string, p: Range) => insight(path, p, rs), quiet = (path: string, p: Range) => g(path, p).catch(() => []);      // quiet: no comparison without it
  const wins = Array.from({ length: k }, (_, i) => { const m = monthRange(cur.y, cur.m - 1 - i), e = addDays(m.start, days - 1); return { start: m.start, end: soFar && e < m.end ? e : m.end }; });
  const [inc, sources, past, payees, spends, bills, refunds] = await Promise.all([
    quiet('/insight/income/total', before), paySources().size ? quiet('/insight/income/revenue', before) : [],
    Promise.all(wins.map(w => Promise.all([g('/insight/expense/category', w), g('/insight/expense/no-category', w)]).catch(() => null))),
    shows('fresh') || shows('notes') ? read(g('/insight/expense/expense', { start: monthSince(cur), end: last })) : [],
    // (the merchants card needs the months before too: the same request then covers both)
    read(getAll('/transactions', { start: shows('merchants') ? monthRange(cur.y, cur.m - 5).start : cur.start, end: cur.end, type: 'withdrawal' })),
    shows('bills') || shows('notes') ? read(getAll('/bills', { start: cur.start, end: cur.end })) : [],
    read(rs),
  ]);
  return { before: inc, sources, past: past.filter(x => x !== null), payees, spends, bills, refunds };
}

/* ---------- What it shows ---------- */
// "▲ $200 (+12%) vs usual": green when that's the good way (up: going up is not, as for spending)
const vsUsual = (now: number, then: number, up = 'up') => {
  if (!then) return '';
  const d = now - then, pct = Math.round(d / then * 100);
  if (Math.abs(pct) < 3) return html`<span class="neutral">about the same as usual</span>`;
  return html`<span class="${(d > 0) === (up === 'up') ? 'ink' : 'down'}">${d > 0 ? '▲' : '▼'} ${money0(Math.abs(d))} (${pct > 0 ? '+' : ''}${pct}%)</span> vs usual`;
};
type CatRow = { name: string, v: number };
// (net: null when what was earned or spent couldn't be read)
export function monthReport(cur: Month, D: MonthData, { earned, spent, net, cats, payees }: { earned: number, spent: number, net: number | null, cats: CatRow[], payees: FFInsight[] }) {
  const t = todayIso(), k = usualOver(), { soFar, days } = soFarOf(cur), groups = D.spends.map(normGroup), rs = gone(D.refunds) ? [] : D.refunds;
  // (what came back is a purchase below zero, and the one-offs that are left out aren't here, so these add up to Spent)
  const splits = (lessRefundTx(D.spends, rs) || []).map(normGroup).flatMap(g => g.splits.filter(s => s.type === 'withdrawal').map(s => ({ ...s, gid: g.id, day: String(s.date).slice(0, 10) }))).filter(s => s.day >= cur.start && s.day <= cur.end);
  // Months with no spending don't pull the average down. Income isn't compared until the month is over: paydays come in lumps, so half a month says little.
  const past = D.past.map(([c, none]) => ({ cats: arr(c), none: sumDiff(none) })).map(h => ({ ...h, total: h.cats.reduce((a, x) => a + rowSum(x), 0) + h.none }));
  const div = Math.max(1, past.filter(h => h.total > 0).length), usual = new Map<string, number>(), later = new Map<string, number>();
  const add = (m: Map<string, number>, name: string, v: number) => { if (v) m.set(name, (m.get(name) || 0) + v); };
  past.forEach(h => { h.cats.forEach(x => add(usual, x.name, rowSum(x) / div)); add(usual, 'Uncategorized', h.none / div); });
  // Spending already entered for later this month isn't set against the same days of the months before
  if (soFar) splits.filter(s => s.day > t).forEach(s => add(later, s.category || 'Uncategorized', s.amount));
  const over = (x: CatRow) => x.v - (later.get(x.name) || 0) - (usual.get(x.name) || 0);
  const total = (m: Map<string, number>) => [...m.values()].reduce((a, v) => a + v, 0);

  // A category's amount against its usual, beside the ring
  const catSub = (x: CatRow) => {
    const u = usual.get(x.name) || 0, d = over(x), big = Math.abs(d) >= 20 && (!u || Math.abs(d) / u >= 0.15);
    return html`${money0(x.v)}${!past.length ? '' : !u ? ' · ' + tr('new') : big ? html` · <span class="${d > 0 ? 'ink' : 'down'}">${tr(d > 0 ? '{amount} over' : '{amount} under', { amount: money0(Math.abs(d)) })}</span>` : ' · ' + tr('usual')}`;
  };
  const pay = paySources();
  const income = (now: number) => {
    const then = (pay.size ? paidBy(D.sources, pay) : sumDiff(D.before)) / (past.length < k ? k : div);
    const vs = soFar ? then && 'usually ' + money0(then) + ' a month' + (pay.size ? '' : ', all deposits') : vsUsual(now, then, 'down');
    return html`${vs ? html`${vs} · ` : ''}${payLink(pay.size)}`;
  };

  // The biggest purchases, and the day with the most spending
  const bought = splits.filter(s => s.amount > 0), buys = [...bought].sort((a, b) => b.amount - a.amount).slice(0, pageOpt('reports', 'top')), shown = new Set(buys.map(s => s.gid)), byDay = new Map<string, number>();
  splits.forEach(s => add(byDay, s.day, s.amount));
  const bigDay = [...byDay].sort((a, b) => b[1] - a[1])[0];
  // Payees paid this month and not once in the twelve months before
  const seen = new Set(arr(D.payees).map(x => String(x.id))), fresh = arr(payees).filter(x => !seen.has(String(x.id)) && rowSum(x) > 0).sort((a, b) => rowSum(b) - rowSum(a));
  // A bill can be paid or due on several days (in two parts, every week): it counts once, and as paid when nothing of it is left
  const { days: billOn, sum: billSum } = billDays(D.bills, t, cur), onDays = Object.values(billOn).flat();
  const bills = [...new Set(onDays.map(x => x.key))].map(k => onDays.filter(x => x.key === k)), late = bills.flatMap(xs => xs.find(x => x.state === 'late') || []);

  // A few plain sentences up top
  const notes: Html[] = [], noNew = gone(payees, D.payees);
  if (earned && net !== null && !shows('kpis')) notes.push(net >= 0 ? said('You kept {n} of what came in ({amount}).', Math.round(net / earned * 100) + '%', { amount: money0(net) }) : said('You spent {n} more than came in.', money0(-net)));
  const mover = cats.filter(x => usual.get(x.name)).sort((a, b) => Math.abs(over(b)) - Math.abs(over(a)))[0];
  if (mover && Math.abs(over(mover)) >= 25) notes.push(said(over(mover) > 0 ? '{name} was {n} above usual.' : '{name} was {n} below usual.', money0(Math.abs(over(mover))), { name: mover.name === 'Uncategorized' ? tr('Uncategorized') : mover.name }));
  if (bigDay && bigDay[1] > 0) notes.push(html`Your biggest day was ${fmtDay(bigDay[0])}: ${money0(bigDay[1])}.`);
  if (fresh.length && !noNew) notes.push(html`${fresh.length} new payee${fresh.length === 1 ? '' : 's'}, starting with ${fresh[0].name}.`);
  if (late.length) notes.push(html`<span class="up">${late.length} bill${late.length === 1 ? ' is' : 's are'} overdue.</span>`);

  groups.filter(g => shown.has(g.id)).forEach(keepTx);
  const cards = [
    shows('weeks') && html`<section class="panel chart">${panelHead('Week by week', 'What you spent each week')}${gone(D.spends, D.refunds) ? sorry() : weekBars(splits, cur, days) || emptyNote('No purchases.')}</section>`,
    shows('buys') && gone(D.spends) ? html`<section class="panel"><h2>Biggest purchases</h2>${sorry()}</section>`
      : shows('buys') && html`<section class="panel">${
        panelHead('Biggest purchases', html`${bought.length} purchase${bought.length === 1 ? '' : 's'} in all`)}${
        buys.length ? html`<div class="list">${
            htmlList(buys.map(s => html`<button type="button" class="row" data-onclick="App.editTx('${s.gid}')">${
              who(s.destination_name || s.description,
                html`${s.description}<br><span class="sub-s">${fmtDay(s.date)}${s.category ? html` · ${catDot(s.category)}${s.category}` : ''}</span>`)
              }<span class="num">${
              money(s.amount)}</span></button>`))
            }</div>`
          : emptyNote('No purchases.')
        }</section>`,
    shows('merchants') && !gone(D.spends, D.refunds) && merchants(trends(lessRefundCharges(chargesOf(groups), rs), soFar ? t : cur.end), soFar),
    shows('fresh') && html`<section class="panel">${panelHead('New payees', 'Paid this month and not in the year before')}${
      noNew ? sorry()
        : fresh.length ? listMore('moreFresh',
          fresh.map(x => html`<a class="row" href="#/account/${x.id}">${who(x.name)}<span class="num">${money(rowSum(x))}</span></a>`), 4)
        : emptyNote('No new payees. Same places as always.')
      }</section>`,
    shows('bills') && html`<section class="panel"><div class="panel-head"><h2>Bills</h2><a class="link" href="#/bills?view=calendar">Calendar</a></div>${
      gone(D.bills) ? sorry()
        : bills.length ? html`<p class="lead">${bills.filter(xs => xs.every(x => x.state === 'paid')).length} of ${
          bills.length} paid</p><div class="list"><div class="row"><span class="name">${tr('Paid')}</span><span class="num pos">${
          money0(billSum.paid)}</span></div><div class="row"><span class="name">${tr('Still due')}</span><span class="num">${money0(billSum.due)}</span></div>${
          late.length ? html`<div class="row"><span class="name">${
            tr('Overdue: {names}', { names: late.map(x => x.name).join(', ') })}</span><span class="num neg">${money0(billSum.late)}</span></div>` : ''
          }</div>`
        : emptyNote('No bills due this month.')
      }</section>`,
  ].filter(Boolean);
  return {
    income, catSub,
    spending: vsUsual(spent - total(later), total(usual)),
    catLead: !past.length ? undefined : html`Each category against ${k === 1 ? 'last month' : 'a usual month'}${soFar ? ' up to the same day' : ''}`,
    notes: notes.length && shows('notes') ? html`<section class="panel report-notes"><ul>${htmlList(notes.map(n => html`<li>${n}</li>`))}</ul></section>` : '',
    cards: joinHtml(cards, ''),
  };
}
const who = (name: string, text: Html | string = name) => html`<span class="name" style="display:flex;gap:12px;align-items:center">${nameAvatar(name, 'sm')}<span>${text}</span></span>`;
// What went out each week of the month, counted from the day it starts (the last one runs to the month's end)
function weekBars(splits: { day: string, amount: number }[], cur: Month, days: number) {
  const dim = daysBetween(cur.start, cur.end) + 1, on = (o: number) => addDays(cur.start, o), dayN = (o: number) => +on(o).slice(8, 10), mon = (o: number) => fmtDay(on(o)).replace(/\s*\d+$/, '');
  const wk = [0, 7, 14, 21, 28].filter(o => o < dim).map((from, i, l) => ({ from, to: (l[i + 1] ?? dim) - 1 })).filter(w => w.from < days);
  if (!splits.length) return '';
  return barChart(wk.map(w => ({ label: mon(w.from) + ' ' + dayN(w.from) + '–' + (mon(w.to) === mon(w.from) ? '' : mon(w.to) + ' ') + dayN(w.to),
      v: splits.filter(s => s.day >= on(w.from) && s.day <= on(w.to)).reduce((a, s) => a + s.amount, 0),
      go: txHref({ type: 'withdrawal' }, { start: on(w.from), end: on(w.to) }) })),
    v => money0(v), 'Spending by week', { w: 380, h: 190 }, true);
}
// Merchants you spent clearly more or less at than in the three months before (features/unusual.ts). Nothing when none stands out
function merchants({ risers, fallers }: { risers: Mover[], fallers: Mover[] }, soFar: boolean) {
  const row = (m: Mover) => html`<a class="row" href="${m.payeeId ? '#/account/' + m.payeeId : '#/transactions'}">${
    who(m.payee, html`${m.payee}<br><span class="sub-s">${tr(soFar ? 'Usually {amount} by now' : 'Usually about {amount}', { amount: money0(m.base) })}</span>`)
    }<span class="num ${
    m.delta > 0 ? 'ink' : 'down'}" style="text-align:right">${m.delta > 0 ? '▲' : '▼'} ${money0(Math.abs(m.delta))}<span class="sub-s" style="display:block">${
    soFar ? tr('{amount} so far', { amount: money0(m.now) }) : money0(m.now)}</span></span></a>`;
  const all = [...risers, ...fallers].sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));      // the biggest change first, either way
  return all.length ? html`<section class="panel">${panelHead('Payees up and down', soFar ? 'This month so far against the same days of the last 3 months' : 'Against the average of the 3 months before')}${listMore('moreMovers', all.map(row), 5)}</section>` : '';
}

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = { payForm, paySave };
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
