/* ---------- Suggestions under a text box, in the theme's colours ----------
   A box with list="…" would get the browser's own drop down, which can't be styled. When the box is first entered the
   attribute moves to data-list and this list is shown instead: same <datalist>, narrowed by what's typed. */
export {};
let shown: { input: HTMLInputElement, box: HTMLElement, at: number } | null = null, picking = false, seq = 0;

const boxOf = (t: EventTarget | null) => t instanceof HTMLInputElement && (t.hasAttribute('list') || t.dataset.list) ? t : null;

function close() {
  if (!shown) return;
  const { input, box } = shown; shown = null;
  box.remove();
  input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); input.removeAttribute('aria-controls');
}
// all: everything on offer, as when a box that already holds a value is clicked
function show(input: HTMLInputElement, all = false) {
  const q = all ? '' : input.value.trim().toLowerCase();
  const values = [...(document.getElementById(input.dataset.list!)?.querySelectorAll('option') ?? [])].map(o => o.value)
    .filter(v => v.toLowerCase().includes(q) && v.toLowerCase() !== q);
  if (!values.length || input.disabled || input.readOnly) return close();
  if (shown && shown.input !== input) close();
  let box = shown?.box;
  if (!box) {
    box = document.createElement('div');
    box.className = 'suggest'; box.id = 'suggest-' + ++seq;
    box.setAttribute('role', 'listbox'); box.setAttribute('data-user-content', '');
    box.popover = 'manual';
    box.addEventListener('mousedown', e => e.preventDefault());      // the cursor stays in the box
    // Inside a dialog everything outside it is out of reach, so the list goes in with the box
    (input.closest('dialog') || document.body).append(box);
    input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'true'); input.setAttribute('aria-controls', box.id);
  }
  box.replaceChildren(...values.map((v, k) => {
    const row = document.createElement('button');
    row.type = 'button'; row.tabIndex = -1; row.id = box.id + '-' + k; row.textContent = v;
    row.setAttribute('role', 'option'); row.setAttribute('aria-selected', 'false');
    row.addEventListener('click', e => { e.stopPropagation(); take(v); });
    return row;
  }));
  shown = { input, box, at: -1 };
  input.removeAttribute('aria-activedescendant');
  box.showPopover?.(); box.scrollTop = 0;
  place();
}
// Under the box, or over it when there's more room there (a phone's keyboard, the bar of bulk edits)
function place() {
  if (!shown) return;
  const { input, box } = shown;
  if (!input.isConnected || !input.getClientRects().length) return close();
  const r = input.getBoundingClientRect(), view = window.visualViewport, top = view?.offsetTop ?? 0, bottom = top + (view?.height ?? innerHeight);
  box.style.maxHeight = '';
  const want = Math.min(box.scrollHeight + 2, 264), below = bottom - r.bottom - 12, above = r.top - top - 12, up = below < want && above > below;
  const h = Math.max(80, Math.min(want, up ? above : below)), w = Math.min(Math.max(r.width, 200), innerWidth - 16);
  box.style.width = w + 'px'; box.style.maxHeight = h + 'px';
  box.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + 'px';
  box.style.top = (up ? r.top - 4 - h : r.bottom + 4) + 'px';
}
function mark(at: number) {
  if (!shown) return;
  shown.at = at;
  [...shown.box.children].forEach((row, k) => { row.setAttribute('aria-selected', String(k === at)); if (k === at) row.scrollIntoView({ block: 'nearest' }); });
  if (at < 0) shown.input.removeAttribute('aria-activedescendant'); else shown.input.setAttribute('aria-activedescendant', shown.box.id + '-' + at);
}
function take(value: string) {
  if (!shown) return;
  const { input } = shown;
  close();
  input.value = value; input.focus();
  picking = true;      // the handlers on the box hear of it as if it had been typed, without the list coming back
  input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true }));
  picking = false;
}

document.addEventListener('focusin', e => {
  const input = boxOf(e.target);
  if (shown && shown.input !== e.target) close();
  if (!input?.hasAttribute('list')) return;
  input.dataset.list = input.getAttribute('list')!; input.removeAttribute('list'); input.autocomplete = 'off';
});
document.addEventListener('focusout', e => { if (shown?.input === e.target) close(); });
document.addEventListener('click', e => { const input = boxOf(e.target); if (input && shown?.input !== input) show(input, true); });
document.addEventListener('input', e => { const input = boxOf(e.target); if (input && !picking && input === document.activeElement) show(input); });
// Before anything else hears the key: Esc closes the list and not the form, Enter takes the marked row and doesn't save
window.addEventListener('keydown', e => {
  const input = boxOf(e.target);
  if (!input || e.isComposing) return;
  if (!shown) {
    if (e.key !== 'ArrowDown') return;
    show(input, true);
  } else {
    const n = shown.box.children.length, { at } = shown;
    if (e.key === 'ArrowDown') mark(at + 1 < n ? at + 1 : -1);
    else if (e.key === 'ArrowUp') mark(at < 0 ? n - 1 : at - 1);
    else if (e.key === 'Enter' && at >= 0) take(shown.box.children[at].textContent!);
    else if (e.key === 'Escape') close();
    else { if (e.key === 'Enter') close(); return; }
  }
  e.preventDefault(); e.stopImmediatePropagation();
}, true);
window.addEventListener('scroll', e => { if (shown && e.target !== shown.box) place(); }, true);
window.addEventListener('resize', place);
window.visualViewport?.addEventListener('resize', place);
window.addEventListener('hashchange', close);
