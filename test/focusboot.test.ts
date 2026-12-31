// Focus mode at the edges: right from the first paint when it was left on, and left alone when its pages can't be fetched
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../app/src/focus/index', () => { throw new Error('Failed to fetch dynamically imported module'); });

const root = document.documentElement;
beforeEach(() => {
  vi.resetModules(); localStorage.clear(); root.className = '';
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }));
  document.body.innerHTML = readFileSync('app/index.html', 'utf8').replace(/^[\s\S]*<body[^>]*>/, '');
  document.body.querySelectorAll('script').forEach(s => s.remove());
});

describe('Focus mode when the app opens', () => {
  const boot = async (set: Record<string, string>) => { Object.entries(set).forEach(([k, v]) => localStorage.setItem(k, v)); await import('../app/src/boot'); return ['focus-mode', 'side-mini'].filter(c => root.classList.contains(c)); };
  it('is on before anything is drawn, with its menu folded', async () => { expect(await boot({ 'money.focus': 'true' })).toEqual(['focus-mode', 'side-mini']); });
  it('remembers that you opened its menu', async () => { expect(await boot({ 'money.focus': 'true', 'money.focusSide': 'false', 'money.sideMini': 'true' })).toEqual(['focus-mode']); });
  it('leaves the usual layout and its own folded menu alone when it is off', async () => {
    expect(await boot({ 'money.focus': 'false', 'money.focusSide': 'true' })).toEqual([]);
  });
  it('keeps the usual folded menu when it is off', async () => { expect(await boot({ 'money.sideMini': 'true' })).toEqual(['side-mini']); });
  it('leaves a folded menu off a top or bottom bar, and brings it back with a side menu', async () => {
    expect(await boot({ 'money.sideMini': 'true', 'money.sidePos': '"bottom"' })).toEqual([]);
    const { applyLook } = await import('../app/src/core/themevars');
    localStorage.setItem('money.sidePos', '"right"'); applyLook(); expect(root.classList.contains('side-mini')).toBe(true);
  });
});

describe('Focus mode without a connection', () => {
  it('doesn’t turn on, and says so', async () => {
    const { App } = await import('../app/src/core/base'), { focusOn } = await import('../app/src/core/router');
    await import('../app/src/features/focus');
    const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: true }); box.dataset.focus = ''; document.body.append(box);
    await App.focusMode(true);
    expect([focusOn(), box.checked, localStorage.getItem('money.focus')]).toEqual([false, false, null]);
    expect(document.getElementById('toast')!.textContent).toContain('Couldn’t turn on Focus mode');
  });
});
