// The + button (features/fabdodge.ts): it is on the screen once, whole, and one tap on it always adds a transaction.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { freshApp, open, startApp, stopApp, view } from './support/app';

vi.setConfig({ testTimeout: 30000 });
const css = readFileSync('app/assets/money.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('the + button', () => {
  beforeAll(startApp, 30000); afterAll(stopApp); beforeEach(freshApp);
  it('takes the tap where it has stepped aside, too', async () => {
    await open(''); const fab = document.getElementById('fab')!; let taps = 0;
    const count = (e: Event) => { if ((e.target as Element).closest('#fab') && !e.defaultPrevented) taps++; };
    document.addEventListener('click', count);
    fab.hidden = false; fab.classList.add('peek'); fab.click(); fab.classList.remove('peek'); fab.click();
    document.removeEventListener('click', count);
    expect(taps).toBe(2); expect(fab.dataset.onclick).toBe('App.quickAdd()');
  });
  it('keeps the whole + in view at the edge of the screen, on phones and on desktop', () => {
    const steps = [...css.matchAll(/--out: (?:calc\()?(\d+)px[^;]*; --lip: (\d+)px; --plus: ([.\d]+)/g)].map(m => [+m[1], +m[2], +m[3]]);
    expect(steps).toHaveLength(2);
    // 56px wide and 28px (14px on a phone) from the edge: what is left on screen is the lip, and the + (26px, drawn smaller) is centred in it
    expect(steps.map(([out, lip], i) => [28, 14][i] + 56 - out - lip)).toEqual([0, 0]);
    for (const [, lip, plus] of steps) expect(lip).toBeGreaterThanOrEqual(Math.max(24, 26 * plus));
    expect(css).toContain('.fab.peek svg { translate: calc((var(--lip) - 56px) / 2) 0; scale: var(--plus); }');
  });
  it('looks again after a change of theme, which moves what is under it', async () => {
    await import('../app/src/features/fabdodge'); const fab = document.getElementById('fab')!; fab.hidden = false; fab.className = 'fab';
    vi.spyOn(fab, 'getBoundingClientRect').mockReturnValue(new DOMRect(1356, 816, 56, 56));
    let under: Element[] = []; document.elementsFromPoint = () => under;
    const still = () => new Promise(r => setTimeout(r, 950));
    await still(); expect(fab.classList.contains('peek')).toBe(false);
    under = [document.createElement('button')]; document.documentElement.dataset.theme = 'midnight';
    await still(); expect(fab.classList.contains('peek')).toBe(true);
    under = []; document.documentElement.dataset.theme = 'soft';
    await still(); expect(fab.classList.contains('peek')).toBe(false);
  });
  it('is the only + on a phone: a page’s own button beside the title says New, and does what the page’s full button does', async () => {
    for (const [page, name] of [['bills', 'New bill'], ['budgets', 'New budget'], ['piggy', 'New piggy bank'], ['categories', 'New category'], ['rules', 'New rule'], ['accounts', 'New account']]) {
      await open(page);
      const add = view().querySelector('.head-tools .add')!;
      expect(add.textContent, page).toBe('New'); expect(add.getAttribute('aria-label'), page).toBe(name); expect(add.querySelector('svg'), page).toBeNull();
      expect(view().querySelectorAll('.head .actions [data-add]'), page).toHaveLength(1);
    }
  });
});
