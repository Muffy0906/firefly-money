import { beforeAll, describe, expect, it, vi } from 'vitest';

// Right-click opens the app's menu for what's under the pointer; text fields keep the browser's.
const open = (sel: string, init: MouseEventInit = {}) => {
  const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, ...init });
  document.querySelector(sel)!.dispatchEvent(e);
  return e.defaultPrevented;
};
const labels = () => [...document.querySelectorAll('.ctxmenu button')].map(b => b.textContent);

describe('context menu', () => {
  let close: () => void;
  beforeAll(async () => {
    document.body.innerHTML = '<div id="app"><main id="view"><a id="bud" href="#/transactions?budget=7">Sample budget</a><a id="other" href="#/reports">Reports</a><p id="empty">Nothing</p><input id="field"></main></div>';
    close = (await import('../app/src/features/contextmenu')).closeMenu;
  });
  it('offers what belongs to the thing clicked', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1e6);
    expect(open('#bud')).toBe(true);
    expect(labels()).toEqual(['Show transactions', 'Add transaction', 'Edit', 'Copy “Sample budget”', 'Delete']);
    close();
    open('#other');
    expect(labels()).toEqual(['Open', 'Open in new tab', 'Copy link', 'Copy “Reports”']);
    close();
    open('#view');      // empty space never borrows the first link on the page
    expect(labels()).toContain('Add transaction');
    expect(labels()).not.toContain('Edit');
    close();
  });
  it('leaves the browser menu for text fields and Shift + right-click', () => {
    expect(open('#field')).toBe(false);
    expect(open('#empty', { shiftKey: true, button: 2 })).toBe(false);
    expect(labels()).toEqual([]);
  });
});
