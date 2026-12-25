import { type Filed, HISTORY_DAYS, Past, type RawGroup, type RawPart, askKey, isMoney, other } from '../core/filing';

/* ================= What there is to do =================
   Turns the past year's transactions into the To do page (pages/review.ts): one question per payee instead of one per
   transaction. No DOM and no requests, so it is tested on its own (test/todo.test.ts). */
export type Item = { g: RawGroup, t: RawPart & { amount?: string }, j: string, bud: string };      // bud: the budget that goes with its habit
// One payee's transactions that get the same answer. cat: where they go by habit, '' for a question. split: a shop you have split before
export type Bunch = { key: string, name: string, type: string, cat: string, items: Item[], names: number, split: boolean };
export type Answer = { cat: string, bud: string };

const parts = (g: RawGroup) => g.attributes?.transactions || [];
const jid = (t: RawPart) => String(t.transaction_journal_id);
const dayOf = (i: Item) => String(i.t.date || '').slice(0, 10), size = (b: Bunch) => b.items.reduce((s, i) => s + Math.abs(+(i.t.amount || 0)), 0);
const newest = (a: Item, b: Item) => String(b.t.date || '').localeCompare(String(a.t.date || '')) || +b.g.id - +a.g.id;

// What to call it: the shop, or what it was for when the other side is no one in particular ("Cash", "Venmo")
export const label = (t: RawPart) => { const o = other(t); return String((o.anyone && t.description) || o.name || t.description || '').trim(); };
// "WAL-MART #2460" and "WAL-MART #1021" are asked about together, as WAL-MART; names with nothing in common go by the latest
export function bunchName(names: string[]): string {
  let same = names[0] || '';
  for (const n of names) while (same && !n.toLowerCase().startsWith(same.toLowerCase())) same = same.slice(0, -1);
  if (same.length === (names[0] || '').length && names.every(n => n.length === same.length)) return same;
  same = same.replace(/[^\p{L}\p{M})]+$/u, '');
  return same.length > 2 ? same : names[0] || '';
}
function bunches(into: Map<string, Bunch>, split: (t: RawPart) => boolean): Bunch[] {
  return [...into.values()].map(b => {
    b.items.sort(newest);
    const names = [...new Set(b.items.map(i => label(i.t)))];
    return { ...b, name: bunchName(names), names: names.length, split: b.items.some(i => split(i.t)) };
  }).sort((a, b) => b.items.length - a.items.length || size(b) - size(a) || newest(a.items[0], b.items[0]));      // the ones that settle the most first
}
const put = (into: Map<string, Bunch>, key: string, cat: string, i: Item) => {
  const b = into.get(key);
  if (b) b.items.push(i); else into.set(key, { key, name: '', type: i.t.type, cat, items: [i], names: 1, split: false });
};

// part: found by a search, which leaves out a split's other parts, so there may be more to it than shows here
export type Found = RawGroup & { part?: boolean };
/* Everything without a category: where the habit is clear (ready), or as a question. skip: transactions that are half of a
   transfer. no: parts whose filing you undid, which are asked about instead (null: ask about everything). */
export function todoOf(groups: Found[], past: Past, skip: Set<string> = new Set(), no: Set<string> | null = new Set()): { ready: Bunch[], asks: Bunch[] } {
  const ready = new Map<string, Bunch>(), asks = new Map<string, Bunch>();
  for (const g of groups) {
    if (skip.has(String(g.id))) continue;
    for (const t of parts(g)) {
      if (!isMoney(t) || t.category_name) continue;
      const h = g.part || !no || no.has(jid(t)) ? null : past.habit(g), k = askKey(t), i: Item = { g, t, j: jid(t), bud: h?.bud || '' };
      if (h) put(ready, k + ' > ' + h.cat, h.cat, i); else put(asks, k, '', i);
    }
  }
  return { ready: bunches(ready, () => false), asks: bunches(asks, t => past.splits(t)) };
}
// What was filed for you and still stands: not changed or deleted since, nor longer ago than `from` (seconds)
export function filedOf(groups: RawGroup[], log: Filed[], from = 0): Bunch[] {
  const by = new Map(log.filter(e => e.t >= from).map(e => [e.j, e])), out = new Map<string, Bunch>();
  if (by.size) for (const g of groups) for (const t of parts(g)) { const e = by.get(jid(t)); if (e && t.category_name === e.c) put(out, askKey(t) + ' > ' + e.c, e.c, { g, t, j: e.j, bud: e.b }); }
  return bunches(out, () => false);
}
// Filed according to the list, but without a category here: these transactions were loaded before that
export const outdated = (groups: RawGroup[], log: Filed[]) => { const js = new Set(log.map(e => e.j)); return js.size > 0 && groups.some(g => parts(g).some(t => !t.category_name && js.has(jid(t)))); };

// The same transactions with these answers filled in (or taken out again: cat ''). Loaded ones are shared, so nothing is changed in place
export function answered<G extends RawGroup>(groups: G[], by: Map<string, Answer>): G[] {
  if (!by.size) return groups;
  return groups.map(g => parts(g).some(t => by.has(jid(t))) ? { ...g, attributes: { ...g.attributes, transactions: parts(g).map(t => {
    const a = by.get(jid(t)); return a ? { ...t, category_name: a.cat || null, budget_id: a.bud || null } : t; }) } } : g);
}
// The part of the history the habit looks at, the same stretch the server looks at
export const pastOf = (groups: RawGroup[], today: string) => {
  const from = new Date(Date.parse(today) - HISTORY_DAYS * 864e5).toISOString().slice(0, 10);
  return new Past(groups.filter(g => String(parts(g)[0]?.date || '') >= from));
};

/* New ones that already have a category, for a quick look: not the ones asked about above, filed for you, or that the
   Apple Pay shortcut filled in like last time (unless it wasn't sure of the amount). Those to check come first. */
type New = RawPart & { tags?: string[] | null };
const tagged = (g: RawGroup, tag: string) => parts(g).some((t: New) => (t.tags || []).some(x => String(x).toLowerCase() === tag));
export const toCheck = (g: RawGroup) => tagged(g, 'check amount');
export function newOnes<G extends RawGroup>(queue: G[], log: Filed[]): G[] {
  const filed = new Set(log.map(e => e.g));
  const out = queue.filter(g => toCheck(g) || !(filed.has(String(g.id)) || tagged(g, 'apple pay') || parts(g).some(t => isMoney(t) && !t.category_name)));
  return [...out.filter(toCheck), ...out.filter(g => !toCheck(g))];
}
// The first and the last day of them
export const span = (b: Bunch): [string, string] => [dayOf(b.items[b.items.length - 1]), dayOf(b.items[0])];
