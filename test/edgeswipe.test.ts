// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from 'vitest';

const touch = (target: Element, type: string, x: number, y = 300) => {
  const e = new Event(type, { bubbles: true, cancelable: true }), p = [{ clientX: x, clientY: y }];
  Object.assign(e, { touches: type === 'touchend' ? [] : p, changedTouches: p });
  target.dispatchEvent(e); return e;
};

describe('left edge swipe on iPhone', () => {
  let button: HTMLButtonElement, clicks = 0;
  beforeAll(async () => {
    vi.stubGlobal('navigator', { userAgent: 'iPhone', maxTouchPoints: 5 });
    document.body.innerHTML = '<div id="app"></div><div id="palette" hidden></div><div id="ptr"></div><div id="drawer"></div><button></button>';
    await import('../app/src/features/gestures');
    button = document.querySelector('button')!; button.onclick = () => clicks++;
  });
  it('takes a touch that starts at the edge, and leaves the rest alone', () => {
    expect(touch(button, 'touchstart', 8).defaultPrevented).toBe(true);
    expect(touch(button, 'touchstart', 60).defaultPrevented).toBe(false);
  });
  it('still clicks a tap there, but not a slide', () => {
    clicks = 0;
    touch(button, 'touchstart', 8); touch(button, 'touchend', 9); expect(clicks).toBe(1);
    touch(button, 'touchstart', 8); touch(button, 'touchend', 150); expect(clicks).toBe(1);
  });
});
