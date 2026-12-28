import { type ApiError, DATA, api, getAll } from '../core/api';
import { S, arr, cents, rowSum } from '../core/base';
import type { FFBudget, FFGroup, FFSplit, FFInsight, FFLink, FFLinkType, FFTotal, One } from '../core/firefly';
import { sumPrimary } from '../core/fx';
import { lists } from '../core/lists';
import { normGroup } from '../core/feed';
import { LS, addDays } from '../core/helpers';
import { type Move, type Row, asInsight, flowRows, movesIn, shared, willNeed } from './flows';

/* ================= Refunds =================
   A refund is an income transaction (deposit) tagged "Refund", into the account the purchase was paid from, with the
   purchase's category. When it's made from the purchase, it's also linked to it with Firefly's "Refund" link type.
   Firefly counts it as income and leaves budgets alone (only expenses have a budget), so Reports, Budgets and the
   overview take refunds off spending instead: by category and payee from the refund itself, by budget from the
   purchase it's linked to. When they can't be read, neither can what was spent: a figure without them would be too high. */
export const REFUND_TAG = 'Refund';
export const isRefundTag = (t: string) => t.trim().toLowerCase() === REFUND_TAG.toLowerCase();
export type Refund = { jid: string, date: string, amount: number, category: string, categoryId?: string, payee: string, payeeId?: string, tags?: string[], account?: string, budgetId: string, budget: string, known: boolean, lost?: boolean, big?: boolean, oneOff?: boolean, back?: boolean };      // lost: which budget it belongs to couldn't be read; back: for a one-off that is left out, so there is no spending for it to come off

