// Settings' categories: every old address leads somewhere, every setting can be found by search, and the card switches say
// what the Overview shows. On the demo's made-up data.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../app/src/core/base';
import { tileOn } from '../app/src/features/dashboard';
import { $, LSget, freshApp, open, startApp, stopApp, text, until, view } from './support/app';

vi.setConfig({ testTimeout: 30000 });
beforeAll(startApp, 30000); afterAll(stopApp); beforeEach(freshApp);
const CATS = ['look', 'menu', 'general', 'months', 'currencies', 'applepay', 'devices', 'data', 'about'];
const show = async (cat: string) => { await open('settings?s=' + cat); await until(() => view().querySelector('.set-group') && !view().querySelector('.set-group .sk'), cat); return view().querySelector('.set-group')!; };
const checked = (label: string) => view().querySelector<HTMLInputElement>('input[aria-label="' + label + '"]')!.checked;

describe('Settings’ categories', () => {
  it('lists each once, in three blocks on a phone', async () => {
    const wide = innerWidth; window.innerWidth = 393;
    try {
      await open('settings'); await until(() => view().querySelector('.set-menu'));
      expect([...view().querySelectorAll('.set-menu')].map(m => m.children.length).reduce((a, b) => a + b)).toBe([...view().querySelectorAll('.set-nav a')].length);
      expect(view().querySelectorAll('.set-menu')).toHaveLength(3); expect(view().querySelector('.set-nav .panel, .set-nav .gap')).toBeNull();
    } finally { window.innerWidth = wide; }
  });
  it('old addresses lead to where their settings went', async () => {
    for (const [was, now] of [['sync', 'data'], ['feedback', 'about'], ['months', 'months'], ['look', 'look'], ['devices', 'devices']]) expect((await show(was)).id).toBe('set-' + now);
    expect((await show('feedback')).querySelector<HTMLDetailsElement>('details[data-k="feedback"]')!.open).toBe(true);
  });
  it('every setting is found by search, in the category it is in', async () => {
    const missing: string[] = []; let seen = 0;
    for (const cat of CATS) {
      const box = (await show(cat).catch(() => null)); if (!box || box.id !== 'set-' + cat) continue;      // (Apple Pay needs a key from the server)
      const labels = [...box.querySelectorAll('.set-panel > .set-row > .set-label > div:first-child, .set-panel > .set-more > summary > span:first-child')].map(e => text(e.firstChild as Element)).filter(Boolean); seen += labels.length;
      await App.openPalette();
      for (const l of labels) {
        if (/^[A-Z]{3} · |^API$|^Chrome|^Safari|^Firefox/.test(l) || box.id === 'set-devices' && !/amounts|app|password/i.test(l)) continue;      // (one of yours: a currency, a device)
        $('palQ').value = l; App.palFilter();
        if (!/Setting|Clean up/.test(text($('palette')))) missing.push(cat + ': ' + l);
      }
      App.closePalette();
    }
    expect(missing).toEqual([]); expect(seen).toBeGreaterThan(38);
  });
});

describe('the Habits and scorecard switches', () => {
  it('say what the Overview shows, whichever place it was changed in', async () => {
    await show('menu'); expect([checked('Habits card'), checked('Money scorecard card')]).toEqual([true, false]);      // a new Overview has no scorecard yet
    App.toggleScorecard(true); expect([tileOn('scorecard'), tileOn('scDebt')]).toEqual([true, true]);
    App.dashHide('habits'); await show('menu'); expect([checked('Habits card'), checked('Money scorecard card')]).toEqual([false, true]);
    App.toggleHabits(true); expect(tileOn('habits')).toBe(true);
  });
  it('one added under Customize after switching the scorecard off comes back alone; switching it on brings back the ones you had', async () => {
    await open(''); App.toggleScorecard(true); App.dashHide('scDebt'); App.toggleScorecard(false); expect(tileOn('scorecard')).toBe(false);
    App.toggleScorecard(true); expect([tileOn('scorecard'), tileOn('scDebt')]).toEqual([true, false]);
    App.toggleScorecard(false); App.dashHide('scBills'); expect(LSget('scorecard')).toBe(true); expect([tileOn('scBills'), tileOn('scorecard')]).toEqual([true, false]);
  });
});
