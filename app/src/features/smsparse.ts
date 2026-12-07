/* Bank SMS / receipt text pasted into quick add → the short form nlParse already understands.
   "Rs.450.00 debited from A/c XX1234 at SWIGGY on 12-Nov-26. Avl bal Rs.9,000" → "450.00 Swiggy 12 nov"
   Anything that doesn't look like a message (short text, no money word) is left alone. */
const MONS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DEBIT = /\b(debited|spent|purchase|paid|payment of|charged|withdrawn|sent|txn|transaction of)\b/i;
const CREDIT = /\b(credited|received|deposited|refund(?:ed)?|salary)\b/i;
const CUR = '(?:rs\\.?|inr|usd|eur|gbp|aed|[$€£₹])';
const AMT = new RegExp(CUR + '\\s*([\\d,]+(?:\\.\\d{1,2})?)|([\\d,]+(?:\\.\\d{1,2})?)\\s*(?:rs\\.?|inr|usd|eur|gbp|aed)\\b', 'i');
// text after at / to / towards / info / merchant: up to the next date, "on", full stop followed by a space, or account/balance words
const MERCH = /\b(?:at|to|towards|info[:-]?|merchant[:-]?|@)\s+([A-Za-z0-9][A-Za-z0-9 &'*._-]{1,40}?)(?=\s+(?:on|using|via|with|ref|avl|bal|available|from|card|a\/c|ac|upi|txn|dated|for)\b|\s*[.,;(]\s|\s*$|\s+\d{1,2}[-/])/i;
export function smsToQuick(text: string): string | null {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length < 25 || !/\s/.test(t)) return null;
  const debit = DEBIT.test(t), credit = CREDIT.test(t);
  if (!debit && !credit) return null;
  const a = AMT.exec(t); if (!a) return null;
  const amount = (a[1] || a[2]).replace(/,/g, '');
  if (!(parseFloat(amount) > 0)) return null;
  const m = MERCH.exec(t.slice(0, a.index) + ' ' + t.slice(a.index + a[0].length));
  const merchant = m ? m[1].replace(/[.\-_*]+$/, '').trim() : '';
  const rest = t.slice(a.index + a[0].length);
  let date = '';
  const d1 = /\b(\d{1,2})[- /]([A-Za-z]{3})[a-z]*[- /,]*(\d{2,4})?\b/.exec(rest);
  if (d1 && MONS.includes(d1[2].toLowerCase())) date = d1[1] + ' ' + d1[2].toLowerCase();
  else { const d2 = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/.exec(rest); if (d2) date = d2[0]; }
  // "debited ... credited to X" means money went out to X; plain "credited" is income
  const income = credit && !debit;
  return [income ? 'income' : '', amount, merchant, date.replace(/^(\d{1,2}) ([a-z]{3})$/, '$2 $1')].filter(Boolean).join(' ');
}
