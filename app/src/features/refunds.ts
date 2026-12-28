import { type ApiError, DATA, api, getAll, hideClosed } from '../core/api';
import { S, arr } from '../core/base';
import type { FFBudget, FFGroup, FFInsight, FFLink, FFLinkType, FFTotal, One } from '../core/firefly';
import { inPrimary, sumPrimary } from '../core/fx';
import { lists } from '../core/lists';
import { normGroup } from '../core/feed';
import { LS } from '../core/helpers';

/* ================= Refunds =================
   A refund is an income transaction (deposit) tagged "Refund", into the account the purchase was paid from, with the
   purchase's category. When it's made from the purchase, it's also linked to it with Firefly's "Refund" link type.
   Firefly counts it as income and leaves budgets alone (only expenses have a budget), so Reports, Budgets and the
   overview take refunds off spending instead: by category and payee from the refund itself, by budget from the
   purchase it's linked to. When they can't be read, neither can what was spent: a figure without them would be too high. */
export const REFUND_TAG = 'Refund';
export const isRefundTag = (t: string) => t.trim().toLowerCase() === REFUND_TAG.toLowerCase();
export type Refund = { jid: string, date: string, amount: number, category: string, payee: string, account?: string, budgetId: string, budget: string, known: boolean, lost?: boolean, oneOff?: boolean };      // lost: which budget it belongs to couldn't be read

