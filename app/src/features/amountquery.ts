/* ---------- Searching by amount ----------
   Turns the short ways to write an amount into Firefly III's own search words: over:100 (or >100), under:20 (or <20),
   and an exact amount: $47.08 anywhere, or 47.08 on its own. A bare whole number stays text: it's as likely a store number. */
const NUM = '[$€£¥₹]?\\s?(\\d[\\d.,]*\\d|\\d)';
// "1,200.50", "1.200,50", "47,08" and "47.08" as Firefly wants them, or '' when it isn't one number
export function plainAmount(s: string): string {
  if (/^\d+(\.\d+)?$/.test(s)) return s;
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) return s.replace(/,/g, '');
  if (/^\d+,\d{1,2}$/.test(s) || /^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s)) return s.replace(/\./g, '').replace(',', '.');
  return '';
}
export function amountQuery(q: string): string {
  const swap = (s: string, re: RegExp, word: string) => s.replace(re, (all, pre: string, n: string) => { const v = plainAmount(n); return v ? pre + word + ':' + v : all; });
  if (/^\d[\d.,]*[.,]\d{1,2}$/.test(q.trim())) { const v = plainAmount(q.trim()); if (v) return 'amount:' + v; }
  let s = swap(q, new RegExp('(^|\\s)(?:(?:over|above):\\s?|>\\s?)' + NUM + '(?=\\s|$)', 'gi'), 'more');
  s = swap(s, new RegExp('(^|\\s)(?:(?:under|below):\\s?|<\\s?)' + NUM + '(?=\\s|$)', 'gi'), 'less');
  return swap(s, /(^|\s)[$€£¥₹]\s?(\d[\d.,]*\d|\d)(?=\s|$)/g, 'amount');
}
