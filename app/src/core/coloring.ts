/* Dragging one of your own colors. Every step gives every element on the page its style again, seen or not, and that took a
   computer about a third of a second on a full Overview. So while a color is being dragged, what is out of sight (cards below
   the screen, weeks scrolled away, the tables for screen readers) stands still at the size it has, and the days of the activity
   grid lie flat (a blurred shadow under each of 500 days took longer to draw than the rest of the page). Both are back the
   moment the picker closes, you touch the page, or the color rests. */
const PARTS = '#view :is(.pg > *, .w, .panel, .ag-part:not(.far), .sr-only)';
const REST = 1500, TOUCH = ['change', 'pointerdown', 'wheel', 'touchstart', 'keydown', 'scroll'];
let held: HTMLElement[] = [], flat: Element[] = [], on = false, last = 0, rest = 0;

// The box around it that scrolls sideways, if it has one: a week can be on the screen's height and still scrolled away
function away(e: HTMLElement) {
  const r = e.getBoundingClientRect(), box = e.matches('.ag-part') ? e.closest('.ag-scroll')?.getBoundingClientRect() : null;
  return r.bottom < 0 || r.top > innerHeight || r.right < (box ? box.left : 0) || r.left > (box ? box.right : innerWidth);
}
function hold() {
  const found: [HTMLElement, string][] = [];
  // all are measured before any is changed, so the page is laid out once
  document.querySelectorAll<HTMLElement>(PARTS).forEach(e => {
    if (!e.firstElementChild || found.some(([x]) => x.contains(e))) return;
    const unseen = e.matches('.sr-only');
    if (!unseen && !away(e)) return;
    const s = getComputedStyle(e), px = (k: string) => parseFloat(s.getPropertyValue(k)) || 0;
    if (/^(none|inline|contents|table)/.test(s.display)) return;
    // above the screen, a block's margins join its children's: held, it could move what you are looking at
    if (!unseen && e.getBoundingClientRect().bottom < 0 && !/grid|flex/.test(getComputedStyle(e.parentElement!).display)) return;
    const edge = s.boxSizing === 'border-box', side = (a: string, b: string) => edge ? ['padding-' + a, 'padding-' + b, 'border-' + a + '-width', 'border-' + b + '-width'].reduce((n, k) => n + px(k), 0) : 0;
    found.push([e, Math.max(0, px('width') - side('left', 'right')) + 'px ' + Math.max(0, px('height') - side('top', 'bottom')) + 'px']);
  });
  found.forEach(([e, size]) => { e.style.setProperty('contain-intrinsic-size', size); e.style.setProperty('content-visibility', 'hidden'); });
  held = found.map(([e]) => e); flat = [...document.querySelectorAll('#view .ag-grid')]; on = true;
  flat.forEach(e => e.classList.add('flat'));
  TOUCH.forEach(t => addEventListener(t, release, { capture: true, passive: true }));
  addEventListener('resize', release);
}
export function release() {
  clearTimeout(rest);
  held.forEach(e => { e.style.removeProperty('content-visibility'); e.style.removeProperty('contain-intrinsic-size'); });
  flat.forEach(e => e.classList.remove('flat'));
  held = []; flat = []; on = false;
  TOUCH.forEach(t => removeEventListener(t, release, { capture: true }));
  removeEventListener('resize', release);
}
/** Call before each change of a color. A single pick (a swatch) holds nothing: only a color well, or one step right after another. */
export function coloring() {
  const now = performance.now(), quick = now - last < 400, at = document.activeElement;
  last = now;
  if (!on && (quick || (at instanceof HTMLInputElement && at.type === 'color'))) hold();
  if (on) { clearTimeout(rest); rest = window.setTimeout(release, REST); }
}
