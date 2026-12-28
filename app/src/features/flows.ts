import { DATA, getWhole, hideClosed } from '../core/api';
import { S, cents } from '../core/base';
import type { FFGroup, FFInsight } from '../core/firefly';
import { FX, fxOn } from '../core/fx';
import { type Split, normGroup } from '../core/feed';
import { lists } from '../core/lists';

/* ================= What was spent, earned and moved =================
   Every total in the app is added up here from the transactions themselves, the same ones the lists show, so a figure is
   always what its transactions come to. Firefly's own totals (/insight/…) are not used for it: they count a payment noted
   in two currencies twice, convert at Firefly's own rates, and round differently. They only step in for a period with
   more transactions than can be loaded (features/refunds.ts insight()). */
export type Kind = 'withdrawal' | 'deposit' | 'transfer';
export type Span = { start: string, end: string };

// What was asked for a while ago is still good while nothing has changed: a write (DATA.rev, S.dirtyAt), a refresh or
// return to the app (S.freshAfter), a change of the settings or rates that alter the answer, or REFUND_TTL passing sends
// the next ask to Firefly.
export const REFUND_TTL = 30000;
type Ask<R> = Span & { at: number, key: string, rev: number, tok: number, sure: boolean, none?: boolean, p: Promise<R> };
const settings = () => [hideClosed(), fxOn(), S.currency, ...Object.entries(FX.rates).map(([c, r]) => c + r.r)].join();
/* A range asked for while an earlier, wider ask for the same thing is still current is cut out of that one (a page asks
   for the chart's months, then this month, then the last three, and so on: one set of requests instead of six). */
export function shared<T extends { date: string }, R extends T[] | null>(fetch: (start: string, end: string) => Promise<R>, more: () => string = () => '') {
  let asks: Ask<R>[] = [];
  const get = (start: string, end: string): Promise<R> => {
    const key = settings() + more(), sure = !S.swr || !!S.swrOff;      // sure: not an answer that may be out of date, shown until the page updates
    asks = asks.filter(a => a.at >= S.freshAfter && a.at > S.dirtyAt && a.rev === DATA.rev && Date.now() - a.at < REFUND_TTL);
    const hit = asks.find(a => a.key === key && a.start <= start && a.end >= end && (a.sure || !S.swrOff && a.tok === S.tok) && (!a.none || a.start === start && a.end === end));
    if (hit) {
      if (hit.start === start && hit.end === end) return hit.p;
      const p = hit.p.then(xs => xs ? xs.filter(x => x.date >= start && x.date <= end) as R : get(start, end));
      p.catch(() => {});      // (whoever waits for it hears of a failure; a page that no longer needs it isn't a problem to report)
      return p;
    }
    const ask: Ask<R> = { start, end, key, sure, rev: DATA.rev, tok: S.tok, at: Date.now(), p: fetch(start, end) };
    ask.p.then(xs => { if (!xs) ask.none = true; }, () => { asks = asks.filter(a => a !== ask); });
    asks.unshift(ask);
    return ask.p;
  };
  return get;
}

// Every part of a transaction of a kind dated start..end, its amount in the main currency. null: more than can be loaded.
export type Move = Split & { date: string };
const read = (kind: Kind) => shared<Move, Move[] | null>(async (start, end) => {
  await lists().catch(() => {});      // (the rates, before anything is converted)
  const gs = await getWhole<FFGroup>('/transactions', { start, end, type: kind });
  return gs && gs.flatMap(g => normGroup(g).splits).filter(s => s.type === kind).map(s => ({ ...s, amount: Math.abs(s.amount), date: String(s.date).slice(0, 10) })).filter(s => s.date >= start && s.date <= end);
});
const READ = { withdrawal: read('withdrawal'), deposit: read('deposit'), transfer: read('transfer') };
// The widest range the page has said it will need (features/refunds.ts refundsIn): a month asked for on its own is read with it
let widest: (Span & { at: number })[] = [];
export function willNeed(start: string, end: string) {
  widest = widest.filter(w => Date.now() - w.at < REFUND_TTL && !(w.start >= start && w.end <= end)); widest.push({ start, end, at: Date.now() });
}
export async function movesIn(kind: Kind, start: string, end: string): Promise<Move[] | null> {
  const w = widest.find(x => x.start <= start && x.end >= end && Date.now() - x.at < REFUND_TTL);
  if (w) {
    const all = await READ[kind](w.start, w.end).catch(() => null);      // (what is asked for here may be readable when the wider range isn't)
    if (all) return READ[kind](start, end);
  }
  return READ[kind](start, end);
}

export type Row = { id: string, name: string, v: number };
type Of = [Kind, (s: Move) => [string, string][]];
const whole = (): [string, string][] => [['', S.currency]], none = (x?: string) => !x || x === '0';
// What each /insight/… path adds up, and by which rows: [id, name]
const BY: Record<string, Of> = {
  '/insight/expense/total': ['withdrawal', whole], '/insight/income/total': ['deposit', whole], '/insight/transfer/total': ['transfer', whole],
  '/insight/expense/category': ['withdrawal', s => s.category ? [[s.category_id || '', s.category]] : []], '/insight/expense/no-category': ['withdrawal', s => s.category ? [] : whole()],
  '/insight/income/category': ['deposit', s => s.category ? [[s.category_id || '', s.category]] : []], '/insight/income/no-category': ['deposit', s => s.category ? [] : whole()],
  '/insight/expense/budget': ['withdrawal', s => none(s.budget_id) ? [] : [[s.budget_id, s.budget_name]]], '/insight/expense/no-budget': ['withdrawal', s => none(s.budget_id) ? whole() : []],
  '/insight/expense/expense': ['withdrawal', s => [[s.destination_id, s.destination_name]]], '/insight/income/revenue': ['deposit', s => [[s.source_id, s.source_name]]],
  '/insight/expense/tag': ['withdrawal', s => [...new Set(s.tags)].map(t => [S.lists?.tags.find(x => x.name === t)?.id || '', t])],
};
// The rows of an /insight/… path from the transactions, biggest first. null: more than can be loaded, or a path this doesn't know.
export async function flowRows(path: string, range: Span & { 'accounts[]'?: string }): Promise<Row[] | null> {
  if (!BY[path]) return null;
  const [kind, of] = BY[path], all = await movesIn(kind, range.start, range.end), only = range['accounts[]'], rows = new Map<string, Row>();
  if (!all) return null;
  for (const s of all) {
    if (only && !(s.source_id === only && kind !== 'deposit' || s.destination_id === only && kind !== 'withdrawal')) continue;
    if (s.unconv) FX.missing.add(s.cur);
    for (const [id, name] of of(s)) { const k = id || name, r = rows.get(k); if (r) r.v += s.amount; else rows.set(k, { id, name, v: s.amount }); }
  }
  return [...rows.values()].map(r => ({ ...r, v: cents(r.v) })).sort((a, b) => b.v - a.v);
}
export const asInsight = (r: Row): FFInsight => ({ id: r.id, name: r.name, difference: r.v.toFixed(2), difference_float: r.v, currency_code: S.currency });