// Firefly's "Refund" link type (it comes with Firefly; it can be renamed or deleted)
export async function refundLinkType(): Promise<FFLinkType | null> {
  const types = S.linkTypes || (S.linkTypes = await getAll('/link-types').catch(() => null));
  return (types || []).find(t => isRefundTag(String(t.attributes.name || ''))) || null;
}
// The purchase a refund is linked to: its budget, and whether one was found at all
// (kept until something is changed here, since links and budgets can change)
const ORIGINAL = new Map<string, Promise<{ budgetId: string, budget: string, known: boolean, lost?: boolean }>>();
let originalAt = 0, originalRev = 0;
function originalOf(jid: string) {
  if (originalAt < S.dirtyAt || originalRev !== DATA.rev) { ORIGINAL.clear(); originalAt = Date.now(); originalRev = DATA.rev; }
  if (!ORIGINAL.has(jid)) ORIGINAL.set(jid, (async () => {
    const type = await refundLinkType();
    if (!type) return { budgetId: '', budget: '', known: false };
    const links = await getAll<FFLink>('/transaction-journals/' + jid + '/links');
    const l = links.find(x => String(x.attributes.link_type_id) === String(type.id));
    if (!l) return { budgetId: '', budget: '', known: false };
    const other = String(String(l.attributes.outward_id) === jid ? l.attributes.inward_id : l.attributes.outward_id);
    const g = normGroup((await api<One<FFGroup>>('/transaction-journals/' + other)).data), s = g.splits.find(x => x.jid === other) || g.splits[0];
    return s && s.type === 'withdrawal' ? { budgetId: s.budget_id, budget: s.budget_name, known: true } : { budgetId: '', budget: '', known: false };
  })().catch(e => { ORIGINAL.delete(jid); return { budgetId: '', budget: '', known: false, lost: e.status !== 404 }; }));
  return ORIGINAL.get(jid)!;
}
// Big one-off purchases (a laptop, a flight) can be left out of Spent, the trends and the pace: tag them "One-off" and
// switch "Leave out one-offs" on in Settings. They come off spending the way refunds do, but never off income.
export const ONEOFF_TAG = 'One-off';
export const skipOneOffs = () => !!LS.get('skipOneOffs', false);
// A tag that doesn't exist has nothing on it; any other failure is one
const noTag = (e: ApiError): FFGroup[] => { if (e.status === 404) return []; throw e; };
async function oneOffsIn(start: string, end: string): Promise<Refund[]> {
  const gs = await getAll<FFGroup>('/tags/' + encodeURIComponent(ONEOFF_TAG) + '/transactions', { start, end, type: 'withdrawal' }).catch(noTag);
  return gs.map(normGroup).flatMap(g => g.splits).filter(s => s.type === 'withdrawal' && s.tags.some(t => t.trim().toLowerCase() === ONEOFF_TAG.toLowerCase()))
    .map(s => ({ jid: s.jid, date: String(s.date).slice(0, 10), amount: Math.abs(s.amount), category: s.category, payee: s.destination_name, account: s.source_id, budgetId: s.budget_id, budget: s.budget_name, known: true, oneOff: true }));
}
// The refunds dated start..end (and the one-offs, when they're left out)
// A range asked for while an earlier, wider ask for the same thing is still current is cut out of that one (a page asks
// for the chart's months, then this month, then the last three, and so on: one set of tag requests instead of six).
// Used only while nothing has changed: a write (S.dirtyAt), a refresh or return to the app (S.freshAfter), a change of
// the settings that alter the answer, or REFUND_TTL passing sends the next ask to Firefly.
type Ask<T> = { start: string, end: string, at: number, key: string, p: Promise<T[]> };
export const REFUND_TTL = 30000;
const askKey = () => (skipOneOffs() ? 'o' : '-') + (hideClosed() ? 'h' : '-');
function shared<T extends { date: string }>(fetch: (start: string, end: string) => Promise<T[]>) {
  let asks: Ask<T>[] = [];
  return (start: string, end: string): Promise<T[]> => {
    const key = askKey();
    asks = asks.filter(a => a.at >= S.freshAfter && a.at > S.dirtyAt && Date.now() - a.at < REFUND_TTL);
    const hit = asks.find(a => a.key === key && a.start <= start && a.end >= end);
    if (hit) {
      const p = hit.p.then(xs => hit.start === start && hit.end === end ? xs : xs.filter(x => x.date >= start && x.date <= end));
      p.catch(() => {});      // (whoever waits for it hears of a failure; a page that no longer needs it isn't a problem to report)
      return p;
    }
    const ask: Ask<T> = { start, end, key, at: Date.now(), p: fetch(start, end) };
    ask.p.catch(() => { asks = asks.filter(a => a !== ask); });
    asks.push(ask);
    return ask.p;
  };
}
export const refundsIn = shared(refundsFetch);
async function refundsFetch(start: string, end: string): Promise<Refund[]> {
  const [rs, one] = await Promise.all([refundsOnly(start, end), skipOneOffs() ? oneOffsIn(start, end) : []]);
  return [...rs, ...one];
}
async function refundsOnly(start: string, end: string): Promise<Refund[]> {
  const gs = await getAll<FFGroup>('/tags/' + encodeURIComponent(REFUND_TAG) + '/transactions', { start, end, type: 'deposit' }).catch(noTag);
  const splits = gs.map(normGroup).flatMap(g => g.splits).filter(s => s.type === 'deposit' && s.tags.some(isRefundTag));
  return Promise.all(splits.map(async s => ({ jid: s.jid, date: String(s.date).slice(0, 10), amount: Math.abs(s.amount), category: s.category, payee: s.source_name, account: s.destination_id, ...await originalOf(s.jid) })));
}
export const refundTotal = (rs: Refund[], start = '', end = '9999') => rs.filter(r => r.date >= start && r.date <= end).reduce((s, r) => s + r.amount, 0);
// Refund amounts added up by name (category, payee or budget)
export function refundsBy(rs: Refund[], key: (r: Refund) => string) {
  const m = new Map<string, number>();
  rs.forEach(r => { const k = key(r); if (k) m.set(k, (m.get(k) || 0) + r.amount); });
  return m;
}
// Firefly answers with a row for each currency, so money spent in two shows one category (payee, tag…) twice. This makes
// them one row, in the main currency. A total's rows have no id, and become one too.
export function perRow<T extends FFTotal & { id?: unknown }>(res: T[]): T[] {
  const by = new Map<string, T[]>();
  arr(res).forEach(x => { const k = String(x.id ?? ''), xs = by.get(k); if (xs) xs.push(x); else by.set(k, [x]); });
  return [...by.values()].map(xs => {
    if (xs.length < 2) return xs[0];
    const { total } = sumPrimary(xs.map(x => ({ amount: x.difference ?? x.difference_float, code: x.currency_code })));
    return { ...xs[0], difference: String(total), difference_float: total, currency_code: S.currency };
  });
}
// An /insight/… answer with refunds taken off its entries, matched by name; never below zero
export function lessRefunds<T extends FFTotal & { name?: string }>(res: T[], by: Map<string, number>): T[] {
  return arr(res).map(x => {
    const r = by.get(x.name!); if (!r) return x;
    const v = inPrimary(x.difference ?? x.difference_float, x.currency_code), left = Math.sign(v) * Math.max(0, Math.abs(v) - r);
    return { ...x, difference: left.toFixed(2), difference_float: left, currency_code: S.currency };      // refunds are in the main currency, so the row is too
  });
}
// A one-entry /insight/… total (or no-category, no-budget) less an amount
export function lessTotal<T extends FFTotal>(res: T[], amount: number): T[] {
  const xs = arr(res); if (!amount || !xs.length) return xs;
  const v = inPrimary(xs[0].difference ?? xs[0].difference_float, xs[0].currency_code), left = Math.sign(v) * Math.max(0, Math.abs(v) - amount);
  return [{ ...xs[0], difference: left.toFixed(2), difference_float: left, currency_code: S.currency }, ...xs.slice(1)];
}
// What a budget spent needs to know which one each refund belongs to
const placed = (rs: Refund[]) => { if (rs.some(r => r.lost)) throw new Error('Couldn’t load which budget a refund belongs to.'); return rs; };
// Budgets (from /budgets for these dates) with refunds of their purchases taken off what they spent. rs may cover a longer range.
export function budgetsLessRefunds(budgets: FFBudget[], rs: Refund[], range: { start: string, end: string }): FFBudget[] {
  const by = refundsBy(placed(rs.filter(r => r.date >= range.start && r.date <= range.end)), r => r.budgetId);
  if (!by.size) return budgets;
  return budgets.map(b => {
    const r = by.get(String(b.id)); if (!r) return b;
    const spent = b.attributes.spent || [], sum = spent.reduce((s, x) => s + inPrimary(x.sum, x.currency_code), 0);
    const back = Math.min(r, Math.max(0, -sum));
    return { ...b, attributes: { ...b.attributes, spent: [...spent, { sum: back.toFixed(2), currency_code: S.currency }] } };
  });
}
// An /insight/… answer for start..end with the refunds in rs (which may cover a longer range) taken off spending, and off
// income too, since Firefly counted them there. Answers this doesn't know are returned as they are.
export function netted<T extends FFTotal & { name?: string }>(path: string, range: { start: string, end: string }, res: T[], rs: Refund[]): T[] {
  rs = rs.filter(r => r.date >= range.start && r.date <= range.end);
  if (!rs.length) return res;
  switch (path) {
    case '/insight/expense/total': return lessTotal(res, refundTotal(rs));
    case '/insight/income/total': return lessTotal(res, refundTotal(rs.filter(r => !r.oneOff)));
    case '/insight/expense/category': return lessRefunds(res, refundsBy(rs, r => r.category));
    case '/insight/income/category': return lessRefunds(res, refundsBy(rs.filter(r => !r.oneOff), r => r.category));
    case '/insight/expense/no-category': return lessTotal(res, refundTotal(rs.filter(r => !r.category)));
    case '/insight/expense/budget': return lessRefunds(res, refundsBy(placed(rs), r => r.budget));
    case '/insight/expense/no-budget': return lessTotal(res, refundTotal(placed(rs).filter(r => r.known && !r.budgetId)));
    case '/insight/expense/expense': return lessRefunds(res, refundsBy(rs, r => r.payee));
    case '/insight/income/revenue': return lessRefunds(res, refundsBy(rs.filter(r => !r.oneOff), r => r.payee));
    default: return res;
  }
}
/* ---------- Money that changed currency ----------
   For a payment made in one currency with the amount in another noted on it, some of Firefly's insight answers count both:
   the payment in its own currency and the other amount as if it were more money spent. The app's lists count the payment
   once, so the other amount is taken back out. Totals, budgets and income by category count it once already. */
