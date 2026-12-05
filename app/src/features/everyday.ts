/* Day-to-day spending for the forecast: what a usual month costs beyond the scheduled payments, taken from whole past
   months (the last 6, or the ones picked on the Forecast page). The median month is used, so one odd month doesn't set
   it, and unusually large single charges (backtested on real months) are left out as one-offs. Pure logic, tested in test/everyday.test.ts. */
import { median, quantile } from './predict';
import { addDays, daysBetween } from '../core/helpers';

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
// Spread over the period a week at a time (the last part week in proportion)
export function weeklySpend(monthly: number, from: string, to: string) {
  const out: { date: string, amount: number }[] = [];
  for (let start = addDays(from, 1); start <= to; start = addDays(start, 7)) {
    const full = addDays(start, 6), date = full > to ? to : full;
    out.push({ date, amount: Math.round(monthly * (daysBetween(start, date) + 1) / MONTH_DAYS) });
  }
  return out;
}
// Card spending still to come, paid on each of the given days: what builds up since the payment before
export function cardEstimates(monthly: number, from: string, days: string[]) {
  let prev = from;
  return days.map(date => { const amount = Math.round(monthly * daysBetween(prev, date) / MONTH_DAYS); prev = date; return { date, amount }; }).filter(p => p.amount > 0);
}
