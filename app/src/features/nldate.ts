import { isoDate, locale } from '../core/base';

/* Dates written the way people type them in quick add: "yesterday", "3 days ago", "last mon", "9/12", "sep 12", and times: "3pm", "15:30", "noon". */

const WDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
// The date the words at ws[i] spell, and how many words that took
export function nlTime(ws: string[], i: number): [string, number] | null {
  const at = (j: number) => (ws[j] || '').toLowerCase().replace(/[,.]$/, ''), w = at(i);
  if (w === 'noon') return ['12:00', 1];
  const m = /^(\d{1,2})(?:([:.])(\d\d))?(?:([ap])\.?m)?$/.exec(w); if (!m) return null;
  // "3 pm" is two words; "3.30" is money unless am or pm says otherwise, and so is a number on its own
  const half = m[4] || /^([ap])\.?m$/.exec(at(i + 1))?.[1], h = +m[1], min = +(m[3] || 0);
  if (min > 59 || (half ? h < 1 || h > 12 : m[2] !== ':' || h > 23)) return null;
  return [String(half ? h % 12 + (half === 'p' ? 12 : 0) : h).padStart(2, '0') + ':' + String(min).padStart(2, '0'), half && !m[4] ? 2 : 1];
}
export function nlDate(ws: string[], i: number): [string, number] | null {
  const w = ws[i].toLowerCase().replace(/[,.]$/, ''), t = new Date(); t.setHours(12, 0, 0, 0);
  const iso = (d: Date) => isoDate(d);
  if (w === 'today') return [iso(t), 1];
  if (w === 'yesterday') { t.setDate(t.getDate() - 1); return [iso(t), 1]; }
  if (w === 'tomorrow') { t.setDate(t.getDate() + 1); return [iso(t), 1]; }
  if (/^\d{1,2}$/.test(w) && /^days?$/i.test(ws[i + 1] || '') && /^ago$/i.test(ws[i + 2] || '')) { t.setDate(t.getDate() - +w); return [iso(t), 3]; }
  const wd = WDAYS.findIndex(d => w.length >= 3 && d.startsWith(w) && (w.length >= 3 && (w === d || w === d.slice(0, 3) || w === d.slice(0, 4))));
  // "next friday" is the one in next week, "this friday" the one in this week (Monday to Sunday); a day on its own is the last one that was
  const rel = wd >= 0 ? /^(this|next)$/i.exec(ws[i - 1] || '') : null;
  if (rel) { t.setDate(t.getDate() - (t.getDay() + 6) % 7 + (wd + 6) % 7 + (rel[1].toLowerCase() === 'next' ? 7 : 0)); return [iso(t), 1]; }
  if (wd >= 0) { let back = (t.getDay() - wd + 7) % 7; if (back === 0 && /^last$/i.test(ws[i - 1] || '')) back = 7; t.setDate(t.getDate() - back); return [iso(t), 1]; }
  let m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/.exec(w);
  if (m) {
    const a = +m[1], b = +m[2];
    // If one part cannot be a month, the order is clear; otherwise follow Money's selected date locale.
    const parts = new Intl.DateTimeFormat(locale()).formatToParts(new Date(2000, 10, 22));
    const dayFirst = a > 12 ? true : b > 12 ? false : parts.findIndex(x => x.type === 'day') < parts.findIndex(x => x.type === 'month');
    const day = dayFirst ? a : b, month = dayFirst ? b : a;
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const hasYear = !!m[3], y = hasYear ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : t.getFullYear(), d = new Date(y, month - 1, day, 12);
    if (d.getMonth() !== month - 1 || d.getDate() !== day) return null;
    if (!hasYear && d > t) d.setFullYear(y - 1);
    return [iso(d), 1];
  }
  const mi = MONS.findIndex((x, k) => w === x || w === MONTHS[k] || (k === 8 && w === 'sept'));   // real month spellings only, so "Market 20" stays a merchant
  if (mi >= 0 && /^\d{1,2}(st|nd|rd|th)?,?$/i.test(ws[i + 1] || '')) { const d = new Date(t.getFullYear(), mi, parseInt(ws[i + 1], 10), 12); if (d > t) d.setFullYear(d.getFullYear() - 1); return [iso(d), 2]; }
  return null;
}
