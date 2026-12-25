/* ================= Context menu =================
   Right-click (or touch and hold) opens the app's own menu in place of the browser's, with actions for whatever is
   under the pointer. Text fields keep the browser's menu (paste, spelling), and Shift + right-click always gives it. */
import { html, htmlList } from '../core/html';
import { App, S, el } from '../core/base';
import { toast } from '../core/dom';
import { buzz } from '../core/haptics';
import { LS } from '../core/helpers';
import { isAsset, isCard, isLiab } from '../core/lists';
import { still } from '../core/motion';

type Item = { label: string, run: () => unknown, danger?: boolean };
type Groups = Item[][];

const NATIVE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), dialog';
// Where holding a finger already means something: panning the map, moving a tile, scrubbing a chart
const NO_HOLD = NATIVE + ', .leaflet-container, #dash.editing, .grip, .rsz, .story, .grab, svg.lines, .nw-scrub, .ctx';

const item = (label: string, run: () => unknown, danger = false): Item => ({ label, run, ...(danger ? { danger } : {}) });
const go = (hash: string) => () => { location.hash = hash; };

async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); return toast('Copied'); } catch (e) { /* not a secure page: the old way */ }
  const ta = document.createElement('textarea');
  ta.value = text; ta.readOnly = true; ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  document.body.appendChild(ta); ta.select();
  const ok = document.execCommand('copy');
  ta.remove(); toast(ok ? 'Copied' : 'Couldn’t copy');
}

// The first link or handler in `box` that matches: an id in its address or in the App call it makes
function ref(box: Element, re: RegExp): string {
  for (const n of [box, ...box.querySelectorAll('a[href], [data-onclick]')]) {
    const m = re.exec(n.getAttribute('href') || '') || re.exec(n.getAttribute('data-onclick') || '');
    if (m) return decodeURIComponent(m[1]);
  }
  return '';
}

function txItems(box: HTMLElement, gid: string): Groups {
  const meta = S.txMeta[gid], row = box.closest<HTMLElement>('tr[data-gid]');
  const first: Item[] = [item('Open', () => App.editTx(gid))], rest: Groups = [];
  if (meta) {
    const g = meta.g, sp = g.splits.length === 1 ? g.splits[0] : null;
    if (sp && g.type === 'withdrawal') first.push(item('Again', () => App.againTx(gid)));
    const cat = row?.querySelector<HTMLElement>('.inl[data-k="category"]'), bud = row?.querySelector<HTMLElement>('.inl[data-k="budget"]');
    if (cat) first.push(item('Change category', () => App.pick(cat)));
    if (bud && g.type === 'withdrawal') first.push(item('Change budget', () => App.pick(bud)));
    const other = sp && (g.type === 'withdrawal' ? sp.destination_id : g.type === 'deposit' ? sp.source_id : '');
    if (other && other !== meta.accountId) first.push(item(g.type === 'deposit' ? 'Open income source' : 'Open payee', go('#/account/' + other)));
    const tick = row?.querySelector<HTMLInputElement>('input[data-sel]');
    if (tick) first.push(item(tick.checked ? 'Unselect' : 'Select', () => { tick.checked = !tick.checked; App.selChanged(); }));
    first.push(item('Copy amount', () => copy(String(Math.abs(g.cur ? g.nativeTotal || 0 : g.total).toFixed(2)))));
    rest.push([item('Delete', () => App.softDeleteTx([gid]), true)]);
  }
  return [first, ...rest];
}

function accountItems(id: string): Groups {
  const a = S.lists?.byId[id];
  const first: Item[] = [item('Open', go('#/account/' + id))];
  if (!a) return [first];
  const own = isAsset(a) || isLiab(a), kind = isCard(a) ? 'card' : isLiab(a) ? 'liability' : a.type;
  if (own) first.push(item('Add transaction', () => App.newTxFor(id)));
  if (isCard(a) && a.balance < 0) first.push(item('Record payment', () => App.cardPay(id)));
  if (own) first.push(item('Reconcile', go('#/reconcile/' + id)));
  first.push(item('Edit', () => App.accountForm(id, kind)));
  return [first, [item('Delete', () => App.deleteAccount(id), true)]];
}

