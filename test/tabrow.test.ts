// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { head, viewBtn, viewSwitch } from '../app/src/core/dom';
import { html } from '../app/src/core/html';

const css = readFileSync('app/assets/money.css', 'utf8');
const router = readFileSync('app/src/core/router.ts', 'utf8');
const bills = readFileSync('app/src/pages/bills.ts', 'utf8');

describe('the tab strip and a page’s view switch', () => {
  afterEach(() => { location.hash = ''; });
  const page = (hash: string, actions = html``) => { location.hash = hash; const d = document.createElement('div'); d.innerHTML = String(head('Title', '', actions)); return d; };
  it('a hub page has its tabs under the title row, a page that stands alone has none', () => {
    expect([...page('#/piggy').querySelectorAll('.head + .tabs a')].map(a => a.textContent)).toEqual(['Budgets', 'Piggy banks']);
    expect(page('#/bills').querySelector('.tabs')).toBeNull();
  });
  it('the switch says what it is and which view is on', () => {
    const d = page('#/bills', viewSwitch('View', html`${viewBtn(true, 'viewlist', 'List', html``)}${viewBtn(false, 'viewcal', 'Calendar', html``)}`));
    const sw = d.querySelector('.head .actions > .vsw')!;
    expect([sw.getAttribute('role'), sw.getAttribute('aria-label')]).toEqual(['group', 'View']);
    expect([...sw.querySelectorAll('button')].map(b => [b.getAttribute('aria-label'), b.title, b.getAttribute('aria-pressed')])).toEqual([['List', 'List', 'true'], ['Calendar', 'Calendar', 'false']]);
  });
  it('Bills keeps List and Calendar among its title row’s buttons, as tall as they are and with 44px to tap on phones', () => {
    expect(bills).toMatch(/head\('Bills',[^;]*\$\{monthNav\(true, undefined, true\)\}\$\{sw\}<button class="btn primary"/);
    expect(css).toMatch(/\.head \.actions > \.vsw \{[^}]*height: var\(--ctl\); \}/);
    expect(css).toMatch(/\.vsw button::after \{ content: ""; position: absolute; inset: -4px 0; \}/);
    expect(css).toMatch(/max-width: 600px\) \{ \.vsw button \{ min-width: 44px; \}/);
  });
  it('the tab strip does not animate in again, and is carried between the pages of a hub', () => {
    expect(css).toContain('#view > .pg.enter > :not(.tabs) { animation: fadeUp');
    expect(router).toContain("':scope > .pg > .tabs'");
    expect(router).toContain("filter(a => !a.matches('.opill'))");
  });
});
