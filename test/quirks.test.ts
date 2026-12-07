import { describe, expect, it } from 'vitest';
import { flipLine, milestoneLine } from '../app/src/features/quirks';

describe('quirks', () => {
  it('celebrates round entry counts only', () => {
    expect(milestoneLine(1)).toMatch(/first/i);
    expect(milestoneLine(100)).toContain('#100');
    expect(milestoneLine(7)).toBe('');
  });
  it('flips heads or tails', () => {
    expect(flipLine(0.1)).toMatch(/^Heads/);
    expect(flipLine(0.9)).toMatch(/^Tails/);
  });
});

import { pushRecent } from '../app/src/features/txform';
describe('recent expenses', () => {
  const r = (d: string) => ({ d, a: '5', p: '', c: '', b: '' });
  it('keeps the latest five, newest first, one per description', () => {
    let l = [r('a'), r('b'), r('c'), r('d'), r('e')];
    l = pushRecent(l, r('C'));
    expect(l.map(x => x.d)).toEqual(['C', 'a', 'b', 'd', 'e']);
    expect(pushRecent(l, r('f')).length).toBe(5);
  });
});
