/* ================= What the context menu offers =================
   Finds the thing under the pointer (a transaction, an account, a budget, a day…) and lists what can be done with it, then
   what can be copied. features/contextmenu.ts opens the menu itself. */
import { App, S, fmtDate, money, moneyIn, monthRange, todayIso, txHref } from '../core/base';
import { toast } from '../core/dom';
import type { Group } from '../core/feed';
import { LS } from '../core/helpers';
import { isAsset, isCard, isLiab } from '../core/lists';
import { parseHash } from '../core/router';
import { t } from '../core/spanish';

export type Item = { label: string, run: () => unknown, danger?: boolean };
export type Groups = Item[][];
const item = (label: string, run: () => unknown, danger = false): Item => ({ label, run, ...(danger ? { danger } : {}) });
const go = (hash: string) => () => { location.hash = hash; };

/* ---------- Copying ---------- */
async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); return toast('Copied'); } catch (e) { /* not a secure page: the old way */ }
  const ta = document.createElement('textarea');
  ta.value = text; ta.readOnly = true; ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  document.body.appendChild(ta); ta.select();
  const ok = document.execCommand('copy');
  ta.remove(); toast(ok ? 'Copied' : 'Couldn’t copy');
}
// Not worth copying: pictures, initials, the buttons of a row, and what only a screen reader or a wider screen shows
const NOISE = 'svg, script, style, select, input, textarea, .btn, .round, .tl-go, .av, .kbd-hint, .rp-s, .sr-only, [hidden], [aria-hidden="true"], button.link:not(.desc):not(.name)';
const OWN_LINE = /^(P|DIV|LI|UL|OL|TR|TABLE|SECTION|ARTICLE|HEADER|H\d|DL|DETAILS|SUMMARY)$/, PIECE = /^(TD|TH|DT|DD)$/;
const SMALL = '.sub-s, .num, .chip, .name, .amt, .eyebrow, .fm-tx, .fm-k';
// The text of something as it reads on the page: a line for each line, " · " between the pieces of one
function textOf(box: Element): string {
  let out = '';
  const walk = (n: Node) => {
    if (n.nodeType === Node.TEXT_NODE) { out += n.nodeValue!.replace(/\s+/g, ' '); return; }
    if (!(n instanceof Element)) return;
    if (n !== box && (n.matches(NOISE) || getComputedStyle(n).display === 'none')) return;
    if (n.parentElement?.matches('details:not([open])') && n.tagName !== 'SUMMARY') return;
    if (n.tagName === 'BR') { out += '\n'; return; }
    const edge = n === box ? '' : OWN_LINE.test(n.tagName) ? '\n' : PIECE.test(n.tagName) || n.matches(SMALL) ? '\t' : '';
    out += edge; n.childNodes.forEach(walk); out += edge;
  };
  walk(box);
  return out.split('\n').map(l => l.split('\t').map(x => x.trim().replace(/^·\s*|\s*·$/g, '')).filter(Boolean).join(' · ')).filter(Boolean).join('\n');
}
const says = (e: Element) => [...e.childNodes].some(n => n.nodeType === Node.TEXT_NODE && /[\p{L}\p{N}]/u.test(n.nodeValue!));
const BLOCK = 'tr, li, p, .row, .cat, .td-row, .td-tx, .review-row, .part-wrap, .fm-row, .chg-row, .st-row, .st-bar, .tl-card, .insight, .kpi, .bpill, .pal-item, .head, summary, section, article';
// The words right under the pointer, without the smaller print inside the same box
function pieceAt(at: Element): string {
  if (at.closest('.btn, .round, .tl-go, .tl-date, .av, .chip.ghost, .tabs, .seg, .nav, .tabbar, .toggles, .side-search, .leaflet-control, button.link:not(.desc):not(.name)')) return '';
  const pin = at.closest('.leaflet-marker-icon'); if (pin) return pin.getAttribute('title') || '';
  let e: Element | null = at;
  while (e && !says(e) && !e.matches(BLOCK)) e = e.parentElement;
  if (!e || !says(e)) {
    const tip = at.closest('[data-tip]')?.getAttribute('data-tip'); if (tip) return tip;
    e = e && !e.matches('section, article, .head') ? e.querySelector('.desc, .pal-l, .name, .pal-item > span') : null; if (!e) return '';      // beside the words of a row: its name
  }
  const own = e.cloneNode(true) as Element; own.querySelectorAll('.sub-s, .chip').forEach(x => x.remove());
  return textOf(own).replace(/\n/g, ' ').replace(/^[▲▼↑↓]\s*/, '').trim();
}
const isAmount = (s: string) => /\d/.test(s) && (/\p{Sc}/u.test(s) || /\d[.,]\d{2}(?!\d)/.test(s)) && s.length < 40;
// Everything known about a transaction, also what its row has no room for (its notes, its tags)
function txText(g: Group): string {
  const f = g.splits[0], many = g.splits.length > 1, uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))].join(', ');
  const cost = (v: number, cur?: string) => cur ? moneyIn(v, cur) : money(v), of = (pick: (s: Group['splits'][0]) => string) => uniq(g.splits.map(pick));
  const line = (label: string, v: string) => v ? [t(label) + ': ' + v] : [];
  return [
    g.title && many ? g.title : f.description,
    ...line('Date', fmtDate(g.date)), ...line('Amount', cost(Math.abs(g.cur ? g.nativeTotal || 0 : g.total), g.cur)),
    ...line('From', of(s => s.source_name)), ...line('To', of(s => s.destination_name)),
    ...line('Category', of(s => s.category)), ...line('Budget', of(s => s.budget_name)), ...line('Bill', of(s => s.bill_name)),
    ...line('Tags', uniq(g.splits.flatMap(s => s.tags))), ...line('Notes', uniq(g.splits.map(s => s.notes.trim()))),
    ...(many ? g.splits.map(s => '- ' + [s.description, cost(s.cur ? s.native : s.amount, s.cur), s.category].filter(Boolean).join(' · ')) : []),
  ].join('\n');
}
function copyItems(at: Element, thing: Thing | null): Item[] {
  const out: Item[] = [], seen = new Set<string>(), add = (label: string, text: string) => { if (text && !seen.has(text)) { seen.add(text); out.push(item(label, () => copy(text))); } };
  const g = thing?.kind === 'tx' ? S.txMeta[thing.id]?.g : null, piece = pieceAt(at), figure = at.closest('.amt, .num, .val, .total');
  if (piece && !(g && figure) && (thing?.kind !== 'day' || figure && isAmount(piece))) {
    // The words themselves are on the label, so it's clear what is copied; not while amounts are hidden
    const one = piece.split('\n')[0], short = one.length > 28 ? one.slice(0, 27).trimEnd() + '…' : one;
    add(figure && isAmount(piece) ? 'Copy amount' : LS.get('privacy', false) && /\d/.test(piece) ? 'Copy text' : t('Copy “{text}”', { text: short }), piece);
  }
  if (thing?.kind === 'day') add('Copy date', fmtDate(thing.id));
  if (g) add('Copy amount', Math.abs(g.cur ? g.nativeTotal || 0 : g.total).toFixed(2));
  const acct = thing?.kind === 'account' ? S.lists?.byId[thing.id] : null;
  if (acct?.number) add('Copy account number', acct.number);
  const block = at.closest(BLOCK);
  add('Copy details', g ? txText(g) : block && !at.closest('.leaflet-container') ? textOf(block) : '');
  return out;
}

