import { afterEach, describe, expect, it, vi } from 'vitest';
import { unpick } from '../app/src/core/dom';

// A press lights the tab and starts the pill at once, before the page's data is in; the first switch glides too.
vi.mock('../app/src/features/polish', () => ({ reduceMotion: false }));

describe('pill moves on the press', () => {
  afterEach(() => { vi.useRealTimers(); });
  it('glides to the pressed tab, and unpick puts the lit tab back', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div id="view"><div class="tabs"><a class="on" aria-selected="true">One</a><a aria-selected="false">Two</a></div></div>';
    const c = document.querySelector('.tabs') as HTMLElement, [a, b] = c.querySelectorAll('a');
    const left = new Map<Element, number>([[a, 4], [b, 104]]), glides: unknown[] = [];
    Element.prototype.getBoundingClientRect = function () { return { left: left.get(this) || 0, top: 0, width: left.has(this) ? 100 : 208, height: 40 } as DOMRect; };
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get() { return 208; } });
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get() { return 40; } });
    (HTMLElement.prototype as any).getAnimations = () => [];
    (HTMLElement.prototype as any).animate = (frames: unknown) => { glides.push(frames); return {}; };
    await import('../app/src/features/pill');
    await vi.advanceTimersByTimeAsync(50);
    b.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(b.className).toBe('on');
    expect(b.getAttribute('aria-selected')).toBe('true');
    expect(glides).toHaveLength(1);
    unpick(document.getElementById('view')!);
    expect(a.className).toBe('on');
    expect(b.className).toBe('');
  });
});
