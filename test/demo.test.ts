// The online demo opens like a fresh install: no theme, layout or switch of its own, so what a visitor sees is what they would get.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const demo = readFileSync('app/src/demo/demo.ts', 'utf8'), build = readFileSync('build.mjs', 'utf8');
describe('the demo', () => {
  it('starts from the app’s own defaults: only the language and the card heights (no data) are kept between visits', () => {
    expect(demo).toContain('localStorage.clear()');
    expect([...demo.matchAll(/localStorage\.setItem\('([^']+)'/g)].map(m => m[1])).toEqual(['money.lang', 'money.skh']);
    expect(demo).not.toMatch(/LS\.set|money\.theme|money\.dash|data-theme/);
  });
  it('gets its badge out of the way of Undo and of messages', () => {
    expect(build).toContain('#undo:not([hidden]) ~ .demo-badge, #toast.show ~ .demo-badge { visibility: hidden; }');
  });
});
