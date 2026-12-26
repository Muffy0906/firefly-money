import { beforeEach, describe, expect, it } from 'vitest';
import { billDays, billDues, billDueDates, billPayInfo } from '../app/src/pages/bills';
import { FX, fxSetup } from '../app/src/core/fx';
import { S } from '../app/src/core/base';
import { raw } from './support/raw';
import type { FFBill } from '../app/src/core/firefly';

type Pay = { date: string, amount: string, cur?: string, fa?: string, fc?: string };
const bill = (cur: string, min: string, pay: string[], paid: Pay[]) => raw<FFBill>({
  id: '1', attributes: { name: 'School Fees', amount_min: min, amount_max: min, currency_code: cur, repeat_freq: 'monthly', pay_dates: pay.map(d => d + 'T00:00:00-06:00'),
    paid_dates: paid.map(p => ({ transaction_group_id: 'g' + p.date + p.amount, date: p.date + 'T00:00:00-06:00', amount: p.amount, currency_code: p.cur, foreign_amount: p.fa, foreign_currency_code: p.fc })) },
});
const DEC = { start: '2026-12-01', end: '2026-12-31' };

beforeEach(() => {
  FX.rates = { INR: { r: '85', at: Date.now(), src: 'test' } }; FX.needed = ['INR']; FX.missing.clear(); FX.dp = {};
  fxSetup('USD', { USD: 2, INR: 2 }); FX.loaded = true; S.currency = 'USD';
});

describe('bill payments in the bill’s own currency', () => {
  const inr = { date: '2026-11-20', amount: '40000', cur: 'INR' }, usd = { date: '2026-11-25', amount: '630.00', cur: 'USD', fa: '60000', fc: 'INR' };
  it('reads Firefly’s own shape: paid_dates amounts already in the bill’s currency, the USD figure in foreign_*', () => {
    const at = bill('INR', '100000', ['2026-12-01'], [inr, { date: '2026-11-25', amount: '60000.00', cur: 'INR', fa: '630.00', fc: 'USD' }]).attributes;
    expect(billDues(at)[0]).toMatchObject({ state: 'paid', got: 100000, approx: false });
    const one = bill('INR', '100000', ['2026-12-01'], [{ date: '2026-11-25', amount: '100000.00', cur: 'INR', fa: '1050.00', fc: 'USD' }]).attributes;
    expect(billDues(one)[0]).toMatchObject({ state: 'paid', got: 100000 });
  });
  it('INR bill paid by an INR payment and a USD payment with an INR foreign amount is paid early', () => {
    const at = bill('INR', '100000', ['2026-12-01'], [inr, usd]).attributes;
    const [d] = billDues(at);
    expect(d).toMatchObject({ state: 'paid', got: 100000, approx: false });
    expect(billDueDates(at, DEC)).toEqual([]);
  });
  it('USD bill paid in USD', () => {
    const [d] = billDues(bill('USD', '500', ['2026-12-01'], [{ date: '2026-11-28', amount: '500', cur: 'USD' }]).attributes);
    expect(d).toMatchObject({ state: 'paid', got: 500, approx: false });
  });
  it('USD bill paid with an INR payment that has a USD foreign amount', () => {
    const [d] = billDues(bill('USD', '500', ['2026-12-01'], [{ date: '2026-11-28', amount: '42500', cur: 'INR', fa: '500', fc: 'USD' }]).attributes);
    expect(d).toMatchObject({ state: 'paid', got: 500, approx: false });
  });
  it('a missing foreign amount falls back to the rate and is flagged approximate', () => {
    const at = bill('USD', '500', ['2026-12-01'], [{ date: '2026-11-28', amount: '42500', cur: 'INR' }]).attributes;
    expect(billPayInfo(at, at.paid_dates![0])).toEqual({ v: 500, approx: true });
    expect(billDues(at)[0]).toMatchObject({ state: 'paid', approx: true });
    const part = bill('INR', '100000', ['2026-12-01'], [{ date: '2026-11-28', amount: '300', cur: 'USD' }]).attributes;
    expect(billDues(part)[0]).toMatchObject({ state: 'part', got: 25500, approx: true });
  });
  it('never adds a USD figure to an INR bill when the payment has no foreign amount and no rate exists', () => {
    FX.rates = {};
    const at = bill('INR', '100000', ['2026-12-01'], [inr, { date: '2026-11-25', amount: '630.00', cur: 'USD' }]).attributes;
    expect(billDues(at)[0].got).toBe(40000);
  });
  it('calendar totals count a foreign bill’s payments in the main currency', () => {
    const { sum } = billDays([bill('INR', '100000', ['2026-12-01'], [inr, usd])], '2026-11-28', { start: '2026-11-01', end: '2026-11-30' });
    expect(Math.round(sum.paid)).toBe(Math.round(100000 / 85));
  });
  it('a bill with no exchange rate keeps its own amount in the calendar, instead of $0', () => {
    FX.rates = {}; FX.loaded = true;
    const { days } = billDays([bill('INR', '100000', ['2026-12-09'], [])], '2026-12-01', DEC);
    expect(JSON.stringify(days)).toContain('"own":{"v":100000,"code":"INR"}');
  });
});
