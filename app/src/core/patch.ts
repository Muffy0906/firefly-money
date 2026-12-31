/* Patch: brings the page on screen to match its next drawing by changing only what differs, instead of swapping every
   node. A header, month picker, tab strip, tile or chart whose markup is the same stays the very same element (so it
   doesn't flash, restart an animation, reload an image or lose its hover and focus); one that differs has its words and
   attributes updated in place; only what has no counterpart is added or removed.
   - Parts are paired by identity when they have one (an id, a transaction, a tile), else by position and tag.
   - What the person is doing in is left alone: a focused or edited field keeps its value, an opened <details> stays
     open, a month label that is sliding keeps sliding, a map keeps its tiles. */

const KEEP_CLASS = ['msliding', 'pin', 'pilled', 'hasamt', 'enter', 'anim', 'calm', 'sizing'];       // (the last three: a page still coming in, core/turn.ts)
// Attributes the page's own code puts on an element after it is drawn (a swipe bound to a row): never taken off
const KEEP_ATTR = new Set(['data-sw', 'data-lid']);
const keyOf = (n: Node) => {
  if (n.nodeType !== 1) return '';
  const e = n as HTMLElement, d = e.dataset || {};
  if (e.tagName === 'TBODY') { const day = (e.firstElementChild as HTMLElement | null)?.dataset.day; return day ? 'D' + day : ''; }       // a day's card in a list
  return e.id ? '#' + e.id : d.gid ? 'g' + d.gid : d.w ? 'w' + d.w : d.day && e.tagName === 'TR' ? 'd' + d.day : d.id ? 'i' + d.id : '';
};
// (a placeholder never turns into what it stood for: that is a new element, which fades in)
const waits = (n: Node) => (n as Element).classList?.contains('sk');
const compatible = (a: Node, b: Node) => a.nodeType === b.nodeType && (a.nodeType !== 1 || ((a as Element).tagName === (b as Element).tagName && waits(a) === waits(b))) && keyOf(a) === keyOf(b);
const isField = (e: Element): e is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement => /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName);
// What the page can be told to leave be
const FROZEN = '.haptic-lid, .mghost, .opill, .swipe-hint, .leaflet-container, [data-nopatch]';     // (.haptic-lid: core/haptics.ts; .opill: the pill behind a tab or segment, put there by features/pill.ts; .swipe-hint: features/phone.ts)

function patchAttrs(a: Element, b: Element) {
  // its turn in the page's entrance, and the name its iPhone label finds it by (core/haptics.ts)
  const own = a instanceof HTMLElement && a.hasAttribute('style') ? ['--i', 'anchor-name'].map(k => [k, a.style.getPropertyValue(k)]).filter(([, v]) => v) : [];
  for (const n of a.getAttributeNames()) {
    if (b.hasAttribute(n) || KEEP_ATTR.has(n)) continue;
    if (n === 'class') { const keep = KEEP_CLASS.filter(c => a.classList.contains(c)); a.setAttribute('class', keep.join(' ')); if (!keep.length) a.removeAttribute('class'); continue; }
    if (n === 'open' && a.tagName === 'DETAILS') continue;          // opened by the person
    if (isField(a) && (n === 'value' || n === 'checked' || n === 'selected')) continue;
    a.removeAttribute(n);
  }
  for (const n of b.getAttributeNames()) {
    const v = b.getAttribute(n)!;
    if (a.getAttribute(n) === v) continue;
    if (n === 'class') { const keep = KEEP_CLASS.filter(c => a.classList.contains(c)); a.setAttribute('class', (v + ' ' + keep.join(' ')).trim()); continue; }
    if (n === 'open' && a.tagName === 'DETAILS') continue;
    if (isField(a) && (n === 'value' || n === 'checked')) continue;      // patchField compares with what it was first
    a.setAttribute(n, v);
  }
  for (const [k, v] of own) (a as HTMLElement).style.setProperty(k, v);
}
// A field the person is in, or has changed, keeps what they typed; an untouched one follows the new drawing
function patchField(a: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, b: Element) {
  const busy = document.activeElement === a;
  if (a instanceof HTMLInputElement) {
    if (a.type === 'checkbox' || a.type === 'radio') { if (!busy && a.checked === a.defaultChecked) a.checked = b.hasAttribute('checked'); }
    else if (!busy && a.value === a.defaultValue) a.value = b.getAttribute('value') ?? '';
    a.defaultChecked = b.hasAttribute('checked'); a.defaultValue = b.getAttribute('value') ?? a.defaultValue;
  } else if (a instanceof HTMLTextAreaElement) {
    const next = b.textContent || '';
    if (!busy && a.value === a.defaultValue) a.value = next;
    a.defaultValue = next;
  }
}

