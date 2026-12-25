import { absDiff, arr, S, sumDiff, todayIso } from '../core/base';
import { LS, addDays } from '../core/helpers';
import { insight } from './refunds';

/* ================= Category colours =================
   A category keeps one colour in every month and on every page (catColor in core/feed.ts). The colours go by a saved order
   (money.catOrder, the same on every device): the year's biggest categories come first and take the theme's own colours, and a
   category made later takes the place of one that is gone, or the end. Worked out once, from one request. */
const KEY = 'catOrder', NONE = 'Uncategorized';
export function orderCats(saved: string[], names: string[]): string[] {
  const next = [...saved], live = new Set(names);
  names.filter(n => !next.includes(n)).forEach(n => { const free = next.findIndex(x => !live.has(x)); if (free >= 0) next[free] = n; else next.push(n); });
  return next;
}
let asked: Promise<void> | null = null;
// Every page that draws categories waits for this before it does. It only takes time once
export function catColors(): Promise<void> {
  const saved = LS.get(KEY, null) as string[] | null;
  if (!saved) return asked ??= seed().catch(() => { /* no order yet: each has a steady colour from its name meanwhile */ }).finally(() => { asked = null; });
  fill(saved); return Promise.resolve();
}
async function seed() {
  const end = todayIso(), year = { start: addDays(end, -365), end };
  const [cats, none] = await Promise.all([insight('/insight/expense/category', year), insight('/insight/expense/no-category', year)]);
  const rows = [...arr(cats).map(x => ({ name: String(x.name), v: absDiff(x) })), { name: NONE, v: sumDiff(none) }];
  fill(rows.filter(r => r.v > 0).sort((a, b) => b.v - a.v).map(r => r.name), true);
}
// A category renamed here keeps its colour
export function renameCat(from: string, to: string) {
  const saved = LS.get(KEY, null) as string[] | null;
  if (saved && from !== to && saved.includes(from)) LS.set(KEY, saved.map(n => n === from ? to : n));
}
function fill(order: string[], fresh = false) {
  const next = S.lists ? orderCats(order, [...S.lists.categories.map(c => c.name), NONE]) : order;
  if (fresh || next.length !== order.length || next.some((n, i) => n !== order[i])) LS.set(KEY, next);
}
