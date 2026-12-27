import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buzz, hapticLids } from '../app/src/core/haptics';

const nav = navigator as unknown as { vibrate?: unknown };
let now = 1e6;
beforeEach(() => { localStorage.clear(); now += 1000; vi.spyOn(Date, 'now').mockReturnValue(now); });
afterEach(() => { vi.restoreAllMocks(); delete nav.vibrate; delete (navigator as { playHaptics?: unknown }).playHaptics; document.body.innerHTML = ''; });
const iPhone = () => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)');

describe('buzz', () => {
  it('vibrates where the browser can (Android)', () => {
    const vibrate = vi.fn(); nav.vibrate = vibrate;
    buzz([12, 80, 12]);
    expect(vibrate).toHaveBeenCalledWith([12, 80, 12]);
  });
  it('flips a hidden switch where it can’t (iPhone up to iOS 26.4), and leaves nothing behind', () => {
    iPhone();
    const click = vi.spyOn(HTMLElement.prototype, 'click');
    buzz();
    expect(click).toHaveBeenCalledTimes(1);
    expect((click.mock.contexts[0] as Element).querySelector('input')!.hasAttribute('switch')).toBe(true);
    expect(document.querySelector('input[switch]')).toBeNull();
  });
  it('does nothing on a computer, until its browser has the Web Haptics API', () => {
    const click = vi.spyOn(HTMLElement.prototype, 'click');
    buzz();
    expect(click).not.toHaveBeenCalled();
    now += 1000; vi.spyOn(Date, 'now').mockReturnValue(now);
    const play = vi.fn(); (navigator as { playHaptics?: unknown }).playHaptics = play;
    buzz();
    expect(play).toHaveBeenCalledWith('tick');
  });
  it('stays still when Haptics is off in Settings', () => {
    const vibrate = vi.fn(); nav.vibrate = vibrate;
    localStorage.setItem('money.haptics', 'false');
    buzz();
    expect(vibrate).not.toHaveBeenCalled();
  });
  it('taps once when one action asks twice', () => {
    const vibrate = vi.fn(); nav.vibrate = vibrate;
    buzz(); buzz();
    expect(vibrate).toHaveBeenCalledTimes(1);
  });
  it('taps on every form submit and checkbox change', () => {
    const vibrate = vi.fn(); nav.vibrate = vibrate;
    const f = document.createElement('form'); document.body.appendChild(f);
    f.dispatchEvent(new Event('submit', { bubbles: true }));
    now += 1000; vi.spyOn(Date, 'now').mockReturnValue(now);
    const c = document.createElement('input'); c.type = 'checkbox'; f.appendChild(c);
    c.dispatchEvent(new Event('change', { bubbles: true }));
    expect(vibrate).toHaveBeenCalledTimes(2);
    f.remove();
  });
  it('leaves a form that taps on its own save alone', () => {
    const vibrate = vi.fn(); nav.vibrate = vibrate;
    const f = document.createElement('form'); f.dataset.haptic = 'saved'; document.body.appendChild(f);
    f.dispatchEvent(new Event('submit', { bubbles: true }));
    expect(vibrate).not.toHaveBeenCalled();
    f.remove();
  });
});

// Since iOS 26.5 only the finger's own tap on a switch's label ticks, and the label has to be there before the finger is
describe('a tap on iPhone', () => {
  const lidOf = (t: Element) => (t.matches('input') ? t.nextElementSibling : t.querySelector(':scope > .haptic-lid')) as HTMLLabelElement | null;
  // The browser's click lands on the label; says whether its switch flipped
  const tap = (t: Element) => {
    now += 1000; vi.spyOn(Date, 'now').mockReturnValue(now);
    const lid = lidOf(t)!, flip = lid.querySelector('input')!, was = flip.checked;
    lid.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    return flip.checked !== was;
  };
  const draw = (h: string) => { document.body.innerHTML = h; hapticLids(); };
  const one = (q: string) => document.querySelector<HTMLElement>(q)!;
  beforeEach(() => { iPhone(); vi.stubGlobal('CSS', { supports: () => true }); });
  afterEach(() => vi.unstubAllGlobals());
  it('is felt when the button asks for it, and presses the button once', () => {
    draw('<button type="button" class="btn">Save</button>');
    const b = one('button'), seen: EventTarget[] = [];
    b.addEventListener('click', e => { seen.push(e.target!); buzz(); });
    expect(tap(b)).toBe(true);
    expect(seen).toEqual([b]);
    expect(tap(b)).toBe(true);          // (and again: it has a new label)
    expect(b.querySelectorAll('.haptic-lid')).toHaveLength(1);
  });
  it('presses a button that asks for nothing without a tick', () => {
    draw('<button type="button" class="btn">Sort</button>');
    const on = vi.fn(); one('button').addEventListener('click', on);
    expect(tap(one('button'))).toBe(false);
    expect(on).toHaveBeenCalledTimes(1);
  });
  it('leaves a disabled button alone', () => {
    draw('<button type="button" class="btn" disabled>Next</button>');
    const on = vi.fn(); one('button').addEventListener('click', on);
    expect(tap(one('button'))).toBe(false);
    expect(on).not.toHaveBeenCalled();
  });
  it('is felt on the bottom bar and tabs', () => {
    draw('<nav class="tabbar"><span class="half"><a href="#/x"><span>X</span></a></span></nav><div class="tabs"><button type="button">Y</button></div>');
    expect(tap(one('a'))).toBe(true);
    expect(tap(one('.tabs button'))).toBe(true);
  });
  it('flips a switch once', () => {
    draw('<div><input type="checkbox" class="switch"></div>');
    const c = one('input') as HTMLInputElement, on = vi.fn(); c.addEventListener('change', on);
    expect(tap(c)).toBe(true);
    expect(c.checked).toBe(true);
    expect(on).toHaveBeenCalledTimes(1);
  });
  it('covers what is drawn later, and a button whose words changed, once', async () => {
    draw('<button type="button" class="btn">A</button>');
    one('button').textContent = 'B'; document.body.insertAdjacentHTML('beforeend', '<div class="seg"><button type="button">C</button></div>');
    await new Promise(r => setTimeout(r));
    expect(document.querySelectorAll('button > .haptic-lid')).toHaveLength(2);
    hapticLids();
    expect(document.querySelectorAll('.haptic-lid')).toHaveLength(2);
  });
  it('covers nothing with Haptics off, except the switch that turns them on', () => {
    draw('<button type="button" class="btn">A</button><div><input type="checkbox" class="switch" data-haptic-switch></div>');
    expect(document.querySelectorAll('.haptic-lid')).toHaveLength(2);
    localStorage.setItem('money.haptics', 'false'); hapticLids();
    expect(lidOf(one('button'))).toBeNull();
    expect(lidOf(one('input'))).not.toBeNull();
  });
  it('covers nothing anywhere else', () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Macintosh)');
    draw('<button type="button" class="btn">A</button>');
    expect(document.querySelector('.haptic-lid')).toBeNull();
  });
});
