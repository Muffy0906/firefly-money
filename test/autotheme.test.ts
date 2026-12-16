import { beforeEach, describe, expect, it } from 'vitest';
import { autoThemeNow } from '../app/src/core/themevars';

const at = (h: number, m = 0) => new Date(2026, 0, 5, h, m);
describe('time-of-day theme', () => {
  beforeEach(() => localStorage.clear());
  it('does nothing until switched on', () => { expect(autoThemeNow(at(22))).toBeNull(); });
  it('picks the night theme overnight and the day theme by day', () => {
    localStorage.setItem('money.autoTheme', JSON.stringify({ on: true, day: 'sky', night: 'nord', from: '19:00', to: '07:00' }));
    expect(autoThemeNow(at(22))).toBe('nord'); expect(autoThemeNow(at(3))).toBe('nord');
    expect(autoThemeNow(at(7))).toBe('sky'); expect(autoThemeNow(at(18, 59))).toBe('sky');
  });
  it('handles a night that starts after midnight', () => {
    localStorage.setItem('money.autoTheme', JSON.stringify({ on: true, day: 'light', night: 'dark', from: '01:00', to: '05:00' }));
    expect(autoThemeNow(at(2))).toBe('dark'); expect(autoThemeNow(at(23))).toBe('light');
  });
});
