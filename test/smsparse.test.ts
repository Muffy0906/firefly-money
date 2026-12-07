import { describe, expect, it } from 'vitest';
import { smsToQuick } from '../app/src/features/smsparse';

describe('smsToQuick', () => {
  it('reads a debit text', () => {
    expect(smsToQuick('Rs.450.00 debited from A/c XX1234 at SWIGGY on 12-Nov-26. Avl bal Rs.9,000.00')).toBe('450.00 SWIGGY nov 12');
  });
  it('reads a card spend', () => {
    expect(smsToQuick('You spent $23.45 at STARBUCKS on card ending 1234.')).toBe('23.45 STARBUCKS');
  });
  it('treats a credit as income', () => {
    expect(smsToQuick('INR 1,50,000.00 credited to your account. Salary for Nov')).toMatch(/^income 150000.00/);
  });
  it('leaves normal quick-add text alone', () => {
    expect(smsToQuick('12 lunch')).toBeNull();
    expect(smsToQuick('coffee at starbucks yesterday for twenty')).toBeNull();
  });
});
