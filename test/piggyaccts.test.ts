import { describe, expect, it } from 'vitest';
import { checkLinks, checkMove, freeOn, heldOn, linkable, piggyError, rows, unlinkProblems, wrongCurrency, type Acct, type Holder } from '../app/src/features/piggyaccts';
import { tidyErrors } from '../app/src/features/billform';

const fmt = (n: number) => '$' + n.toFixed(2).replace(/\B(?=(\d{3})+\.)/g, ',');
const accts: Acct[] = [
  { id: '1', name: 'Everyday Checking', balance: 1850.40, currency: 'USD' },
  { id: '2', name: 'Savings', balance: 10000, currency: 'USD' },
  { id: '3', name: 'Rupee account', balance: 90000, currency: 'INR' },
];
// One piggy bank holds $8 on Checking; the other holds nothing there
const piggies: Holder[] = [{ id: '10', accounts: [{ id: '1', amount: 8 }] }, { id: '11', accounts: [{ id: '2', amount: 600 }] }];

describe('free balance', () => {
  it('is the balance minus what every piggy bank holds there', () => {
    expect(freeOn(1850.40, heldOn('1', piggies))).toBe(1842.40);
    expect(freeOn(10000, heldOn('2', piggies))).toBe(9400);
  });
  it('leaves the piggy bank being edited out of what is held', () => {
    expect(heldOn('1', piggies, '10')).toBe(0);
    expect(heldOn('1', piggies, '11')).toBe(8);
  });
  it('rounds to cents and can go negative', () => {
    expect(freeOn(0.3, 0.1)).toBe(0.2);
    expect(freeOn(5, 7.5)).toBe(-2.5);
  });
});

describe('accounts a piggy bank can use', () => {
  it('lists its own currency, and keeps an account already linked', () => {
    expect(linkable(accts, 'USD').map(a => a.id)).toEqual(['1', '2']);
    expect(linkable(accts, 'USD', ['3']).map(a => a.id)).toEqual(['1', '2', '3']);
    expect(wrongCurrency(accts, 'USD').map(a => a.id)).toEqual(['3']);
  });
});

describe('edit form', () => {
  const before = [{ id: '1', amount: 8 }];
  it('sends every linked account with its amount as a string', () => {
    const r = checkLinks([{ id: '1', amount: 8 }, { id: '2', amount: 1200.5 }], before, accts, piggies, '10', fmt);
    expect(r.error).toBe('');
    expect(rows(r.links)).toEqual([{ account_id: '1', current_amount: '8' }, { account_id: '2', current_amount: '1200.5' }]);
  });
  it('needs one account', () => {
    expect(checkLinks([], before, accts, piggies, '10', fmt).error).toMatch(/at least one account/);
  });
  it('refuses to unlink an account that still holds money, and says so', () => {
    expect(unlinkProblems([{ id: '2', amount: 5 }], before)).toEqual(before);
    expect(checkLinks([{ id: '2', amount: 5 }], before, accts, piggies, '10', fmt).error).toBe('Everyday Checking ($8.00) still holds money from this piggy bank. Set the amount to 0 and put it on another account first, or take it out, then unlink.');
  });
  it('lets an account go once it holds nothing', () => {
    expect(checkLinks([{ id: '2', amount: 8 }], [{ id: '1', amount: 0 }], accts, piggies, '10', fmt).error).toBe('');
    expect(unlinkProblems([{ id: '2', amount: 8 }], [{ id: '1', amount: 0 }])).toEqual([]);
  });
  it('holds no more on an account than it has free', () => {
    expect(checkLinks([{ id: '1', amount: 1850.41 }], before, accts, piggies, '10', fmt).error).toBe('Everyday Checking only has $1,850.40 free.');
    expect(checkLinks([{ id: '1', amount: 1850.40 }], before, accts, piggies, '10', fmt).error).toBe('');
  });
});

