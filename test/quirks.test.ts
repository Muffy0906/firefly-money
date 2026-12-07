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
