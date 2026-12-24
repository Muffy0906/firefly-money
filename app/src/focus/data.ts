import { html } from '../core/html';
import { getAll } from '../core/api';
import { type ApiData, absDiff, arr, fmtD, fmtDate, fmtDay, isoDate, money0, moneyIn, num, sumDiff, todayIso, txHref } from '../core/base';
import { normGroup } from '../core/feed';
import { isForeign } from '../core/fx';
import { addDays, daysBetween } from '../core/helpers';
import { t } from '../core/spanish';
import { insight, lessRefundTx, type Refund, refundsIn } from '../features/refunds';
import { nwMonths } from '../features/networth';
import { arrow, bars, delta, goMonth, line, type Row } from './parts';

/* The figures more than one Focus page needs. All of them come from the same requests as the usual pages (with refunds
   taken off spending the same way), so both layouts always agree and share what is already loaded. */
export type Span = { start: string, end: string };
export const span = (x: Span): Span => ({ start: x.start, end: x.end });

// What was spent on each day of a period, the first day first
export async function spentDays(x: Span): Promise<number[]> {
  const [tx, rs] = await Promise.all([getAll('/transactions', { ...span(x), type: 'withdrawal' }), refundsIn(x.start, x.end).catch(() => [] as Refund[])]);
  return byDay((lessRefundTx(tx, rs) || []).map(normGroup).map(g => ({ date: String(g.date), v: g.total })), x);
}
export function byDay(xs: { date: string, v: number }[], x: Span): number[] {
  const n = daysBetween(x.start, x.end) + 1, out = Array<number>(n).fill(0);
  xs.forEach(g => { const d = daysBetween(x.start, g.date.slice(0, 10)); if (d >= 0 && d < n) out[d] += g.v; });
  return out;
}
export const running = (v: number[]) => { let t = 0; return v.map(x => (t += x)); };

// Spent or earned in a period
export const spentIn = (x: Span, rs?: Promise<Refund[]>) => insight('/insight/expense/total', span(x), rs).then(sumDiff);
export const earnedIn = (x: Span, rs?: Promise<Refund[]>) => insight('/insight/income/total', span(x), rs).then(sumDiff);
// What was spent (withdrawals) or earned (deposits) in each of these periods, added up from one read of them all
export async function sumsOf(xs: Span[], type: 'withdrawal' | 'deposit'): Promise<number[]> {
  if (!xs.length) return [];
  const all = { start: xs[0].start, end: xs[xs.length - 1].end }, out = xs.map(() => 0);
  const [tx, rs] = await Promise.all([getAll('/transactions', { ...all, type }), refundsIn(all.start, all.end).catch(() => [] as Refund[])]);
  const add = (d: string, v: number) => { const i = xs.findIndex(x => d >= x.start && d <= x.end); if (i >= 0) out[i] += v; };
  tx.map(normGroup).forEach(g => add(String(g.date).slice(0, 10), g.total));
  rs.forEach(r => { if (type === 'withdrawal' || !r.oneOff) add(r.date, -r.amount); });      // (a refund is a deposit too: it comes off both)
  return out.map(v => Math.max(0, v));
}
// What a month usually comes to: the average of the ones before the last, from the first with anything in it
export function usualOf(sums: number[]) {
  const past = sums.slice(0, -1), first = past.findIndex(v => v);
  return first < 0 ? 0 : past.slice(first).reduce((s, v) => s + v, 0) / (past.length - first);
}

// "$42 a day for 8 days": what is left, spread over the days still to go
export const perDay = (left: number, days: number) => days > 1 ? money0(Math.floor(left / days)) + ' a day for ' + days + ' days' : 'for today';
// A month's running total as points of a line, each opening what was spent that day
export const dayPoints = (sum: number[], x: Span, tip: (day: string, v: number, i: number) => string = (d, v) => fmtDay(d) + '\n' + money0(v) + ' so far') =>
  sum.map((v, i) => { const d = addDays(x.start, i); return { label: '', v, tip: tip(d, v, i), go: txHref({ type: 'withdrawal' }, { start: d, end: d }) }; });

