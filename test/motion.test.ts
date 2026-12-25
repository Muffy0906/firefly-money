import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const css = readFileSync('app/assets/money.css', 'utf8');

describe('motion tokens', () => {
  it('defines shared duration tokens and uses them', () => {
    expect(css).toMatch(/--dur-fast: \.15s; --dur-base: \.25s; --dur-slow: \.35s/);
    expect((css.match(/var\(--dur-(fast|base|slow)\)/g) || []).length).toBeGreaterThan(40);
  });
  it('no transition pairs an ad-hoc duration with a shared easing token', () => {
    expect(css).not.toMatch(/(?:transition|animation):[^;{}]*\s\.(14|15|16|18|2|22|24|25|26|28|3|32|34|35)s var\(--ease-/);
  });
  it('an open sheet only dims the page: nothing moves it or paints behind it', () => {
    expect(css).not.toMatch(/html\.shell\.sheet-open/);
    expect(css).not.toMatch(/#app \{[^}]*filter/);
  });
  it('heavy-theme ambient motion pauses during transitions, sheets and scrolling', () => {
    expect(css).toMatch(/\[class\*="vt-"\], \.scrolling, \.sheet-open\)\[data-theme="interstellar"\] #sky/);
    expect(css).toMatch(/\[class\*="vt-"\], \.scrolling, \.sheet-open\)\[data-theme="glass"\] body::after/);
  });
  it('reduced motion still disables every animation and transition', () => {
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{ \*, \*::before, \*::after \{ animation: none !important; transition: none !important; \} \}/);
  });
});

describe('heavy themes on a phone', () => {
  it('caps the glass blur, drops birds and shooting stars, and layers the sky', () => {
    expect(css).toMatch(/max-width: 600px\) \{\s+html:is\(\[data-theme="glass"\][^{]*\{ --glass-blur: 12px; \}/);
    expect(css).toMatch(/\.sk-bird, \.sk-shoot\) \{ display: none; \}/);
    expect(css).toMatch(/#sky \{ contain: paint; \}/);
    expect(css).toMatch(/will-change: transform/);
  });
});