/* ---------- What is under the pointer ----------
   A thing is known by the address or the handler its markup already has (a link to its transactions, a button that opens its
   form). Markup with neither says it in data-ctx, as an address (#/account/3, #/transactions?bill=2) or as kind:value. */
type Kind = 'tx' | 'account' | 'budget' | 'category' | 'tag' | 'bill' | 'piggy' | 'recur' | 'rule' | 'group' | 'day' | 'month' | 'payee' | 'list';
type Thing = { kind: Kind, id: string, href?: string, said?: boolean };      // said: by data-ctx, so the row mentions it and isn't its own
// When a row mentions several, the first of these is what it is about
const KINDS: Kind[] = ['tx', 'account', 'budget', 'category', 'tag', 'bill', 'piggy', 'recur', 'rule', 'group', 'day', 'month', 'payee', 'list'];
const CALLS: [RegExp, Kind][] = [
  [/App\.editTx\('([^']+)'\)/, 'tx'], [/App\.budgetForm\('([^']+)'\)/, 'budget'], [/App\.categoryForm\('([^']+)'\)/, 'category'], [/App\.tagForm\('([^']+)'\)/, 'tag'],
  [/App\.bill(?:Form|Pay|Raise)\('([^']+)'\)/, 'bill'], [/App\.billPayAll\('([^',]+)/, 'bill'], [/App\.piggy(?:Form|Money)\('([^']+)'/, 'piggy'],
  [/App\.recurForm\('([^']+)'\)/, 'recur'], [/App\.ruleForm\('([^']+)'\)/, 'rule'], [/App\.groupForm\('([^']+)'\)/, 'group'], [/App\.go\('#\/account\/(\d+)/, 'account'],
];
const byName = <T extends { name: string }>(list: T[] | undefined, name: string) => list?.find(x => x.name.trim().toLowerCase() === name.trim().toLowerCase());
const monthId = (iso: string) => +iso.slice(0, 4) + ':' + (+iso.slice(5, 7) - 1);
function fromAddress(a: string): Thing | null {
  let m = /^#\/account\/(\d+)/.exec(a); if (m) return { kind: 'account', id: m[1], href: a };
  if (a.startsWith('#/transactions?')) {
    const q = new URLSearchParams(a.slice(15));
    for (const kind of ['budget', 'category', 'tag', 'bill'] as const) if (q.get(kind)) return { kind, id: q.get(kind)!, href: a };
    if ((m = /^destination_account_is:"([^"]+)"$/.exec(q.get('search') || ''))) return { kind: 'payee', id: m[1], href: a };
    const from = q.get('start') || '', to = q.get('end') || '';
    if (from && from === to) return { kind: 'day', id: from, href: a };
    if (from && from.slice(0, 7) === to.slice(0, 7)) return { kind: 'month', id: monthId(from), href: a };
    return { kind: 'list', id: a, href: a };
  }
  m = /^([a-z]+):(.+)$/s.exec(a); if (!m) return null;
  const [, kind, v] = m;
  if (kind === 'at') return { kind: 'month', id: v };
  if (kind === 'report') { const [from, to] = v.split(':'); return from.slice(0, 7) === to.slice(0, 7) ? { kind: 'month', id: monthId(from) } : null; }
  if (kind === 'category' && !/^\d+$/.test(v)) { const c = byName(S.lists?.categories, v); return c ? { kind: 'category', id: c.id } : null; }      // (known by its name only)
  return (KINDS as string[]).includes(kind) ? { kind: kind as Kind, id: v } : null;
}
// What an element says about itself
function own(e: Element): Thing | null {
  for (const attr of ['data-ctx', 'href', 'data-go']) {
    const v = e.getAttribute(attr), x = v ? fromAddress(v) : null;
    if (x && !(x.kind === 'list' && attr === 'href')) return attr === 'data-ctx' ? { ...x, said: true } : x;      // (a plain link keeps "Open in new tab")
  }
  const call = e.getAttribute('data-onclick') || '';
  for (const [re, kind] of CALLS) { const m = re.exec(call); if (m) return { kind, id: m[1] }; }
  const day = e.matches('.dayhead, .db') && e.getAttribute('data-day'); return day ? { kind: 'day', id: day } : null;
}
// A row is about what's inside it, unless that is several different ones ("Everything else", a payee with three purchases)
const ROW = 'tr, li, .row, .cat, .td-row, .td-tx, .review-row, .chip, .part-wrap, .fm-row, .chg-row, .binsight, .insight, summary';
function inside(row: Element, kinds = KINDS): Thing | null {
  const found = [...row.querySelectorAll('a[href], [data-onclick], [data-go], [data-ctx]')].map(own).filter(x => !!x);
  for (const kind of kinds) { const of = found.filter(x => x.kind === kind); if (of.length && of.every(x => x.id === of[0].id)) return of.find(x => x.href) || of[0]; }
  return null;
}
function thingAt(at: Element): { thing: Thing, box: Element } | null {
  for (let e: Element | null = at; e && e.id !== 'view' && e !== document.body; e = e.parentElement) {
    const thing = own(e) || (e.matches(ROW) ? inside(e) : e.matches('section.panel') ? inside(e, ['piggy']) : null);      // a savings goal is a whole card
    if (thing) return { thing, box: e };
  }
  return null;
}

/* ---------- What can be done with it ---------- */
const add = (preset: Record<string, string>) => item('Add transaction', () => App.newTxWith(preset));
const remove = (label: string, run: () => unknown): Groups => [[item(label, run, true)]];

function txItems(gid: string, box: Element): Groups {
  const meta = S.txMeta[gid], row = box.closest<HTMLElement>('tr[data-gid]'), first: Item[] = [item('Open', () => App.editTx(gid))];
  if (!meta) return [first];
  const g = meta.g, sp = g.splits.length === 1 ? g.splits[0] : null;
  if (sp && g.type === 'withdrawal') first.push(item('Again', () => App.againTx(gid)));
  if (sp && ['withdrawal', 'deposit', 'transfer'].includes(g.type)) first.push(item('Make this repeat', () => App.repeatTx(gid)));
  const cat = row?.querySelector<HTMLElement>('.inl[data-k="category"]'), bud = row?.querySelector<HTMLElement>('.inl[data-k="budget"]');
  if (cat) first.push(item('Change category', () => App.pick(cat)));
  if (bud && g.type === 'withdrawal') first.push(item('Change budget', () => App.pick(bud)));
  const other = !sp ? '' : g.type === 'withdrawal' ? sp.destination_id : g.type === 'deposit' ? sp.source_id : g.type === 'transfer' ? sp.destination_id === meta.accountId ? sp.source_id : sp.destination_id : '';
  if (other && other !== meta.accountId) first.push(item(g.type === 'deposit' ? 'Open income source' : g.type === 'transfer' ? 'Open account' : 'Open payee', go('#/account/' + other)));
  const tick = row?.querySelector<HTMLInputElement>('input[data-sel]');
  if (tick) first.push(item(tick.checked ? 'Unselect' : 'Select', () => { tick.checked = !tick.checked; App.selChanged(); }));
  return [first, ...remove('Delete', () => App.softDeleteTx([gid]))];
}
function accountItems(id: string, here = false): Groups {
  const a = S.lists?.byId[id], first: Item[] = here ? [] : [item('Open', go('#/account/' + id))];
  if (!a) return [first];
  const mine = isAsset(a) || isLiab(a), kind = isCard(a) ? 'card' : isLiab(a) ? 'liability' : a.type;
  first.push(mine ? item('Add transaction', () => App.newTxFor(id)) : add({ type: a.type === 'revenue' ? 'deposit' : 'withdrawal', counter: a.name }));
  if (isCard(a) && a.balance < 0) first.push(item('Record payment', () => App.cardPay(id)));
  if (mine) first.push(item('Reconcile', go('#/reconcile/' + id)));
  first.push(item('Edit', () => App.accountForm(id, kind)));
  return here ? [first] : [first, ...remove('Delete', () => App.deleteAccount(id))];
}
function billItems(id: string, box: Element, show: Item): Groups {
  const at = S.billCache?.[id], first = [show], paidBy = own(box)?.kind === 'bill' ? /App\.editTx\('([^']+)'\)/.exec(box.getAttribute('data-onclick') || '') : null;      // a paid bill in the calendar opens its payment
  if (paidBy) first.unshift(item('Open transaction', () => App.editTx(paidBy[1])));
  if (box.querySelector('[data-onclick^="App.billPay("]')) first.push(item('Record payment', () => App.billPay(id)));
  if (!at) return [[item('Open bills', go('#/bills')), ...first]];
  return [[...first, item('Edit', () => App.billForm(id))], ...remove('Delete', () => App.deleteThing('bills', id, 'bill'))];
}
// Where a row only mentions a thing (a forecast payment and its card), its actions say what they act on, and Delete is left to the thing's own row
const NAMED: Partial<Record<Kind, string>> = { account: 'account', bill: 'bill', budget: 'budget', category: 'category' };
function itemsFor(thing: Thing, box: Element): Groups {
  const all = itemsOf(thing, box), a = thing.kind === 'account' ? S.lists?.byId[thing.id] : thing.kind === 'payee' ? payeeOf(thing.id) : null;
  const what = a?.type === 'expense' ? 'payee' : a?.type === 'revenue' ? 'income source' : NAMED[thing.kind];
  if (!(thing.said || thing.kind === 'payee') || !(what || thing.kind === 'tag')) return all;
  return all.map(g => g.filter(i => !i.danger).map(i => what && (i.label === 'Open' || i.label === 'Edit') ? { ...i, label: i.label + ' ' + what } : i));
}
const payeeOf = (name: string) => byName(S.lists?.expense, name) || byName(S.lists?.revenue, name);
function itemsOf({ kind, id, href }: Thing, box: Element): Groups {
  const show = item('Show transactions', go(href || '#/transactions?' + kind + '=' + encodeURIComponent(id))), L = S.lists;
  if (kind === 'tx') return txItems(id, box);
  if (kind === 'account') return accountItems(id);
  if (kind === 'budget') return [[show, add({ budget: id }), item('Edit', () => App.budgetForm(id))], ...remove('Delete', () => App.deleteThing('budgets', id, 'budget'))];
  if (kind === 'category') {
    const c = L?.categories.find(x => x.id === id);
    return [[show, ...(c ? [add({ category: c.name })] : []), item('Edit', () => App.categoryForm(id))], ...remove('Delete', () => App.deleteThing('categories', id, 'category'))];
  }
  if (kind === 'tag') return [[show, item('Edit', () => App.tagForm(id))], ...remove('Delete tag', () => App.deleteTag(id))];
  if (kind === 'bill') return billItems(id, box, show);
  if (kind === 'piggy') return !S.piggyCache?.[id] ? [] : [
    [item('Add money', () => App.piggyMoney(id, 1)), item('Take out', () => App.piggyMoney(id, -1)), item('Edit', () => App.piggyForm(id))],
    ...remove('Delete', () => App.deleteThing('piggy-banks', id, 'piggy bank'))];
  if (kind === 'recur') return !S.recCache?.[id] ? [[item('Open bills', go('#/bills'))]] : [[item('Edit', () => App.recurForm(id))], ...remove('Delete', () => App.deleteRecur(id))];
  if (kind === 'rule') return !S.rules?.[id] ? [] : [[item('Run…', () => App.runRules('rule', id)), item('Edit', () => App.ruleForm(id))], ...remove('Delete', () => App.deleteRule(id))];
  if (kind === 'group') return [[item('Run…', () => App.runRules('group', id)), item('Add rule', () => App.ruleForm(null, id)), item('Edit', () => App.groupForm(id))], ...remove('Delete', () => App.deleteGroup(id))];
  if (kind === 'day') return [[
    ...(id <= todayIso() ? [item('Show this day’s transactions', go(href || txHref({}, { start: id, end: id })))] : []),
    item('Add transaction on this day', () => App.newTxWith({ date: id }))]];
  if (kind === 'month') {
    const [y, m] = id.split(':').map(Number);
    return [[item('Show transactions', go(href || txHref({}, monthRange(y, m)))), item('Show overview', () => App.nwOpen(y, m)), item('Show report', () => App.reportMonth(y, m))]];
  }
  if (kind === 'payee') {
    const a = payeeOf(id), all = href ? [item('Show transactions', go(href))] : [];
    if (!a) return [all];
    const [first, ...rest] = accountItems(a.id); return [[...all, ...first], ...rest];
  }
  return [[show]];
}
const LINE = 'tr, li, .row, .td-row, .td-tx, .review-row, .fm-row, .insight, .tl-card';
// A row's own buttons ("Looks right", "Expect again", "Add as bill") and its tick box, so the menu has all a row can do
function rowItems(at: Element): Item[] {
  const row = at.closest(LINE); if (!row || row.closest('thead')) return [];
  const out: Item[] = [], folded = (b: Element) => b.closest('.td-in') ? 1 : 0;      // (To do's answers come before what is folded under them)
  [...row.querySelectorAll<HTMLElement>('.btn, .round, button.link:not(.desc):not(.name)')].sort((a, b) => folded(a) - folded(b)).forEach(b => {
    if (b.closest('[hidden]') || b.closest(LINE) !== row || (b as HTMLButtonElement).disabled) return;
    const says = b.cloneNode(true) as Element; says.querySelectorAll('.kbd-hint, .rp-s, svg, [aria-hidden="true"]').forEach(x => x.remove());
    const label = says.textContent!.replace(/\s+/g, ' ').trim().replace(/^[+−–-]\s*/, '') || b.title || b.dataset.tip || b.getAttribute('aria-label') || '';
    if (label) out.push(item(label, () => b.click()));
  });
  const ticks = [...row.querySelectorAll<HTMLInputElement>('input[type=checkbox]')].filter(x => x.closest(LINE) === row && !x.disabled && !x.matches('.switch, [data-sel]') && [null, row].includes(x.closest('label')));
  if (ticks.length === 1) {
    const tick = ticks[0], [off, on] = tick.dataset.key ? ['Leave out of the forecast', 'Include in the forecast'] : row.querySelector('[data-onclick^="App.ruleForm("]') ? ['Turn off', 'Turn on'] : ['Unselect', 'Select'];
    out.push(item(tick.checked ? off : on, () => tick.click()));
  }
  return out;
}
// Where the page itself is about one thing (an account, a budget's transactions), away from any row
function pageItems(at: Element): { thing: Thing, groups: Groups } | null {
  const r = parseHash();
  if (!at.closest('#view') || at.closest('.tabs')) return null;
  if (r.name === 'account' && r.id) return { thing: { kind: 'account', id: r.id }, groups: accountItems(r.id, true) };
  if (r.name === 'reconcile' && r.id) return { thing: { kind: 'account', id: r.id }, groups: [[item('Open account', go('#/account/' + r.id))]] };
  const thing = r.name === 'transactions' && at.closest('.head') ? fromAddress(location.hash) : null;
  return thing && ['budget', 'category', 'tag', 'bill'].includes(thing.kind) ? { thing, groups: itemsFor(thing, at).map(g => g.filter(i => i.label !== 'Show transactions')) } : null;
}

// Laid over the page, so what the page itself offers doesn't belong there
const OVER = '#palette, #drawer, #pickpop, #calpop, #undo, #toast, .ff-pop, dialog';
export function menuFor(at: Element): Groups {
  const picked = String(window.getSelection() || '').trim(), over = at.closest(OVER);
  const found = thingAt(at);
  let thing = found && found.thing, things = found ? itemsFor(found.thing, found.box).filter(g => g.length) : [];
  const mine = rowItems(at);
  if (mine.length) things = things.length ? [[...things[0], ...mine], ...things.slice(1)] : [mine];

  const a = at.closest<HTMLAnchorElement>('a[href]'), hit = at.closest<HTMLElement>('.pal-item[data-i], .leaflet-marker-icon');
  if (!things.length && a) things = [[item('Open', () => a.click()), item('Open in new tab', () => window.open(a.href, '_blank', 'noopener')), item('Copy link', () => copy(a.href))]];
  if (!things.length && hit) things = [[item('Open', () => hit.dataset.i ? App.palRun(+hit.dataset.i) : hit.click())]];

  let page: Groups = [];
  if (!things.length) { const p = pageItems(at); if (p) { thing = p.thing; page = p.groups; } }
  // An open transaction: the form has its own Save and Delete
  if (!things.length && over?.id === 'drawer' && S.form?.id && S.txMeta[S.form.id] && at.closest('#drawer')!.querySelector('#txForm')) {
    thing = { kind: 'tx', id: S.form.id };
    page = [txItems(S.form.id, at)[0].filter(i => i.label !== 'Open')];
  }
  if (over?.id === 'palette') things = things.map(g => g.map(i => i.label === 'Copy link' ? i : { ...i, run: () => { App.closePalette(); return i.run(); } }));

  const acts = [...things, ...page], calm = (g: Item[]) => !g.some(i => i.danger), groups: Groups = [
    ...(picked ? [[item('Copy', () => copy(picked))]] : []),
    ...acts.filter(calm), picked ? [] : copyItems(at, thing), ...acts.filter(g => !calm(g)),
  ];
  if (over) return tidy(over.id === 'drawer' ? [...groups, [item('Close', () => App.closeDrawerAsk())]] : groups);

  const tile = at.closest<HTMLElement>('#dash [data-w]');
  if (tile) {
    const gear = tile.querySelector<HTMLElement>('.obtn');
    groups.push([...(gear ? [item('Card settings', () => gear.click())] : []), item('Hide card', () => App.dashHide(tile.dataset.w!)), item('Customize', () => App.dashEdit(true))]);
  }
  if (things.length) return tidy(groups);

  // Empty space: what the page itself offers, then the app's everyday actions
  const make = document.querySelector<HTMLElement>('#view .head .actions .btn.primary:not(.new-tx), #view .fm-new');
  const cust = tile ? null : document.querySelector<HTMLElement>('#view .head .actions .dash-edit');
  groups.push([
    item('Add transaction', () => App.quickAdd()),
    ...(make ? [item(make.textContent!.replace(/^\s*\+\s*/, ''), () => make.click())] : []),
    ...(cust ? [item('Customize', () => cust.click())] : []),
  ]);
  groups.push([
    item('Search', () => App.openPalette()),
    item(LS.get('privacy', false) ? 'Show amounts' : 'Hide amounts', () => App.togglePrivacy()),
    item('Refresh', () => App.refreshPage()),
    item('Settings', go('#/settings')),
  ]);
  return tidy(groups);
}
// Each action once: a row's Edit button is the Edit already listed (the button may be in another language)
function tidy(groups: Groups): Groups {
  const seen = new Set<string>();
  return groups.map(g => g.filter(i => { const k = t(i.label).toLowerCase(); return !seen.has(k) && !!seen.add(k); })).filter(g => g.length);
}
