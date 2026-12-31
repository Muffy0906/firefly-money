import { App, isoDate, parseIso } from './base';

/* Small shared helpers: dates, local settings, downloads. */
export function saveBlob(blob: Blob, name: string) {
  const u = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = u; a.download = name || 'download'; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 4000);
}
export const addDays = (iso: string, n: number) => { const d = parseIso(iso); d.setDate(d.getDate() + n); return isoDate(d); };
export const fmtSize = (b: number) => b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : b > 1024 ? Math.round(b / 1024) + ' KB' : (b || 0) + ' B';
export const LS = {
  get(k: string, d?: unknown): any { try { const v = localStorage.getItem('money.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem('money.' + k, JSON.stringify(v)); } catch (e) { /* storage blocked */ } if (App.prefChanged) App.prefChanged(k); },
};
// Transactions that needn't show as new on To do (pages/review.ts): ones you added yourself or have already dealt with
export const lookedAt = (ids: string[]) => LS.set('reviewed', [...new Set([...LS.get('reviewed', []), ...ids])].slice(-500));
// n days for a chart over time: today and the last day of each period of `step` months before it, oldest first
export function monthEnds(today: string, n: number, step = 1) {
  const y = +today.slice(0, 4), m = +today.slice(5, 7) - 1, out = [today];
  for (let i = 1; i < n; i++) {
    const d = new Date(y, m - i * step + 1, 0);      // day 0 = the last day of the month before (month - i*step)
    out.unshift(isoDate(d));
  }
  return out;
}
export const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
// Days far above the rest (the rent, a flight) would flatten all the others in a chart of days: up to two of them are cut
// short. Where they are cut, or 0 when no day is.
export function ceiling(days: number[]) {
  const v = days.filter(x => x > 0).sort((a, b) => b - a); let k = 0;
  for (let i = 0; i < 2 && v.length > i + 4; i++) if (v[i] > v[i + 1] * 2.2) k = i + 1;
  return k ? v[k] * 1.25 : 0;
}
export const daysBetween = (a: string, b: string) => Math.round((+parseIso(b) - +parseIso(a)) / 864e5);
export function bizDay(y: number, m: number, day: number) {            // that day of the month (clamped), moved back to Friday if it's a weekend
  const d = new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()), 12);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
  return isoDate(d);
}
export function monthsFrom(from: string, to: string) { const out: [number, number][] = []; let d = parseIso(from); d.setDate(1); const end = parseIso(to); while (d <= end) { out.push([d.getFullYear(), d.getMonth()]); d.setMonth(d.getMonth() + 1); } return out; }
// Budgets at or past this share of their amount get a warning (Settings → Budgets & totals)
export const budgetAlert = () => { const v = +LS.get('budgetAlert', 85); return v >= 10 && v <= 100 ? v : 85; };
// Compares version numbers like 3.0.2: below 0 when a is the older one
export const cmpVer = (a: string, b: string) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };
