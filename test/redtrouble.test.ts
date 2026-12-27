// Red has one job: trouble (over budget, late, a loss, an error, deleting). What you simply spent has a quiet colour of its own.
import { readFileSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { freshApp, open, startApp, stopApp, view } from './support/app';

vi.setConfig({ testTimeout: 30000 });
const css = readFileSync('app/assets/money.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const src = ['core', 'features', 'pages', 'focus'].flatMap(d => readdirSync('app/src/' + d).filter(f => /\.tsx?$/.test(f)).map(f => readFileSync('app/src/' + d + '/' + f, 'utf8'))).join('\n');
const rule = (sel: string) => css.split('\n').map(l => l.trim()).filter(l => l.includes(sel + ' {')).join(' ');

describe('red is only for trouble', () => {
  beforeAll(startApp, 30000); afterAll(stopApp); beforeEach(freshApp);
  it('what you spent takes the theme’s quiet colour, and no theme makes it red again', () => {
    expect(css).toContain(':root { --spend: var(--muted); }');
    expect([...css.matchAll(/--spend: ([^;]+);/g)].map(m => m[1])).toEqual(['var(--muted)', '#5d7390', '#5a85d8']);      // Soft has its own slate, light and dark
    for (const sel of ['.fill', '.cc b.out', '.io-t i.out', '.chg-bar i.chg-up', '.barchart.upbad .bar']) { expect(rule(sel), sel).toContain('var(--spend)'); }
  });
  it('trouble is red in every theme', () => {
    for (const sel of ['.fill.over', '.ring.over .seg', '.io-t i.over', '.swacts .sw-del', '.barchart .bar.neg', '.cc-cell.risk', '.bpill.bad', '.tl-dot.neg']) expect(rule(sel), sel).toContain('var(--alarm)');
    for (const sel of ['.up', '.neg', '.btn.danger', '.chip.bad', '.form-err', '.fx-note.bad']) expect(rule(sel), sel).toContain('var(--alarm-t)');
    const themes = new Set([...css.matchAll(/html\[data-theme="([a-z]+)"\](?:, [^{]*)? \{[^}]*--text:/g)].map(m => m[1]));
    for (const t of themes) expect(css, t).toMatch(new RegExp('html\\[data-theme="' + t + '"\\][^{]*\\{[^}]*--alarm: '));
  });
  it('no page draws money out, or spending above usual, in it', async () => {
    expect(src).not.toMatch(/'neg'\)?\}?">\$\{e\.amount/); expect(src).not.toMatch(/Bill: 'bad'/);
    const red = () => [...view().querySelectorAll('.up, .neg')].map(e => e.textContent!.trim());
    await open('review'); expect(view().querySelectorAll('.review-row').length).toBeGreaterThan(3); expect(red()).toEqual([]);
    await open('categories'); expect(view().querySelector('.ink')!.textContent).toMatch(/^\+\$/); expect(red()).toEqual([]);
    await open('budgets'); expect(red().join()).toMatch(/\$[\d.]+ over/);
    await open('reports'); expect([...view().querySelectorAll('.kpi')].find(k => k.textContent!.trim().startsWith('Spent'))!.querySelector('.neg')).toBeNull();
  });
});
