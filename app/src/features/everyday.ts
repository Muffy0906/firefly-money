/* Day-to-day spending for the forecast: what a usual month costs beyond the scheduled payments, taken from whole past
   months (the last 6, or the ones picked on the Forecast page). The median month is used, so one odd month doesn't set
   it, and unusually large single charges (backtested on real months) are left out as one-offs. Pure logic, tested in test/everyday.test.ts. */
import { median, quantile } from './predict';
import { addDays } from '../core/helpers';

export const MONTH_DAYS = 30.44;
// The complete months (YYYY-MM) of the year before today that have any spending, oldest first
export function spendMonths(dates: string[], today: string) {
  const now = today.slice(0, 7), first = (+now.slice(0, 4) - 1) + now.slice(4);
  return [...new Set(dates.map(d => d.slice(0, 7)))].filter(m => m >= first && m < now).sort();
}
// The months to estimate from: the picked ones that still have data, else the last 6
export function chosenMonths(available: string[], picked: string[]) {
  const months = available.filter(m => picked.includes(m));
  return months.length ? { months, custom: true } : { months: available.slice(-6), custom: false };
}
// A single charge above this is a one-off, not day-to-day spending: the top 5%, and at least 6 usual charges
export const bigLimit = (amounts: number[]) => amounts.length < 20 ? Infinity : Math.max(quantile(amounts, .95), median(amounts) * 6);
// The usual month: the median of the chosen months' totals (a month without any counts as zero)
export function typicalMonth(charges: { date: string, amount: number }[], months: string[]) {
  const totals = months.map(m => charges.reduce((s, c) => s + (c.date.slice(0, 7) === m ? c.amount : 0), 0));
  return { amount: median(totals), totals };
}
// When in the month the spending usually lands: for each day of the month (index 1..31), its average share of a month's
// spending across the months used. Months without any spending don't count. Null with nothing to go on.
export function dayProfile(charges: { date: string, amount: number }[], months: string[]) {
  const shares: number[][] = [];
  months.forEach(m => {
    const days = Array(32).fill(0); let total = 0;
    charges.forEach(c => { if (c.date.slice(0, 7) === m) { days[+c.date.slice(8, 10)] += c.amount; total += c.amount; } });
    if (total > 0) shares.push(days.map(v => v / total));
  });
  if (!shares.length) return null;
  return Array.from({ length: 32 }, (_, d) => shares.reduce((s, x) => s + x[d], 0) / shares.length);
}
// The share of a month's spending that falls on the days after `from` up to and including `to`, by the profile
// (an even share per day without one). Each month's own length is taken as a whole.
function shareOf(from: string, to: string, profile: number[] | null) {
  let share = 0;
  for (let d = addDays(from, 1); d <= to; d = addDays(d, 1)) {
    const len = new Date(+d.slice(0, 4), +d.slice(5, 7), 0).getDate();
    if (!profile) { share += 1 / MONTH_DAYS; continue; }
    let whole = 0; for (let k = 1; k <= len; k++) whole += profile[k];
    share += whole > 0 ? profile[+d.slice(8, 10)] / whole : 1 / len;
  }
  return share;
}
// Spread over the period a week at a time, where the chosen months usually spent it (evenly without a profile)
export function weeklySpend(monthly: number, from: string, to: string, profile: number[] | null = null) {
  const out: { date: string, amount: number }[] = [];
  for (let start = addDays(from, 1); start <= to; start = addDays(start, 7)) {
    const full = addDays(start, 6), date = full > to ? to : full;
    out.push({ date, amount: Math.round(monthly * shareOf(addDays(start, -1), date, profile)) });
  }
  return out;
}
// Card spending still to come, paid on each of the given days: what builds up since the payment before
export function cardEstimates(monthly: number, from: string, days: string[], profile: number[] | null = null) {
  let prev = from;
  return days.map(date => { const amount = Math.round(monthly * shareOf(prev, date, profile)); prev = date; return { date, amount }; }).filter(p => p.amount > 0);
}
