// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, describe, it, expect } from 'vitest';
import { FOLDED, HUBS, NAV, NAV_GROUPS, hubOf, hubTabs, navItem, tabPages } from '../app/src/core/dom';

const top = NAV_GROUPS.flatMap(g => g[1]);

describe('Sidebar hubs', () => {
  it('has nine menu items plus Settings', () => {
    expect(top.length).toBe(9);
  });
  it('keeps every page reachable: a menu item, or a tab of one', () => {
    const tabs = Object.values(HUBS).flat().map(([r]) => r);
    for (const [r] of NAV) if (r !== 'settings') expect([...top, ...tabs]).toContain(r);
  });
  it('every menu item is a page, and a hub opens on its first tab', () => {
    for (const r of top) expect(NAV.some(n => n[0] === r)).toBe(true);
    for (const [h, tabs] of Object.entries(HUBS)) { expect(tabs[0][0]).toBe(h); expect(top).toContain(h); }
  });
  it('lights the hub menu item for each of its pages', () => {
    expect(hubOf('piggy')).toBe('budgets');
    expect(hubOf('loans')).toBe('forecast');
    expect(hubOf('year')).toBe('reports');
    expect(hubOf('rules')).toBe('categories');
    expect(hubOf('review')).toBe('review');
    expect(hubOf('account')).toBe('accounts');
  });
  it('draws tabs on a hub page, none elsewhere', () => {
    expect(String(hubTabs('piggy'))).toMatch(/<a href="#\/piggy" role="tab" class="on" aria-selected="true">Piggy banks<\/a>/);
    expect(String(hubTabs('piggy'))).toMatch(/href="#\/budgets" role="tab" class=""/);
    expect(String(hubTabs('transactions'))).toBe('');
  });
  it('gives a page one name: in the menu, the phone bar, its tabs, the search and its title', () => {
    for (const [r, name] of NAV) {
      expect(navItem(r)[1]).toBe(name); const tabs = HUBS[hubOf(r)]; if (tabs) expect(tabs.find(t => t[0] === r)![1]).toBe(name);
      const page = readFileSync('app/src/pages/' + (r === 'scorecard' ? 'scorecard.tsx' : (r || 'overview') + '.ts'), 'utf8');
      expect(page, name).toMatch(new RegExp("head\\((scope \\|\\| )?'" + name + "'"));
    }
  });
});

describe('Pages that became part of another one', () => {
  afterEach(() => localStorage.clear());
  it('are no pages of their own any more, and each leads to one', () => {
    const pages = NAV.map(n => n[0]);
    for (const [was, now] of Object.entries(FOLDED)) { expect(pages, was).not.toContain(was); expect(pages, was).toContain(now); }
  });
  it('leave a tab picked for one on the phone with the page it went to', () => {
    const tabs = (...v: string[]) => { localStorage.setItem('money.tabs', JSON.stringify(v)); return tabPages(); };
    expect(tabs('', 'recap', 'map')).toEqual(['', 'reports', 'transactions']);
    expect(tabs('unusual', 'review', 'bills')).toEqual(['review', 'bills', '']);      // both are To do now, so the first usual tab fills up
    expect(tabs('ask', 'recurring', 'accounts')).toEqual(['', 'bills', 'accounts']);
    expect(tabs('nope', 'budgets', 'reports')).toEqual(['budgets', 'reports', '']);
    localStorage.setItem('money.tabs', '"broken"');
    expect(tabPages()).toEqual(['', 'transactions', 'budgets']);
  });
});
