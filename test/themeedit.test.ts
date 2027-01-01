import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../app/src/core/base';
import { release } from '../app/src/core/coloring';
import '../app/src/core/events';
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
  it('frames the app with a layer of its own, and leaves nothing behind', async () => {
    App.editTheme(); const style = document.body.style;
    expect($('themeRim').parentElement).toBe(root); await until(() => style.height.includes('100% - var(--te-x) - var(--te-d)'), 'app in its frame'); expect(style.transform).toContain('scale(');
    // a variable on <html> restyles every element, which made opening the switcher stutter on phones
    expect(root.getAttribute('style') || '').not.toContain('--te-');
    App.cancelTheme(); await gone(); expect($('themeRim')).toBeNull(); expect([style.height, style.transform]).toEqual(['', '']);
  });
  it('shows tips above the switcher, outside the shrunken app', async () => {
    App.editTheme(); expect($('tip').parentElement).toBe(root);
    App.cancelTheme(); await gone(); expect($('tip').parentElement).toBe(document.body);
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
  it('while a color is dragged, what is out of sight stands still, and comes back on the next touch', () => {
    const view = $('view'), was = view.innerHTML, box = (top: number) => ({ top, bottom: top + 100, left: 0, right: 100, width: 100, height: 100 }) as DOMRect;
    view.innerHTML = '<div class="pg"><section class="panel" id="seen"><i></i></section><section class="panel" id="below"><i></i></section></div><div class="ag-grid"></div>';
    $('seen').getBoundingClientRect = () => box(10); $('below').getBoundingClientRect = () => box(innerHeight + 50); view.querySelector('.pg')!.getBoundingClientRect = () => box(0);
    const still = () => ['seen', 'below'].filter(id => $(id).style.getPropertyValue('content-visibility') === 'hidden'), flat = () => !!view.querySelector('.ag-grid.flat');
    release(); for (const c of ['#112233', '#112234']) App.themeVar('accent', c);
    expect([still(), flat()]).toEqual([['below'], true]);
    window.dispatchEvent(new Event('pointerdown')); expect([still(), flat(), $('below').getAttribute('style')]).toEqual([[], false, '']);
    view.innerHTML = was;
  });
  it('leaves the time-of-day theme on when nothing was picked', async () => {
    App.autoSet('on', true); App.editTheme(); App.saveTheme(); expect(LSget('autoTheme').on).toBe(true);
    await gone(); App.editTheme(); App.tryTheme('nord'); App.saveTheme(); expect(LSget('autoTheme').on).toBe(false); expect(localStorage.getItem('moneyTheme')).toBe('nord');
  });
});
