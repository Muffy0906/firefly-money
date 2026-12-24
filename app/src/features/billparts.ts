import type { ApiData } from '../core/base';

/* A repayment split into parts is several Firefly bills (Firefly has no bill grouping, and a bill's group is already the loan/subscription
   type). The parts are linked by name: the same base name plus a part marker, "School Fees (part 1/2)", "School Fees part 2", "School Fees #2",
   "School Fees (2 of 2)". Two or more active bills with the same base name and currency are one split bill; a lone "(part 1)" stays a plain bill. */
const MARK = /^(.*?)[\s–—-]*[([]?\s*(?:(?:part|pt\.?|#)\s*(\d+)(?:\s*(?:\/|of)\s*(\d+))?|(\d+)\s*(?:\/|of)\s*(\d+))\s*[)\]]?\s*$/i;
export function billPart(name: string): { base: string, n: number, of: number } | null {
  const m = MARK.exec(String(name).trim());
  if (!m || !m[1].trim()) return null;
  return { base: m[1].trim(), n: +(m[2] || m[4]), of: +(m[3] || m[5] || 0) };
}
export type BillItem = { key: string, name: string, parts: ApiData[] };
/* Bills in list order, with the parts of a split bill gathered into one item (placed where its first part was). A single bill is an item of one part. */
export function groupBills(bills: ApiData[]): BillItem[] {
  const keyOf = (b: ApiData) => { const p = billPart(b.attributes.name); return p ? p.base.toLowerCase() + '|' + String(b.attributes.currency_code || '') : ''; };
  const count: Record<string, number> = {};
  bills.forEach(b => { const k = keyOf(b); if (k) count[k] = (count[k] || 0) + 1; });
  const out: BillItem[] = [], at: Record<string, BillItem> = {};
  bills.forEach(b => {
    const k = keyOf(b);
    if (!k || count[k] < 2) { out.push({ key: String(b.id), name: b.attributes.name, parts: [b] }); return; }
    if (!at[k]) { at[k] = { key: 'p-' + k.replace(/[^a-z0-9]+/g, '-'), name: billPart(b.attributes.name)!.base, parts: [] }; out.push(at[k]); }
    at[k].parts.push(b);
  });
  out.forEach(i => i.parts.sort((a, b) => (billPart(a.attributes.name)?.n || 0) - (billPart(b.attributes.name)?.n || 0)));
  return out;
}

/* Loan instalments as parts: one bill per month still to come, "Car loan (4 of 12)", and the monthly bill that paid the earlier ones kept as
   "Car loan: past payments". Which instalment a month is follows from the parts' own dates, so neither has to say it. */
const month = (day: unknown) => +String(day).slice(0, 4) * 12 + +String(day).slice(5, 7) - 1;
/* The month of a monthly bill's due date inside a period (a month can start on any day, so the period's first month may be too early) */
const dueMonth = (at: ApiData, period: { start: string }) => month(period.start) + (+String(at.date).slice(8, 10) < +period.start.slice(8, 10) ? 1 : 0);
/* The name to show for a past-payments bill in a period, "Car loan (3 of 12)". Its own name when the parts don't settle the number. */
export function billName(at: ApiData, bills: ApiData[], period: { start: string }): string {
  const m = /^(.*?):\s*past payments$/i.exec(String(at.name).trim());
  if (!m || at.repeat_freq !== 'monthly' || at.skip) return at.name;
  const parts = bills.map(b => ({ p: billPart(b.attributes.name), a: b.attributes }))
    .filter(x => x.p && x.p.of && x.p.base.toLowerCase() === m[1].toLowerCase() && x.a.currency_code === at.currency_code);
  if (!parts.length || new Set(parts.map(x => month(x.a.date) - x.p!.n + ' ' + x.p!.of)).size > 1) return at.name;      // not one a month
  const first = parts.reduce((a, b) => (b.p!.n < a.p!.n ? b : a));
  const n = first.p!.n - (month(first.a.date) - dueMonth(at, period));
  return n >= 1 && n < first.p!.n ? m[1] + ' (' + n + ' of ' + first.p!.of + ')' : at.name;
}
/* A split bill's name for a period in which exactly one of its numbered parts falls due: "Car loan (4 of 12)" */
export function splitName(item: BillItem, period: { start: string }): string {
  const here = item.parts.filter(b => month(b.attributes.date) === dueMonth(b.attributes, period)), p = here.length === 1 ? billPart(here[0].attributes.name) : null;
  return p && p.of ? item.name + ' (' + p.n + ' of ' + p.of + ')' : item.name;
}