export type Marks = { added: Element[] };
function patchNode(a: Node, b: Node, marks?: Marks) {
  if (a.nodeType === 3 || a.nodeType === 8) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
  const ea = a as Element, eb = b as Element;
  if (ea.matches(FROZEN) || ea.isEqualNode(eb)) return;
  patchAttrs(ea, eb);
  if (isField(ea)) {
    patchField(ea, eb);
    if (ea instanceof HTMLSelectElement) patchChildren(ea, eb, marks);
    return;
  }
  patchChildren(ea, eb, marks);
}
export function patchChildren(live: Node, next: Node, marks?: Marks) {
  const old = [...live.childNodes], want = [...next.childNodes];
  const byKey = new Map<string, Node>();
  old.forEach(n => { const k = keyOf(n); if (k && !byKey.has(k)) byKey.set(k, n); });
  const used = new Set<Node>(), out: Node[] = [];
  let at = 0;
  const free = (n: Node) => !used.has(n) && !keyOf(n) && !(n.nodeType === 1 && (n as Element).matches(FROZEN));
  for (const [i, b] of want.entries()) {
    const k = keyOf(b);
    let a: Node | undefined;
    if (k) { a = byKey.get(k); if (a && (used.has(a) || !compatible(a, b))) a = undefined; }
    else {
      // (one that nothing still to come could take the place of is on its way out: what is behind it stays what it is)
      const going = (n: Node) => !compatible(n, b) && !want.slice(i + 1).some(w => compatible(n, w));
      while (at < old.length && (!free(old[at]) || going(old[at]))) at++;
      if (at < old.length && compatible(old[at], b)) a = old[at++];
    }
    if (a) { used.add(a); patchNode(a, b, marks); out.push(a); }
    else { out.push(b); if (marks && b.nodeType === 1) marks.added.push(b as Element); }
  }
  old.forEach((n, i) => {
    if (used.has(n)) return;
    if (n.nodeType === 1 && (n as Element).matches(FROZEN)) out.splice(i ? out.indexOf(old[i - 1]) + 1 : 0, 0, n); else live.removeChild(n);       // (it stays behind what it came after)
  });
  // put the parts in order, moving only the ones that aren't already in place
  let ref: Node | null = live.firstChild;
  for (const n of out) {
    if (n === ref) { ref = ref.nextSibling; continue; }
    live.insertBefore(n, ref);
  }
}
// The page on screen (#view's children) becomes `next` (a fragment holding the next drawing); `next` is emptied
export function patchView(view: HTMLElement, next: DocumentFragment, marks?: Marks) { patchChildren(view, next, marks); }
// What a redraw added fades in (and goes back to being plain markup once it has)
export function pinAdded(marks: Marks) {
  marks.added.forEach(n => n.classList.add('pin'));
  setTimeout(() => marks.added.forEach(n => n.classList.remove('pin')), 700);
}
// One element patched into the next drawing's counterpart (the title row, say), keeping the element itself
export function patchInto(live: Element, next: Element) { patchNode(live, next); }
