/* The sums behind splitting a receipt (txform.ts). Everything is whole cents (or the currency's own smallest unit), so the
   parts always add up to the charge exactly. */
export const toUnits = (v: string | number | undefined, dec: number) => { const n = Number(v); return Number.isFinite(n) ? Math.round(n * 10 ** dec) : 0; };
export const fromUnits = (u: number, dec: number) => (u / 10 ** dec).toFixed(dec);
// What's left of the total after these amounts (negative: they add up to too much)
export const leftOver = (total: string, amounts: string[], dec: number) => toUnits(total, dec) - amounts.reduce((n, a) => n + toUnits(a, dec), 0);
/* Shares `tax` over the parts in proportion to what was taxed in each. Leftover cents go to the parts that lost most to rounding. */
export function shareTax(tax: number, taxed: number[]): number[] {
  const sum = taxed.reduce((a, b) => a + Math.max(0, b), 0);
  if (sum <= 0 || tax <= 0) return taxed.map(() => 0);
  const exact = taxed.map(t => tax * Math.max(0, t) / sum), out = exact.map(Math.floor);
  let rest = tax - out.reduce((a, b) => a + b, 0);
  for (const i of exact.map((_, k) => k).sort((a, b) => (exact[b] - out[b]) - (exact[a] - out[a]) || a - b)) { if (rest <= 0) break; if (taxed[i] > 0) { out[i]++; rest--; } }
  return out;
}
