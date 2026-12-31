// @vitest-environment jsdom
import { expect, test } from 'vitest';
import { ownScroll } from '../app/src/core/pagescroll';

test('a drag inside a drop down or a scrolling list is not a pull to refresh', () => {
  document.body.innerHTML = '<div id="view"><div class="pg"><p id="plain">Text</p><select><option id="opt">Tea</option></select>'
    + '<div id="list" style="overflow-y: auto"><p id="row">Row</p></div></div></div>';
  const at = (id: string) => ownScroll(document.getElementById(id)!);
  const list = document.getElementById('list')!;
  Object.defineProperties(list, { scrollHeight: { value: 500 }, clientHeight: { value: 100 } });
  expect([at('plain'), at('opt'), at('row')]).toEqual([false, true, true]);
});
