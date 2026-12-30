// The online demo opens in the Soft theme with its own fuller Overview, and keeps no other switch of its own.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const demo = readFileSync('app/src/demo/demo.ts', 'utf8'), build = readFileSync('build.mjs', 'utf8');
describe('the demo', () => {
  it('starts the same every time, in Soft with its own Overview: only the language and the card heights (no data) are kept between visits', () => {
    expect(demo).toContain('localStorage.clear()');
    expect([...demo.matchAll(/localStorage\.setItem\('([^']+)'/g)].map(m => m[1])).toEqual(['money.lang', 'money.skh', 'moneyTheme', 'money.dash']);
    expect(demo).toContain("localStorage.setItem('moneyTheme', 'soft')");
    expect(demo).not.toMatch(/LS\.set|money\.theme|data-theme/);
  });
  it('shows the phone layout in a frame that leaves the visitor’s storage alone', () => {
    expect(demo).toContain("window.name === 'money-phone'");
    expect(demo.indexOf('if (!framed) {')).toBeLessThan(demo.indexOf('localStorage.clear()'));
    expect(demo).toContain("phone.name = 'money-phone'");
    expect(build).toContain('@media (max-width: 900px) { .phone-try { display: none; } }');
  });
  it('asks Frankfurter for today’s exchange rates, which its security policy allows', () => {
    expect(demo).toContain('https://api.frankfurter.dev/v1/latest');
    expect(build).toContain("connect-src 'self' https://api.frankfurter.dev");
  });
  it('gets its badge out of the way of Undo and of messages', () => {
    expect(build).toContain('#undo:not([hidden]) ~ .demo-badge, #toast.show ~ .demo-badge { visibility: hidden; }');
  });
});
