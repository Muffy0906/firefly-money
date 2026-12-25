// The online demo opens like a fresh install, except that it shows the Soft theme: no layout or switch of its own.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const demo = readFileSync('app/src/demo/demo.ts', 'utf8'), build = readFileSync('build.mjs', 'utf8');
describe('the demo', () => {
  it('starts from the app’s own defaults in Soft: only the language and the card heights (no data) are kept between visits', () => {
    expect(demo).toContain('localStorage.clear()');
    expect([...demo.matchAll(/localStorage\.setItem\('([^']+)'/g)].map(m => m[1])).toEqual(['money.lang', 'money.skh', 'moneyTheme']);
    expect(demo).toContain("localStorage.setItem('moneyTheme', 'soft')");
    expect(demo).not.toMatch(/LS\.set|money\.theme|money\.dash|data-theme/);
  });
  it('shows the phone layout in a frame that leaves the visitor’s storage alone', () => {
    expect(demo).toContain("window.name === 'money-phone'");
    expect(demo.indexOf('if (!framed) {')).toBeLessThan(demo.indexOf('localStorage.clear()'));
    expect(demo).toContain("phone.name = 'money-phone'");
    expect(build).toContain('@media (max-width: 900px) { .phone-try { display: none; } }');
  });
  it('gets its badge out of the way of Undo and of messages', () => {
    expect(build).toContain('#undo:not([hidden]) ~ .demo-badge, #toast.show ~ .demo-badge { visibility: hidden; }');
  });
});
