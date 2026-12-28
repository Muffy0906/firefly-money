import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../app/src/core/base';
import '../app/src/core/events';
import { genieFrames } from '../app/src/core/themeedit';
import { $, LSget, startApp, stopApp, until } from './support/app';

const dock = () => $<HTMLElement>('themeDock'), root = document.documentElement;
const dot = (k: string) => dock().querySelector<HTMLElement>(`[data-k="${k}"]`)!;
const gone = () => until(() => !dock(), 'switcher gone');

describe('changing the theme', () => {
  beforeAll(startApp);
  beforeEach(async () => { App.cancelTheme(); await gone(); localStorage.removeItem('money.themeCustom'); App.setTheme('light'); });
  afterAll(stopApp);

  it('shows every group in one row, outside the app, with the theme you have picked', () => {
    App.editTheme();
    expect(dock().parentElement).toBe(root);
    expect([...dock().querySelectorAll('[role=radiogroup]')].map(g => g.getAttribute('aria-label'))).toEqual(['Calm', 'Soft', 'Pastel', 'Bold', 'Glass']);
    expect([...dock().querySelectorAll('[aria-checked=true]')].map(d => d.getAttribute('aria-label'))).toEqual(['Calm light']);
    for (const g of dock().querySelectorAll('[role=radiogroup]')) expect(g.querySelectorAll('[tabindex="0"]')).toHaveLength(1);
  });
  it('moves through a group with the arrow keys, and Escape cancels', async () => {
    App.editTheme(); await Promise.resolve(); dot('light').focus();
    dot('light').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect([root.dataset.theme, document.activeElement, dot('light').getAttribute('aria-checked')]).toEqual(['dark', dot('dark'), 'false']);
    dot('dark').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect([root.dataset.theme, localStorage.getItem('moneyTheme')]).toEqual(['light', 'light']); await gone();
  });
  it('sets your own colors in the same row, and Cancel puts the old ones back', async () => {
    App.setTheme('glass'); App.themeVar('accent', '#112233'); App.editTheme(); App.themeGroup('custom');
    await until(() => dock().querySelector('.te-own input'), 'colors');
    for (const l of ['Background color', 'Accent color', 'First light color', 'Glass tint', 'Frost', 'Blur', 'Moving light']) expect(dock().querySelector(`[aria-label="${l}"]`), l).not.toBeNull();
    App.themeVar('accent', '#ff8800'); expect(LSget('themeCustom').glass.accent).toBe('#ff8800');
    App.cancelTheme(); expect(LSget('themeCustom').glass.accent).toBe('#112233'); expect(root.style.getPropertyValue('--accent')).toBe('#112233');
    await gone(); App.editTheme(); App.themeVar('accent', '#ff8800'); App.saveTheme(); expect(LSget('themeCustom').glass.accent).toBe('#ff8800');
  });
  it('leaves the time-of-day theme on when nothing was picked', async () => {
    App.autoSet('on', true); App.editTheme(); App.saveTheme(); expect(LSget('autoTheme').on).toBe(true);
    await gone(); App.editTheme(); App.tryTheme('nord'); App.saveTheme(); expect(LSget('autoTheme').on).toBe(false); expect(localStorage.getItem('moneyTheme')).toBe('nord');
  });
  it('pours the new theme out of the swatch until it fills the frame', () => {
    const f = genieFrames(400, 800, 100, 830), last = f[f.length - 1], size = (k: Keyframe) => /scale\((.+), (.+)\)/.exec(String(k.transform))!.slice(1).map(Number);
    expect(size(f[0])[0]).toBeLessThan(.05); expect(String(f[0].transform)).toContain('translate(94.0px, 818.0px)');
    expect(last.transform).toBe('translate(0.0px, 0.0px) scale(1.0000, 1.0000)');
    expect(new Set(f.map(k => String(k.clipPath).split(',').length)).size).toBe(1);
    f.reduce((a, b) => { expect(size(b)[0]).toBeGreaterThanOrEqual(size(a)[0]); return b; });
  });
});
