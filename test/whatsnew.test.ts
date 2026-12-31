import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../app/src/core/base';
import { appVersion } from '../app/src/features/whatsnew';
import de from '../app/src/locales/de.json';
import es from '../app/src/locales/es.json';
import fr from '../app/src/locales/fr.json';
import it_ from '../app/src/locales/it.json';
import zhCN from '../app/src/locales/zh-cn.json';
import zhTW from '../app/src/locales/zh-tw.json';
import { freshApp, startApp, stopApp, text, until } from './support/app';

describe('appVersion', () => {
  it('reads the version from a release image stamp', () => {
    expect(appVersion('v2.0.0 (c78fd51 · 2026-10-29)')).toBe('2.0.0');
    expect(appVersion('v2.1.3 (abc1234 · 2026-12-01)')).toBe('2.1.3');
    expect(appVersion('v2.2.0-beta.1 (abc1234 · 2026-12-01)')).toBe('2.2.0');
  });
  it('falls back to the newest release with notes for main and local builds', () => {
    expect(appVersion('c78fd51 · 2026-10-29')).toBe('3.0.2');
    expect(appVersion('${MONEY_VERSION}')).toBe('3.0.2');
    expect(appVersion('')).toBe('3.0.2');
  });
});

import { readFileSync } from 'node:fs';
describe('What\'s new sheet fits the phone frame', () => {
  const css = readFileSync('app/assets/money.css', 'utf8');
  it('caps every dialog to the dynamic viewport minus the safe-area insets', () => {
    const rule = css.match(/\n {2}dialog \{[^}]*\}/)![0];
    expect(rule).toContain('max-height: calc(100dvh - 48px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))');
    expect(rule).toContain('overflow-y: auto');
  });
  it('lets the What\'s new sheet inherit that cap and scroll its list, keeping the buttons in view', () => {
    const rule = css.match(/dialog\.whatsnew \{[^}]*\}/)![0];
    expect(rule).not.toContain('max-height');
    expect(css).toMatch(/\.whatsnew \.wn-list \{[^}]*overflow-y: auto/);
  });
});

describe('What\'s new in 3.0, with its pictures', () => {
  const news = () => document.getElementById('whatsNew') as HTMLDialogElement;
  const openNews = async () => { App.whatsNew(true); await until(() => news().open, 'What’s new'); await new Promise(r => setTimeout(r)); };      // (its buttons work a moment after)
  beforeAll(async () => { await startApp(); await import('../app/src/core/events'); await import('../app/src/core/login'); }, 60000);
  beforeAll(() => { document.head.insertAdjacentHTML('beforeend', '<meta name="money-version" content="v3.0.0">'); });
  afterAll(() => { document.querySelector('meta[name="money-version"]')?.remove(); });
  beforeEach(freshApp);
  afterEach(() => { news().close(); App.cancelTheme(); });
  afterAll(stopApp);

  it('tries the Soft theme on without saving it, and gives the old one back', async () => {
    App.setTheme('dark'); await openNews();
    news().querySelector<HTMLElement>('.wn-try')!.click();
    expect(news().open).toBe(false);
    expect([document.documentElement.dataset.theme, localStorage.getItem('moneyTheme')]).toEqual(['soft', 'dark']);
    expect(document.querySelector('#themeDock [aria-checked=true]')?.getAttribute('data-k')).toBe('soft');
    App.cancelTheme();
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
  it('has nothing to try or compare when Soft is on already', async () => {
    App.setTheme('soft'); await openNews();
    expect(news().querySelector('.wn-try, .wn-stage input')).toBeNull();
    expect(text(news())).toContain('You’re already using it.');
  });
  it('moves the handle with the slider', async () => {
    App.setTheme('light'); await openNews();
    const range = news().querySelector<HTMLInputElement>('.wn-stage input')!;
    range.value = '60'; range.dispatchEvent(new Event('input'));
    expect(news().querySelector<HTMLElement>('.wn-stage')!.style.getPropertyValue('--wn-cut')).toBe('0.6');
  });
  it('turns Focus mode on from its picture, and doesn’t offer it again', async () => {
    await openNews();
    [...news().querySelectorAll('button')].find(b => text(b) === 'Turn on Focus mode')!.click();
    await until(() => document.documentElement.classList.contains('focus-mode'), 'Focus mode');
    await openNews();
    expect(text(news())).not.toContain('Turn on Focus mode');
    await App.focusMode(false);
  });
  it('has every one of its texts in every language', async () => {
    App.setTheme('light'); await openNews();
    const walk = document.createTreeWalker(news(), NodeFilter.SHOW_TEXT), said: string[] = [];
    while (walk.nextNode()) if (!walk.currentNode.parentElement!.closest('[data-user-content]')) said.push(walk.currentNode.nodeValue!.trim());
    const texts = [...new Set([...said, 'You’re already using it.', 'Compare your theme with Soft'])].filter(s => /\p{L}/u.test(s)).map(s => s.replace(/\d+\.\d+\.\d+/, '{version}'));
    expect(texts.length).toBeGreaterThan(30);
    for (const words of [es, de, fr, it_, zhCN, zhTW]) expect(texts.filter(s => !(words as Record<string, string>)[s])).toEqual([]);
  });
});

describe('What\'s new in 3.0.2', () => {
  it('has every one of its texts in every language', async () => {
    await startApp();
    App.whatsNew(true);
    const d = document.getElementById('whatsNew') as HTMLDialogElement;
    await until(() => d.open, 'What’s new');
    const texts = [...d.querySelectorAll('.wn-lead, .wn-list strong, .wn-list li div span')].map(n => text(n));
    d.close();
    expect(texts.length).toBe(21);
    for (const words of [es, de, fr, it_, zhCN, zhTW]) expect(texts.filter(s => !(words as Record<string, string>)[s])).toEqual([]);
    await stopApp();
  }, 60000);
});

describe('A quiet release (3.0.2)', () => {
  const d = () => document.getElementById('whatsNew') as HTMLDialogElement;
  beforeAll(async () => { await startApp(); document.head.insertAdjacentHTML('beforeend', '<meta name="money-version" content="v3.0.2">'); window.MONEY_RETURNING = true; }, 60000);
  afterAll(async () => { document.querySelector('meta[name="money-version"]')?.remove(); window.MONEY_RETURNING = false; await stopApp(); });
  const update = (from: string) => { localStorage.setItem('money.seenVersion', JSON.stringify(from)); d().close(); App.whatsNew(); };
  const versions = () => [...d().querySelectorAll('.wn-ver')].map(n => text(n));

  it('stays closed for someone who has seen the release before it', async () => {
    update('3.0.1');
    await new Promise(r => setTimeout(r, 1200));
    expect(d().open).toBeFalsy();
    expect(localStorage.getItem('money.seenVersion')).toBe('"3.0.2"');
    App.whatsNew(true);
    await until(() => d().open, 'What’s new');
    expect([versions(), text(d()).includes('One account in Reports'), text(d()).includes('Soft, now in dark')]).toEqual([[], true, false]);
  });
  it('lists every release since the one updated from', async () => {
    update('2.8.1');
    await until(() => d().open, 'What’s new');
    expect(versions()).toEqual(['Money 3.0.2', 'Money 3.0.1', 'Money 2.9.0']);
    expect(d().querySelectorAll('.wn-tile').length).toBeGreaterThan(0);   // 3.0.0 keeps its pictures
    d().close();
    update('2.9.0');
    await until(() => d().open, 'What’s new');
    expect(versions()).toEqual(['Money 3.0.2', 'Money 3.0.1']);
  });
});