/* ---------- What it went on ---------- */
export type Share = { name: string, id: string, v: number, was: number };
// Which names to add it up by, and where what has none is counted
export type By = { path: string, none?: string };
export const BY_CAT: By = { path: '/insight/expense/category', none: '/insight/expense/no-category' }, BY_PAYEE: By = { path: '/insight/expense/expense' }, BY_SOURCE: By = { path: '/insight/income/revenue' };
// Each name's part of a period, and of the ones it is compared with (their average, when there are several); what has no
// category is a row of its own
export async function sharesIn(x: Span, was: Span[], rs?: Promise<Refund[]>, by: By = BY_CAT): Promise<Share[]> {
  const of = (r: Span) => Promise.all([insight(by.path, span(r), rs), by.none ? insight(by.none, span(r), rs).catch(() => []) : []]);
  const [now, ...then] = await Promise.all([of(x), ...was.map(w => of(w).catch(() => [[], []] as [ApiData, ApiData]))]), m = new Map<string, Share>();
  const used = then.filter(([xs, none]) => arr(xs).length || sumDiff(none)).length || 1;      // (a month before there was anything doesn't pull the average down)
  const put = (rows: ApiData, k: 'v' | 'was', part = 1) => arr(rows).forEach(c => { const id = String(c.id), e = m.get(id) || { name: String(c.name), id, v: 0, was: 0 }; e[k] += absDiff(c) / part; m.set(id, e); });
  put(now[0], 'v'); then.forEach(p => put(p[0], 'was', used));
  const un = sumDiff(now[1]), unWas = then.reduce((s, p) => s + sumDiff(p[1]), 0) / used;
  if (un || unWas) m.set('', { name: t('Uncategorized'), id: '', v: un, was: unWas });
  return [...m.values()].sort((a, b) => b.v - a.v);
}
// They are listed with a bar against the biggest and, when it moved, by how much
export const shareRows = (xs: Share[], href: (x: Share) => string, o: { upBad?: boolean, still?: boolean, most?: number } = {}): Row[] => {
  const most = o.most || Math.max(1, ...xs.map(x => x.v));
  return xs.map(x => ({ name: x.name, value: money0(x.v), note: o.still ? '' : moved(x.v, x.was, o.upBad), pct: x.v / most * 100, href: href(x) }));
};
export const catHref = (r: Span | null) => (x: Share) => x.id ? txHref({ category: x.id }, r || undefined) : '#/review';
// "↑ $120 vs. usual": how far a number is from what it is set against, in as few words as a narrow column holds
export const against = (d: number, what: string, upBad = true) => delta(d, a => a + ' vs. ' + what, upBad);
// How much it moved, when that is worth a word: a fifth or more of what it was, and not small change
export const moved = (v: number, was: number, upBad = true) => was && Math.abs(v - was) >= Math.max(15, was * .2) ? delta(v - was, a => a, upBad) : '';

// The names that moved the most against before, each with how much and what it was
export const changeRows = (xs: Share[], href: (x: Share) => string, before: string): Row[] =>
  xs.filter(c => Math.abs(c.v - c.was) >= Math.max(15, c.was * .1)).sort((a, b) => Math.abs(b.v - b.was) - Math.abs(a.v - a.was)).slice(0, 5)
    .map(c => ({ name: c.name, sub: money0(c.v) + ' · ' + (c.was >= 1 ? before + money0(c.was) : 'New'), value: html`${arrow(c.v > c.was, c.v > c.was)}${money0(Math.abs(c.v - c.was))}`, href: href(c) }));

