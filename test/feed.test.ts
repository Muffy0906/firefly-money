import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Group, SERIES, catColor, dayLabel, groupUpdate, monogram, payeeOf, placeFields, xferLabel } from '../app/src/core/feed';

describe('payeeOf', () => {
  const g = (type: string, splits: unknown[], title = '') => ({ type, title, splits }) as unknown as Group;
  it('uses the other side of the transaction', () => {
    expect(payeeOf(g('withdrawal', [{ destination_name: 'Shop', description: 'x' }]))).toEqual({ name: 'Shop', kind: 'withdrawal' });
    expect(payeeOf(g('deposit', [{ source_name: 'Employer', description: 'x' }]))).toEqual({ name: 'Employer', kind: 'deposit' });
  });
  it('falls back to the description for unnamed and cash accounts', () => {
    expect(payeeOf(g('withdrawal', [{ destination_name: '(cash account)', description: 'Coffee' }])).name).toBe('Coffee');
  });
  it('uses the group title when splits go to different payees', () => {
    expect(payeeOf(g('withdrawal', [{ destination_name: 'A' }, { destination_name: 'B' }], 'Weekend')).name).toBe('Weekend');
  });
});

describe('monogram', () => {
  it('takes initials, skipping card-terminal noise and filler words', () => {
    expect(monogram('Whole Foods Market')).toBe('WF');
    expect(monogram('SQ *Blue Bottle Coffee')).toBe('BB');
    expect(monogram('The Home Depot')).toBe('HD');
    expect(monogram('IKEA')).toBe('IK');
    expect(monogram('amazon')).toBe('A');
    expect(monogram('---')).toBe('•');
  });
});

describe('dayLabel', () => {
  afterEach(() => vi.useRealTimers());
  it('names days near today', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 9, 20, 10));     // Tuesday 20 Oct 2026
    expect(dayLabel('2026-10-20')).toBe('Today');
    expect(dayLabel('2026-10-19T08:00:00')).toBe('Yesterday');
    expect(dayLabel('2026-10-21')).toBe('Tomorrow');
    expect(dayLabel('2026-10-16')).toBe('Friday');
    expect(dayLabel('2026-10-01')).toBe('Thu, Oct 1');
    expect(dayLabel('2025-10-01')).toBe('Wed, Oct 1, 2025');
  });
});

describe('groupUpdate', () => {
  const g = (splits: unknown[], title = '') => ({ id: '9', title, splits }) as unknown as Group;
  const split = { jid: '1', description: 'Groceries', category: '' }, other = { jid: '2', description: 'Household', category: 'Home' };
  it('sends every part, so Firefly keeps the ones not being changed', () => {
    const body = groupUpdate(g([split, other], 'Costco'), s => s.category ? null : { category_name: 'Food' });
    expect(body.transactions).toEqual([{ category_name: 'Food', transaction_journal_id: '1' }, { transaction_journal_id: '2' }]);
    expect(body.group_title).toBe('Costco');
    expect(body.apply_rules).toBe(false);
  });
  it('names an untitled split group after its first part', () => {
    expect(groupUpdate(g([split, other]), () => null).group_title).toBe('Groceries');
  });
  it('leaves the title off a single part and keeps extra fields', () => {
    const body = groupUpdate(g([split]), () => ({ reconciled: true }), { fire_webhooks: true });
    expect(body).toEqual({ apply_rules: false, fire_webhooks: true, transactions: [{ reconciled: true, transaction_journal_id: '1' }] });
  });
});

describe('placeFields', () => {
  it('sends zoom_level with latitude/longitude, which Firefly requires', () => {
    expect(placeFields(40.7, -74)).toEqual({ latitude: 40.7, longitude: -74, zoom_level: 16 });
    const body = groupUpdate({ id: '9', title: '', splits: [{ jid: '1', description: 'x' }] } as unknown as Group, () => placeFields(1, 2));
    expect(body.transactions).toEqual([{ latitude: 1, longitude: 2, zoom_level: 16, transaction_journal_id: '1' }]);
  });
});

describe('catColor', () => {
  const order = (...names: string[]) => localStorage.setItem('money.catOrder', JSON.stringify(names));
  it('gives the first six in the saved order the theme\'s colours, and every other one its own', () => {
    const names = Array.from({ length: 24 }, (_, i) => 'Category ' + i); order(...names);
    expect(names.slice(0, 6).map(catColor)).toEqual(SERIES.slice(0, 6));
    const rest = names.slice(6).map(catColor); expect(new Set(rest).size).toBe(rest.length);
    // Neighbours in the list, the likeliest to be drawn side by side, are far apart on the colour wheel
    const hue = rest.map(c => +/^hsl\((\d+) 50% 55%\)$/.exec(c)![1]);
    hue.slice(1).forEach((h, i) => { const d = Math.abs(h - hue[i]); expect(Math.min(d, 360 - d)).toBeGreaterThan(90); });
  });
  it('still has a steady colour before there is an order, and none for no category', () => {
    localStorage.removeItem('money.catOrder');
    expect(catColor('Pets')).toMatch(/^hsl\(\d+ 50% 55%\)$/); expect(catColor('Pets')).toBe(catColor('Pets')); expect(catColor('')).toBe('');
  });
});

describe('xferLabel', () => {
  const g = (splits: unknown[]) => ({ type: 'transfer', title: '', splits }) as unknown as Group;
  const x = g([{ source_id: '1', source_name: 'Checking', destination_id: '2', destination_name: 'Savings' }]);
  it('names both accounts in the all-accounts list', () => {
    expect(xferLabel(x)).toBe('Checking → Savings');
  });
  it('names the other account with one in view', () => {
    expect(xferLabel(x, '1')).toBe('→ Savings');
    expect(xferLabel(x, '2')).toBe('← Checking');
  });
  it('falls back to Transfer when splits go to different accounts', () => {
    expect(xferLabel(g([{ source_name: 'A', destination_name: 'B' }, { source_name: 'A', destination_name: 'C' }]))).toBe('Transfer');
  });
});
