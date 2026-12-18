/* Shared base windows (next branch). Pure and DOM-free so it is unit-testable.
   Reads of money moving (/transactions and a tag's transactions) come in many windows that all sit inside the last
   13 months to the end of this month. baseCover() says which one standard window to load for a read, and cut that
   window's rows down to the days asked for. Freshness is not decided here: the standard window is an ordinary api()
   read, so a write, pull-to-refresh, return-to-app and the cache's age rules apply to it exactly as to any other. */
type Params = Record<string, string | number | boolean | null | undefined>;
type Row = { attributes?: { transactions?: { date?: string }[] } };
export type Cover = { params: Params, slice: (rows: any[]) => any[] };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const MIN_WIDEN_DAYS = 28;      // a shorter window is only widened when the standard window is already loaded (or loading)
const iso = (d: Date) => d.toISOString().slice(0, 10);
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;
let tooBig = 0, tooBigDay = '';
// The standard window was longer than we load (more than MAX_ROWS rows): stop widening today, so no one pays twice.
export function baseTooBig() { tooBig++; tooBigDay = iso(new Date()); }
export function resetBase() { tooBig = 0; tooBigDay = ''; }

/* The standard window: the 1st of the month 13 months back, to the last day of this month. */
export function baseWindow(now = new Date()): { start: string, end: string } {
  const y = now.getFullYear(), m = now.getMonth();
  const f = (d: Date) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  return { start: f(new Date(y, m - 13 + 1 - 1, 1)), end: f(new Date(y, m + 1, 0)) };
}
// Only plain window reads qualify: /transactions or /tags/<x>/transactions, with a type and a start and end, nothing else.
const PATH = /^\/(transactions|tags\/[^/]+\/transactions)$/, TYPES = ['withdrawal', 'deposit'];
export function baseCover(path: string, params: Params, cached: (p: Params) => boolean = () => false, now = new Date()): Cover | null {
  if (!PATH.test(path) || tooBigDay === iso(now) && tooBig) return null;
  const { start, end, type, ...rest } = params as { start?: string, end?: string, type?: string };
  if (Object.keys(rest).some(k => rest[k as keyof typeof rest] !== undefined && rest[k as keyof typeof rest] !== null && rest[k as keyof typeof rest] !== '')) return null;
  if (!type || !start || !end || !ISO.test(start) || !ISO.test(end) || end < start) return null;
  const base = baseWindow(now);
  if (start < base.start || end > base.end) return null;
  const bp: Params = { type, start: base.start, end: base.end };
  if (!TYPES.includes(type) && !cached(bp)) return null;      // 'all' and transfers are used rarely: reuse the standard window only if it's there
  if (days(start, end) < MIN_WIDEN_DAYS && !cached(bp)) return null;
  const inWin = (r: Row) => (r.attributes?.transactions || []).some(t => { const d = String(t.date || '').slice(0, 10); return d >= start && d <= end; });
  return { params: bp, slice: rows => start === base.start && end === base.end ? rows : rows.filter(inWin) };
}