export type Doubled = { date: string, type: string, amount: number, code: string, category: string, budgetId: string, payee: string, source: string, account: string };
const doubledIn = shared(async (start: string, end: string): Promise<Doubled[]> => {
  const query = `foreign_amount_more:0 date_after:${start} date_before:${end}`;
  const gs = await getAll<FFGroup>('/search/transactions', { query, search: query });
  return gs.map(normGroup).flatMap(g => g.splits).filter(x => Number(x.fa) && x.fc)
    .map(x => ({ date: String(x.date).slice(0, 10), type: x.type, amount: Math.abs(Number(x.fa)), code: x.fc.toUpperCase(), category: x.category, budgetId: x.budget_id, payee: x.destination_id, source: x.source_id, account: x.type === 'deposit' ? x.destination_id : x.source_id }));
});
// Which rows of each answer hold that second amount: the kind of transaction, and what a row is matched on
const DOUBLES: Record<string, [string, ((d: Doubled) => string | null), ((x: FFInsight) => string)?]> = {
  '/insight/expense/category': ['withdrawal', d => d.category || null, x => x.name!],
  '/insight/expense/no-category': ['withdrawal', d => d.category ? null : ''],
  '/insight/expense/no-budget': ['withdrawal', d => d.budgetId && d.budgetId !== '0' ? null : ''],
  '/insight/expense/expense': ['withdrawal', d => d.payee, x => String(x.id)],
  '/insight/income/revenue': ['deposit', d => d.source, x => String(x.id)],
};
export async function once<T extends FFInsight>(path: string, range: { start: string, end: string, 'accounts[]'?: string }, res: T[]): Promise<T[]> {
  // Firefly's tag answer lists the second amount as rows of its own, with no tag named
  if (path === '/insight/expense/tag') return arr(res).filter(x => x.id);
  // A second amount only shows as a second currency in the answer
  if (!DOUBLES[path] || new Set(arr(res).map(x => x.currency_code)).size < 2) return res;
  const [type, of, rowKey] = DOUBLES[path], by = new Map<string, number>();
  (await doubledIn(range.start, range.end)).forEach(d => {
    // (an answer asked for one account only holds that account's payments)
    const only = range['accounts[]'], k = d.type === type && (!only || d.account === only) ? of(d) : null;
    if (k !== null) by.set(k + '|' + d.code, (by.get(k + '|' + d.code) || 0) + d.amount);
  });
  return arr(res).flatMap(x => {
    const extra = by.get((rowKey ? rowKey(x) : '') + '|' + x.currency_code);
    if (!extra) return [x];
    const v = Number(x.difference ?? x.difference_float), left = Math.round((Math.abs(v) - extra) * 1e6) / 1e6;
    return left > 0 ? [{ ...x, difference: String(Math.sign(v) * left), difference_float: Math.sign(v) * left }] : [];
  });
}
// api() for an /insight/… answer, with one row for each name and refunds netted as above. rs: the refunds, when the caller has them for a longer range.
export async function insight(path: `/insight/${string}/total` | `/insight/${string}/no-${string}`, range: { start: string, end: string }, rs?: Promise<Refund[]>): Promise<FFTotal[]>;
export async function insight(path: string, range: { start: string, end: string }, rs?: Promise<Refund[]>): Promise<FFInsight[]>;
export async function insight(path: string, range: { start: string, end: string }, rs?: Promise<Refund[]>) {
  const [res, r] = await Promise.all([api<FFInsight[]>(path, { params: range }), rs || refundsIn(range.start, range.end)]);
  const rows = await once(path, range, res);
  if (perRow(rows).length < arr(rows).length) await lists().catch(() => {});      // the rates, before adding currencies up
  return netted(path, range, perRow(rows), r);
}

// Withdrawals (raw /transactions groups) with the refunds in rs taken off, as one negative "withdrawal" per refund dated
// on its day, so the day-by-day views (heatmap, pace, activity) add up to the same Spent as the insight totals.
// null (Firefly not answering) stays null.
export const REFUND_ROW = 'refund-net';
export function lessRefundTx(tx: FFGroup[] | null, rs: Refund[]): FFGroup[] | null {
  if (!tx || !rs.length) return tx;
  return [...tx, ...rs.map(r => ({ id: REFUND_ROW, attributes: { transactions: [{ transaction_journal_id: r.jid, type: 'withdrawal', date: r.date, amount: String(-r.amount), description: r.oneOff ? 'One-off' : 'Refund', category_name: r.category }] } }))];
}