// Firefly's "Refund" link type (it comes with Firefly; it can be renamed or deleted)
export async function refundLinkType(): Promise<FFLinkType | null> {
  const types = S.linkTypes || (S.linkTypes = await getAll('/link-types').catch(() => null));
  return (types || []).find(t => isRefundTag(String(t.attributes.name || ''))) || null;
}
// The purchase a refund is linked to: its budget, and whether one was found at all
// (kept until something is changed here, since links and budgets can change)
const ORIGINAL = new Map<string, Promise<{ budgetId: string, budget: string, known: boolean, lost?: boolean, big?: boolean }>>();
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
    return s && s.type === 'withdrawal' ? { budgetId: s.budget_id, budget: s.budget_name, known: true, big: s.tags.some(isOneOffTag) } : { budgetId: '', budget: '', known: false };
  })().catch(e => { ORIGINAL.delete(jid); return { budgetId: '', budget: '', known: false, lost: e.status !== 404 }; }));
  return ORIGINAL.get(jid)!;
}
// Big one-off purchases (a laptop, a flight) can be left out of Spent, the trends and the pace: tag them "One-off" and
// switch "Leave out one-offs" on in Settings. They come off spending the way refunds do, but never off income.
export const ONEOFF_TAG = 'One-off';
const isOneOffTag = (t: string) => t.trim().toLowerCase() === ONEOFF_TAG.toLowerCase();
export const skipOneOffs = () => !!LS.get('skipOneOffs', false);
// A tag that doesn't exist has nothing on it; any other failure is one
const noTag = (e: ApiError): FFGroup[] => { if (e.status === 404) return []; throw e; };
async function oneOffsIn(start: string, end: string): Promise<Refund[]> {
  const gs = await getAll<FFGroup>('/tags/' + encodeURIComponent(ONEOFF_TAG) + '/transactions', { start, end, type: 'withdrawal' }).catch(noTag);
  return gs.map(normGroup).flatMap(g => g.splits).filter(s => s.type === 'withdrawal' && s.tags.some(isOneOffTag))
    .map(s => ({ jid: s.jid, date: String(s.date).slice(0, 10), amount: Math.abs(s.amount), category: s.category, categoryId: s.category_id, payee: s.destination_name, payeeId: s.destination_id, tags: s.tags, account: s.source_id, budgetId: s.budget_id, budget: s.budget_name, known: true, oneOff: true }));
}
// The refunds dated start..end (and the one-offs, when they're left out). A page asks for its widest range first, and
// everything narrower is cut out of that (features/flows.ts), the payments themselves too.
const readRefunds = shared<Refund, Refund[]>(refundsFetch, () => skipOneOffs() ? 'o' : '-');
export function refundsIn(start: string, end: string) { willNeed(start, end); return readRefunds(start, end); }
async function refundsFetch(start: string, end: string): Promise<Refund[]> {
  await lists().catch(() => {});      // (the rates, before anything is converted)
  const [rs, one] = await Promise.all([refundsOnly(start, end), skipOneOffs() ? oneOffsIn(start, end) : []]);
  return skipOneOffs() ? [...rs.map(r => r.big ? { ...r, back: true } : r), ...one] : rs;
}
async function refundsOnly(start: string, end: string): Promise<Refund[]> {
  const gs = await getAll<FFGroup>('/tags/' + encodeURIComponent(REFUND_TAG) + '/transactions', { start, end, type: 'deposit' }).catch(noTag);
  const splits = gs.map(normGroup).flatMap(g => g.splits).filter(s => s.type === 'deposit' && s.tags.some(isRefundTag));
  return Promise.all(splits.map(async s => ({ jid: s.jid, date: String(s.date).slice(0, 10), amount: Math.abs(s.amount), category: s.category, categoryId: s.category_id, payee: s.source_name, payeeId: s.source_id, tags: s.tags.filter(t => !isRefundTag(t)), account: s.destination_id, ...await originalOf(s.jid) })));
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
// What a budget spent needs to know which one each refund belongs to
const placed = (rs: Refund[]) => { if (rs.some(r => r.lost)) throw new Error('Couldn’t load which budget a refund belongs to.'); return rs; };
// The rows each refund (or one-off) comes off, for the rows of an /insight/… path: [id, name]
const OFF: Record<string, (r: Refund) => [string, string][]> = {
  '/insight/expense/total': () => [['', '']], '/insight/income/total': () => [['', '']],
  '/insight/expense/category': r => r.category ? [[r.categoryId || '', r.category]] : [], '/insight/expense/no-category': r => r.category ? [] : [['', '']],
  '/insight/income/category': r => r.category ? [[r.categoryId || '', r.category]] : [], '/insight/income/no-category': r => r.category ? [] : [['', '']],
  // (a refund whose purchase isn't known is for no budget)
  '/insight/expense/budget': r => r.budgetId ? [[r.budgetId, r.budget]] : [], '/insight/expense/no-budget': r => r.budgetId ? [] : [['', '']],
  '/insight/expense/expense': r => [['', r.payee]], '/insight/income/revenue': r => [[r.payeeId || '', r.payee]],
  '/insight/expense/tag': r => (r.tags || []).map(t => ['', t]),
};
// Rows for start..end with the refunds in rs (which may cover a longer range) taken off spending, and off income too, since
// Firefly has them there. A refund with nothing spent under its name that month is a row below zero: money that came back,
// so the rows still add up to the total.
export function netted(path: string, range: { start: string, end: string }, rows: Row[], rs: Refund[]): Row[] {
  rs = rs.filter(r => r.date >= range.start && r.date <= range.end && !(path.startsWith('/insight/income/') ? r.oneOff : r.back));
  if (!rs.length || !OFF[path]) return rows;
  if (path.endsWith('budget')) placed(rs);
  const out = rows.map(x => ({ ...x })), one = /\/(total|no-\w+)$/.test(path);
  for (const r of rs) for (const [id, name] of OFF[path](r)) {
    let x = one ? out[0] : id && out.find(o => o.id === id) || out.find(o => o.name === name);
    if (!x) out.push(x = { id: one ? '' : id || (path === '/insight/expense/expense' ? S.lists?.expense.find(a => a.name === name)?.id || r.payeeId || '' : S.lists?.tags.find(t => t.name === name)?.id || ''), name: one ? S.currency : name, v: 0 });
    x.v -= r.amount;
  }
  return out.map(x => ({ ...x, v: cents(x.v) })).filter(x => one || x.v).sort((a, b) => b.v - a.v);
}
// Every budget with what was spent on it in a period, less refunds of its purchases
export async function budgetsIn(range: { start: string, end: string }, rs?: Promise<Refund[]>): Promise<FFBudget[]> {
  const [budgets, rows] = await Promise.all([getAll('/budgets'), insight('/insight/expense/budget', range, rs)]), by = new Map(rows.map(x => [String(x.id), rowSum(x)]));
  return budgets.map(b => ({ ...b, attributes: { ...b.attributes, spent: [{ sum: String(0 - (by.get(String(b.id)) || 0)), currency_code: S.currency }] } }));
}
/* ---------- Money that changed currency (only for a period too long to add up here) ----------
   For a payment made in one currency with the amount in another noted on it, some of Firefly's insight answers count both:
   the payment in its own currency and the other amount as if it were more money spent. The app's lists count the payment
   once, so the other amount is taken back out. Totals, budgets and income by category count it once already. */
export type Doubled = { date: string, type: string, amount: number, code: string, category: string, budgetId: string, payee: string, source: string, account: string };
const doubledIn = shared<Doubled, Doubled[]>(async (start: string, end: string): Promise<Doubled[]> => {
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
// What was spent or earned in a period, by the /insight/… path that names the rows, refunds netted as above: one row for each
// name, in the main currency, added up from the transactions. rs: the refunds, when the caller has them for a longer range.
// Only a period with more transactions than can be loaded is Firefly's own sum.
export async function insight(path: `/insight/${string}/total` | `/insight/${string}/no-${string}`, range: { start: string, end: string }, rs?: Promise<Refund[]>): Promise<FFTotal[]>;
export async function insight(path: string, range: { start: string, end: string }, rs?: Promise<Refund[]>): Promise<FFInsight[]>;
export async function insight(path: string, range: { start: string, end: string, 'accounts[]'?: string }, rs?: Promise<Refund[]>) {
  const only = range['accounts[]'];
  const [rows, r] = await Promise.all([flowRows(path, range).then(x => x || fireflyRows(path, range)), rs || refundsIn(range.start, range.end).then(x => only ? x.filter(f => f.account === only) : x)]);
  return netted(path, range, rows, r).map(asInsight);
}
// The part of the same rows dated after today, in a period under way (nothing for any other). A month that is still going is
// compared with the same days of another, and what is entered ahead of its day isn't part of those days yet.
export const laterIn = (path: string, x: { start: string, end: string }, today: string): Promise<FFInsight[]> =>
  x.start <= today && x.end > today ? insight(path, { start: addDays(today, 1), end: x.end }).catch(() => []) : Promise.resolve([]);
async function fireflyRows(path: string, range: { start: string, end: string }): Promise<Row[]> {
  const rows = perRow(await once(path, range, await api<FFInsight[]>(path, { params: range })));
  return rows.map(x => ({ id: String(x.id ?? ''), name: x.name || S.currency, v: Math.abs(rowSum(x)) }));
}

// Every purchase start..end with what came back as purchases below zero on the day it did, and without the one-offs that are
// left out: they add up to the same Spent as the totals, on any days. acct: only what one account paid. A period with more than
// can be loaded has its latest ones, as its list does.
export async function spentRows(start: string, end: string, acct = '', refunds?: Promise<Refund[]>): Promise<Move[]> {
  const rs = refunds || refundsIn(start, end);
  const [all, back] = await Promise.all([movesIn('withdrawal', start, end).then(async x => x || (await getAll('/transactions', { start, end, type: 'withdrawal' })).flatMap(g => normGroup(g).splits)), rs]);
  const gone = new Set(back.filter(r => r.oneOff).map(r => r.jid));
  return [...all.filter(s => !gone.has(s.jid) && (!acct || s.source_id === acct)),
    ...back.filter(r => !r.oneOff && !r.back && r.date >= start && r.date <= end && (!acct || r.account === acct)).map((r): Move => ({ ...BLANK, jid: r.jid, date: r.date, amount: -r.amount, native: -r.amount,
      category: r.category, category_id: r.categoryId, destination_id: r.payeeId || '', destination_name: r.payee, source_id: r.account || '', budget_id: r.budgetId, budget_name: r.budget, tags: r.tags || [] }))];
}
const BLANK = normGroup({ id: '', attributes: { transactions: [{ type: 'withdrawal', description: 'Refund' } as FFSplit] } }).splits[0];

// Withdrawals (raw /transactions groups) with the refunds in rs taken off, as one negative "withdrawal" per refund dated
// on its day, and without the one-offs, so the day-by-day views (heatmap, pace, activity) add up to the same Spent as the
// totals. null (Firefly not answering) stays null.
export const REFUND_ROW = 'refund-net';
export function lessRefundTx(tx: FFGroup[] | null, rs: Refund[]): FFGroup[] | null {
  if (!tx || !rs.length) return tx;
  const gone = new Set(rs.filter(r => r.oneOff).map(r => r.jid));
  const kept = !gone.size ? tx : tx.flatMap(g => {
    const all = g.attributes?.transactions || [], on = all.filter(t => !gone.has(String(t.transaction_journal_id)));
    return on.length === all.length ? [g] : on.length ? [{ ...g, attributes: { ...g.attributes, transactions: on } }] : [];
  });
  return [...kept, ...rs.filter(r => !r.oneOff && !r.back).map(r => ({ id: REFUND_ROW, attributes: { transactions: [{ transaction_journal_id: r.jid, type: 'withdrawal', date: r.date, amount: String(-r.amount), description: 'Refund', category_name: r.category, destination_name: r.payee }] } }))];
}