/* ---------- Words ---------- */
// A month still to come has nothing to show yet
export const unstarted = (label: string, extra: unknown = '') => html`<section class="panel"><p class="fm-none">${label} hasn’t started yet.${extra ? html` ${extra}` : ''}</p></section>`;
// The days written under a month's chart: its first, a week apart, and its last (the first, the middle and the last on a phone)
export const dayTicks = (start: string, n: number): [number, string][] => (innerWidth < 600 ? [0, 14, n - 1] : [0, 7, 14, 21, n - 1]).filter((d, i, l) => d >= 0 && d < n && l.indexOf(d) === i).map(d => [d, fmtDay(addDays(start, d))]);
// "today", "tomorrow", "in 5 days", then the date
export function when(day: string, today = todayIso()) {
  const n = daysBetween(today, day);
  return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n > 1 && n <= 7 ? 'In ' + n + ' days' : n === -1 ? 'Yesterday' : fmtDay(day);
}
export const late = (day: string, today = todayIso()) => day < today ? html`<span class="up">${daysBetween(day, today) === 1 ? '1 day late' : daysBetween(day, today) + ' days late'}</span>` : when(day, today);
// An earlier month up to the day that is as far into it as today is into this one
export const lastMonthSoFar = (cur: Span, prev: Span, today: string): Span => { const e = addDays(prev.start, daysBetween(cur.start, today)); return { start: prev.start, end: e < prev.end ? e : prev.end }; };
// The next time a day of the month comes round (a card's payment day)
export function nextDay(day: number, today = todayIso()) {
  const y = +today.slice(0, 4), m = +today.slice(5, 7) - 1, on = (k: number) => isoDate(new Date(y, m + k, Math.min(day, new Date(y, m + k + 1, 0).getDate()), 12));
  return on(0) >= today ? on(0) : on(1);
}
// What a bill comes to. One in another currency with no exchange rate can't be added up, so it keeps its own
export function billMoney(amount: number, parts: ApiData[]) {
  const code = String(parts[0].attributes.currency_code || '');
  return amount || !isForeign(code) ? money0(amount) : moneyIn(parts.reduce((s, p) => s + (num(p.attributes.amount_min) + num(p.attributes.amount_max)) / 2, 0), code);
}

/* ---------- Months as bars ---------- */
export type MonthBar = { short: string, label: string, y: number, m: number, v: number };
// Pressing one shows that month on the page you're on, unless `go` says where else. on: the one that stands out (the last, unless said; -1 for none)
export const monthBars = (ms: MonthBar[], say: (v: number) => string, label: string, o: { limit?: (number | null)[], limitName?: string, name?: string, tip?: (i: number) => string, go?: (m: MonthBar, i: number) => string, on?: number, unit?: (v: number) => string } = {}) =>
  bars(ms.map((m, i) => ({ label: m.short, v: m.v, tip: m.label + '\n' + (o.tip ? o.tip(i) : say(m.v)), go: o.go ? o.go(m, i) : goMonth(m), on: i === (o.on ?? ms.length - 1) })), { label, limit: o.limit, limitName: o.limitName, name: o.name, unit: o.unit });
// On a page that lists the whole year, pressing one goes to that month in the list instead
export const inList = (ms: Span[]) => ({ go: (_: MonthBar, i: number) => 'day:' + ms[i].end });

/* ---------- Lines more than one page draws ---------- */
// Net worth, or what you own or owe on its own, at the end of each month of the time kept in Settings
type Worth = { date: string, assets: number, debts: number, net: number };
export function worthLine(id: string, pts: Worth[], of: (p: Worth) => number, name: string) {
  const t = todayIso();
  return pts.length > 1 ? line(id, pts.map(p => ({ label: p.date === t ? 'Now' : fmtD(p.date, nwMonths() > 14 ? { month: 'short', year: 'numeric' } : { month: 'short' }), v: of(p), tip: fmtDate(p.date) + '\n' + name + ' ' + money0(of(p)), go: 'month:' + p.date.slice(0, 4) + ':' + (+p.date.slice(5, 7) - 1) })), { label: name + ' over time' }) : '';
}
// The balance the forecast expects, day by day, with its lowest point marked
type Ahead = { series: { d: string, v: number }[], min: number, minDate: string };
export const balanceLine = (id: string, m: Ahead) => line(id, m.series.map(p => ({ label: fmtDay(p.d), v: p.v, tip: fmtDate(p.d) + '\nBalance ' + money0(p.v) })), { label: 'Projected balance', step: true, ahead: true, low: 'Lowest ' + money0(m.min) + ' · ' + fmtDay(m.minDate) });
