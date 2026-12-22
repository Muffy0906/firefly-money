import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { snapshot } from '../app/src/core/morph';

// What a redraw compares: an amount only rolls from what the same row said before
describe('which amount is which, across two drawings', () => {
  let root: HTMLElement;
  const row = (id: string, amount: string) => `<div data-id="${id}"><span class="num">${amount}</span></div>`;
  beforeEach(() => { vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 20, width: 50, height: 20 } as DOMRect);      // on screen
    document.body.innerHTML = `<div id="view"><section><h2>Which category?</h2><div>${row('ask:a', '$42.40')}${row('ask:b', '$92.00')}${row('ask:c', '$18.75')}</div></section></div>`; root = document.getElementById('view')!; });
  afterEach(() => { vi.restoreAllMocks(); });
  it('knows a row by its id, not by its place in the list', () => {
    const before = snapshot(root).nums; expect([...before.values()]).toEqual(['$42.40', '$92.00', '$18.75']);
    root.querySelector('[data-id="ask:a"]')!.remove();
    const after = snapshot(root).nums; expect(after.size).toBe(2);
    after.forEach((amount, key) => expect(before.get(key)).toBe(amount));
  });
});
