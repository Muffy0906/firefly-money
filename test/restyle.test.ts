import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

const css = readFileSync('app/assets/money.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

beforeAll(async () => { document.body.innerHTML = '<main id="view"></main>'; await import('../app/src/core/pagescroll'); });

describe('cheap page changes', () => {
  it('has no :has() on the root or body: one restyles the whole document whenever any element comes or goes', () => {
    expect(css.match(/(?:html|body|:root)(?:[.[#:][^\s,{]*)?:has\([^{]*/g) || []).toEqual([]);
  });
  it('marks the root while Year in Money is open, however it is put in or taken out', async () => {
    const on = () => document.documentElement.classList.contains('has-story'), view = document.getElementById('view')!;
    view.innerHTML = '<div class="pg"><div id="story"></div></div>'; await Promise.resolve();
    expect(on()).toBe(true);
    view.querySelector('.pg')!.innerHTML = '<p></p>'; await Promise.resolve();
    expect(on()).toBe(false);
  });
  it('shows the Year in Money cards when animations are off', () => {
    const calm = css.slice(css.indexOf('.st-card, .st-card.on { transition: opacity .2s'));
    expect(calm.slice(0, 500)).toMatch(/\.st-in \{ opacity: 1; transform: none; \}/);
  });
  it('keeps accent-color off <html>, where every element inherits it and a new accent redraws the whole window', () => {
    for (const m of css.matchAll(/([^{}]+)\{[^{}]*accent-color:/g)) expect(m[1].trim(), m[1]).toMatch(/input|progress|meter/);
  });
});
