import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buzz } from '../app/src/core/haptics';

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

// Since iOS 26.5 only the finger's own tap on a switch's label ticks: a press puts that label over what is pressed
describe('a tap on iPhone', () => {
  const press = (t: Element) => {
    const e = new Event('touchstart', { bubbles: true }); Object.assign(e, { touches: [{}] }); t.dispatchEvent(e);
    return document.querySelector<HTMLLabelElement>('.haptic-lid');
  };
  // The browser's click lands on the label; says whether its switch flipped
  const tap = (t: Element) => {
    const lid = press(t)!, flip = lid.querySelector('input')!, was = flip.checked;
    lid.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    return flip.checked !== was;
  };
  beforeEach(iPhone);
  it('is felt when the button asks for it, and presses the button once', () => {
    document.body.innerHTML = '<button type="button"><b>Save</b></button>';
    const b = document.querySelector('button')!, seen: EventTarget[] = [];
    b.addEventListener('click', e => { seen.push(e.target!); buzz(); });
    expect(tap(b.firstElementChild!)).toBe(true);
    expect(seen).toEqual([b.firstElementChild]);
  });
  it('presses a button that asks for nothing without a tick', () => {
    document.body.innerHTML = '<button type="button">Sort</button>';
    const b = document.querySelector('button')!, on = vi.fn(); b.addEventListener('click', on);
    expect(tap(b)).toBe(false);
    expect(on).toHaveBeenCalledTimes(1);
  });
  it('is felt on the bottom bar and tabs', () => {
    document.body.innerHTML = '<nav class="tabbar"><span class="half"><a href="#/x"><span>X</span></a></span></nav><div class="tabs"><button type="button">Y</button></div>';
    expect(tap(document.querySelector('a span')!)).toBe(true);
    now += 1000; vi.spyOn(Date, 'now').mockReturnValue(now);
    expect(tap(document.querySelector('.tabs button')!)).toBe(true);
  });
  it('flips a checkbox once, on its own or in its label', () => {
    document.body.innerHTML = '<div><input type="checkbox"></div><label><input type="checkbox"> Paid</label>';
    for (const c of document.querySelectorAll('input')) {
      now += 1000; vi.spyOn(Date, 'now').mockReturnValue(now);
      expect(tap(c)).toBe(true);
      expect(c.checked).toBe(true);
    }
  });
  it('sends a form once, and is felt as you press Save', () => {
    document.body.innerHTML = '<form data-haptic="saved"><button type="submit">Save</button></form>';
    const f = document.querySelector('form')!, sent = vi.fn((e: Event) => e.preventDefault()); f.addEventListener('submit', sent);
    expect(tap(document.querySelector('button')!)).toBe(true);
    expect(sent).toHaveBeenCalledTimes(1);
    expect([...new FormData(f)]).toEqual([]);
  });
  it('covers nothing with Haptics off, except the switch that turns them on', () => {
    localStorage.setItem('money.haptics', 'false');
    document.body.innerHTML = '<button type="button">A</button><div><input type="checkbox" data-haptic-switch></div>';
    expect(press(document.querySelector('button')!)).toBeNull();
    expect(press(document.querySelector('input')!)).not.toBeNull();
  });
});