describe('add and take out', () => {
  const linked = [{ id: '1', amount: 8 }, { id: '2', amount: 600 }];
  it('adds to one account and sends the whole list', () => {
    const r = checkMove(linked, [{ id: '2', amount: 400 }], 1, 400, accts, piggies, '10', fmt);
    expect(r.error).toBe('');
    expect(rows(r.links)).toEqual([{ account_id: '1', current_amount: '8' }, { account_id: '2', current_amount: '1000' }]);
  });
  it('says how much is free on the account', () => {
    const r = checkMove([{ id: '1', amount: 8 }], [{ id: '1', amount: 2600 }], 1, 2600, accts, piggies, '10', fmt);
    expect(r.error).toBe('Everyday Checking only has $1,842.40 free. Link another account in Edit to add more.');
  });
  it('splits across accounts when the parts match the amount', () => {
    const r = checkMove(linked, [{ id: '1', amount: 1000 }, { id: '2', amount: 1600 }], 1, 2600, accts, piggies, '10', fmt);
    expect(r.error).toBe('');
    expect(rows(r.links)).toEqual([{ account_id: '1', current_amount: '1008' }, { account_id: '2', current_amount: '2200' }]);
  });
  it('refuses a split that does not add up', () => {
    expect(checkMove(linked, [{ id: '1', amount: 1000 }, { id: '2', amount: 1200 }], 1, 2600, accts, piggies, '10', fmt).error).toBe('The parts are $400.00 short of the amount.');
    expect(checkMove(linked, [{ id: '1', amount: 1000 }, { id: '2', amount: 1900 }], 1, 2600, accts, piggies, '10', fmt).error).toBe('The parts are $300.00 over the amount.');
  });
  it('ignores a part left at zero and checks each part against its account', () => {
    expect(checkMove(linked, [{ id: '1', amount: 0 }, { id: '2', amount: 50 }], 1, 50, accts, piggies, '10', fmt).error).toBe('');
    expect(checkMove(linked, [{ id: '1', amount: 2000 }, { id: '2', amount: 600 }], 1, 2600, accts, piggies, '10', fmt).error).toBe('Everyday Checking only has $1,842.40 free.');
  });
  it('takes out no more than an account holds, and never drops below zero', () => {
    expect(checkMove(linked, [{ id: '1', amount: 9 }], -1, 9, accts, piggies, '10', fmt).error).toBe('Everyday Checking only holds $8.00 of this piggy bank.');
    const r = checkMove(linked, [{ id: '1', amount: 8 }, { id: '2', amount: 100 }], -1, 108, accts, piggies, '10', fmt);
    expect(rows(r.links)).toEqual([{ account_id: '1', current_amount: '0' }, { account_id: '2', current_amount: '500' }]);
  });
  it('needs an amount', () => {
    expect(checkMove(linked, [{ id: '1', amount: 0 }], 1, 0, accts, piggies, '10', fmt).error).toBe('Enter an amount above zero.');
  });
});

describe('Firefly’s refusals in plain words', () => {
  const sent = [{ name: 'Everyday Checking', free: 1842.40 }, { name: 'Savings' }];
  const raw = tidyErrors({ 'accounts.0.current_amount': ['This amount cannot be added to the piggy bank.'] });
  it('starts from the run-on wording the app used to show', () => {
    expect(raw).toBe('Accounts 0 current amount This amount cannot be added to the piggy bank.');
  });
  it('names the account and what it has free', () => {
    expect(piggyError(raw, sent, fmt)).toBe('Everyday Checking only has $1,842.40 free.');
  });
  it('works without a known balance, and for the second account', () => {
    expect(piggyError(tidyErrors({ 'accounts.1.current_amount': ['This amount cannot be added to the piggy bank.'] }), sent, fmt)).toBe('Savings doesn’t have that much free.');
  });
  it('maps a bad number and leaves other messages alone', () => {
    expect(piggyError('Accounts 1 current amount must be numeric.', sent, fmt)).toBe('Enter a valid amount for Savings.');
    expect(piggyError('Name is required.', sent, fmt)).toBe('Name is required.');
    expect(piggyError(raw + '\nName is required.', sent, fmt)).toBe('Everyday Checking only has $1,842.40 free.\nName is required.');
  });
});