// The thing a row, chip or card stands for: a transaction, an account, a budget…
function thingItems(t: Element): Groups {
  const row = t.closest<HTMLElement>('tr, .row, .cat, .td-row, .td-tx, .review-row, .chip, .part-wrap, summary, a, button');
  const box = row || t as HTMLElement, near = t.closest('a[href], [data-onclick]');
  // Only a row is searched inside: around empty space, the whole page's links are not "what was clicked"
  const find = (re: RegExp) => (near && ref(near, re)) || (row ? ref(row, re) : '');

  const gid = box.closest<HTMLElement>('tr[data-gid]')?.dataset.gid || find(/App\.editTx\('([^']+)'\)/);
  if (gid) return txItems(box, gid);

  let id = find(/#\/account\/(\d+)/);
  if (id) return accountItems(id);

  const listed = (label: string, key: string, v: string, edit: () => unknown, del: () => unknown): Groups =>
    [[item(label, go('#/transactions?' + key + '=' + encodeURIComponent(v))), item('Edit', edit)], [item('Delete', del, true)]];
  if ((id = find(/[?&]budget=(\d+)/))) return listed('Show transactions', 'budget', id, () => App.budgetForm(id), () => App.deleteThing('budgets', id, 'budget'));
  if ((id = find(/[?&]category=(\d+)/))) return listed('Show transactions', 'category', id, () => App.categoryForm(id), () => App.deleteThing('categories', id, 'category'));
  if ((id = find(/[?&]tag=(\d+)/))) return [[item('Show transactions', go('#/transactions?tag=' + id))], [item('Delete tag', () => App.deleteTag(id), true)]];

  const billId = find(/[?&]bill=(\d+)/) || find(/App\.billForm\('([^']+)'\)/);
  if (billId) {
    const first = [item('Show transactions', go('#/transactions?bill=' + billId))];
    if (box.querySelector('[data-onclick^="App.billPay("]')) first.push(item('Record payment', () => App.billPay(billId)));
    if (!S.billCache?.[billId]) return [[item('Open bills', go('#/bills')), ...first]];
    first.push(item('Edit', () => App.billForm(billId)));
    return [first, [item('Delete', () => App.deleteThing('bills', billId, 'bill'), true)]];
  }

  const card = t.closest('.fm-row, section.panel');      // (Focus mode lists them in one card, a row each)
  const piggy = card && card.querySelectorAll('[data-onclick^="App.piggyForm(\'"]').length === 1 ? ref(card, /App\.piggyForm\('([^']+)'\)/) : '';
  if (piggy && S.piggyCache?.[piggy]) return [
    [item('Add money', () => App.piggyMoney(piggy, 1)), item('Take out', () => App.piggyMoney(piggy, -1)), item('Edit', () => App.piggyForm(piggy))],
    [item('Delete', () => App.deleteThing('piggy-banks', piggy, 'piggy bank'), true)]];
  if ((id = find(/App\.recurForm\('([^']+)'\)/)) && S.recCache?.[id]) return [[item('Edit', () => App.recurForm(id))], [item('Delete', () => App.deleteRecur(id), true)]];
  if ((id = find(/App\.ruleForm\('([^']+)'\)/)) && S.rules?.[id]) return [[item('Run…', () => App.runRules('rule', id)), item('Edit', () => App.ruleForm(id))], [item('Delete', () => App.deleteRule(id), true)]];
  if ((id = find(/App\.groupForm\('([^']+)'\)/))) return [[item('Run…', () => App.runRules('group', id)), item('Add rule', () => App.ruleForm(null, id)), item('Edit', () => App.groupForm(id))], [item('Delete', () => App.deleteGroup(id), true)]];

  const a = t.closest<HTMLAnchorElement>('a[href]');
  if (a) return [[
    item('Open', () => a.click()),
    item('Open in new tab', () => window.open(a.href, '_blank', 'noopener')),
    item('Copy link', () => copy(a.href)),
  ]];
  return [];
}

function menuFor(t: Element): Groups {
  const groups: Groups = [];
  const picked = String(window.getSelection() || '').trim();
  if (picked) groups.push([item('Copy', () => copy(picked))]);

  const things = thingItems(t);
  groups.push(...things);
  const figure = t.closest<HTMLElement>('.amt, .num, .val, .total');
  if (!picked && figure && !things.some(g => g.some(i => i.label === 'Copy amount'))) groups.push([item('Copy amount', () => copy(figure.textContent!.trim()))]);

  if (t.closest('#drawer')) return [...groups, [item('Close', () => App.closeDrawerAsk())]];

  const tile = t.closest<HTMLElement>('#dash [data-w]');
  if (tile) {
    const gear = tile.querySelector<HTMLElement>('.obtn');
    groups.push([...(gear ? [item('Card settings', () => gear.click())] : []), item('Hide card', () => App.dashHide(tile.dataset.w!)), item('Customize', () => App.dashEdit(true))]);
  }
  if (things.length) return groups;

  // Empty space: what the page itself offers, then the app's everyday actions
  const add = document.querySelector<HTMLElement>('#view .head .actions .btn.primary:not(.new-tx), #view .fm-new');
  const cust = tile ? null : document.querySelector<HTMLElement>('#view .head .actions .dash-edit');
  groups.push([
    item('Add transaction', () => App.quickAdd()),
    ...(add ? [item(add.textContent!.replace(/^\s*\+\s*/, ''), () => add.click())] : []),
    ...(cust ? [item('Customize', () => cust.click())] : []),
  ]);
  groups.push([
    item('Search', () => App.openPalette()),
    item(LS.get('privacy', false) ? 'Show amounts' : 'Hide amounts', () => App.togglePrivacy()),
    item('Refresh', () => App.refreshPage()),
    item('Settings', go('#/settings')),
  ]);
  return groups;
}

/* ---------- The menu itself ---------- */
let layer: HTMLElement | null = null, items: Item[] = [], openedAt = 0, back: HTMLElement | null = null;

export function closeMenu(refocus = false) {
  if (!layer) return;
  const gone = layer; layer = null;
  if (still() || !gone.offsetWidth) gone.remove(); else { gone.classList.add('out'); setTimeout(() => gone.remove(), 160); }      // (it fades: money.css)
  if (refocus && back?.isConnected) back.focus({ preventScroll: true });
}

function openMenu(t: Element, x: number, y: number) {
  closeMenu();
  const groups = menuFor(t).filter(g => g.length);
  if (!groups.length) return;
  items = groups.flat();
  back = document.activeElement as HTMLElement | null;
  layer = document.createElement('div');
  layer.className = 'ctx';
  let n = 0;
  layer.innerHTML = String(html`<div class="ctxmenu" role="menu" aria-label="Actions">${
    htmlList(groups.map(g => html`<div class="ctx-group" role="group">${
      htmlList(g.map(i => html`<button type="button" role="menuitem" data-i="${n++}" class="${i.danger ? 'danger' : ''}">${i.label}</button>`))}</div>`))
    }</div>`);
  document.body.appendChild(layer);
  const menu = layer.firstElementChild as HTMLElement, w = menu.offsetWidth, h = menu.offsetHeight;
  // Beside the pointer, on whichever side has room
  menu.style.left = Math.max(8, x + w + 8 > innerWidth ? x - w : x) + 'px';
  // and clear of the phone's status bar and home bar (the layer's padding is the safe area)
  const safe = getComputedStyle(layer), top = parseFloat(safe.paddingTop) || 0, bottom = parseFloat(safe.paddingBottom) || 0;
  menu.style.top = Math.max(8 + top, Math.min(innerHeight - h - 8 - bottom, y)) + 'px';
  menu.style.transformOrigin = x - menu.offsetLeft + 'px ' + (y - menu.offsetTop) + 'px';      // it opens out of the pointer
  openedAt = Date.now();
  // A keyboard or mouse starts on the first action; a finger shouldn't find one already lit
  if (matchMedia('(pointer: coarse)').matches) { menu.tabIndex = -1; menu.focus({ preventScroll: true }); }
  else menu.querySelector('button')!.focus({ preventScroll: true });

  layer.addEventListener('click', e => {
    e.stopPropagation();
    const b = (e.target as Element).closest<HTMLElement>('button[data-i]');
    if (!b) return (e.target as Element).closest('.ctxmenu') ? undefined : closeMenu(true);
    const pickedItem = items[+b.dataset.i!];
    closeMenu(true);
    pickedItem.run();
  });
  layer.addEventListener('keydown', e => {
    const all = [...menu.querySelectorAll('button')], at = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = e.key === 'ArrowDown' ? at + 1 : e.key === 'ArrowUp' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? -1 : null;
    e.stopPropagation();      // the page's one-letter shortcuts stay quiet while the menu is up
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); return closeMenu(true); }
    if (to === null) return;
    e.preventDefault(); all[at < 0 && e.key === 'ArrowUp' ? all.length - 1 : (to + all.length) % all.length].focus();
  });
}

document.addEventListener('contextmenu', e => {
  let t = e.target instanceof Element ? e.target : null;
  if (!t || el('app').hidden) return;
  if (e.shiftKey && e.button === 2) return closeMenu();
  if (layer?.contains(t)) {
    e.preventDefault();
    if (t.closest('.ctxmenu') || Date.now() - openedAt < 800) return;    // Android sends one of these for the hold that opened it
    closeMenu(); t = document.elementFromPoint(e.clientX, e.clientY);
    if (!t) return;
  }
  if (t.closest(NATIVE)) return;
  e.preventDefault();
  if (Date.now() - openedAt < 800 && layer) return;
  openMenu(t, e.clientX, e.clientY);
});

/* ---------- Touch and hold (iOS sends no contextmenu event) ---------- */
let holdT: ReturnType<typeof setTimeout> | undefined, from = [0, 0], held = false, heldUntil = 0;
const cancelHold = () => { clearTimeout(holdT); holdT = undefined; };
document.addEventListener('touchstart', e => {
  cancelHold(); held = false; heldUntil = 0;
  const t = e.target instanceof Element ? e.target : null;
  if (!t || e.touches.length > 1 || el('app').hidden || t.closest(NO_HOLD)) return;
  const { clientX: x, clientY: y } = e.touches[0];
  from = [x, y];
  holdT = setTimeout(() => {
    holdT = undefined; held = true;
    if (Date.now() - openedAt < 800 && layer) return;      // Android got there first
    buzz(10); openMenu(t, x, y);
  }, 500);
}, { passive: true, capture: true });
document.addEventListener('touchmove', e => { if (holdT && Math.hypot(e.touches[0].clientX - from[0], e.touches[0].clientY - from[1]) > 10) cancelHold(); }, { passive: true, capture: true });
// Lifting the finger after a hold must not also tap what was held
const lift = (e: TouchEvent) => { cancelHold(); if (!held) return; held = false; heldUntil = Date.now() + 500; if (e.cancelable) e.preventDefault(); };
document.addEventListener('touchend', lift, { capture: true, passive: false });
document.addEventListener('touchcancel', () => { cancelHold(); held = false; }, { capture: true, passive: true });
window.addEventListener('click', e => { if (Date.now() < heldUntil) { heldUntil = 0; e.preventDefault(); e.stopImmediatePropagation(); } }, true);

addEventListener('scroll', () => { cancelHold(); closeMenu(); }, { passive: true });
addEventListener('wheel', e => { if (!(e.target as Element).closest?.('.ctxmenu')) closeMenu(); }, { passive: true });
addEventListener('resize', () => closeMenu());
addEventListener('hashchange', () => { cancelHold(); closeMenu(); });
