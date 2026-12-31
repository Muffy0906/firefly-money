import { amountQuery } from './amountquery';
import { score } from './namesearch';
import { savedSearches } from './savedsearch';
import { type Html, html, htmlList } from '../core/html';
import { api, getAll } from '../core/api';
import { App, S, arr, el, fmtDay, money, money0, moneyIn } from '../core/base';
import { NAV, closeDrawer, errText } from '../core/dom';
import { catDot, keepTx, normGroup, payeeOf, signed } from '../core/feed';
import { LS } from '../core/helpers';
import { isAsset, isCard, isLiab, lists } from '../core/lists';
import { THEMES } from '../core/themepick';
import { loadLazy } from '../core/router';
import { normPiggy } from '../pages/piggy';
import { drafts, draftLabel } from './txform';

/* ---------- Universal search (⌘K, / , the search button on phones) ----------
   One box for pages, settings, actions, accounts, budgets, categories, tags, bills, payees, piggy banks,
   recurring transactions, rules, drafts, and, as you type, matching transactions from Firefly. A question
   ("why did I spend more this month?") is answered right in it. */
type PalItem = { label: string, kind: string, sub?: string, keys?: string, go?: string, focus?: string, run?: () => void, low?: boolean, tx?: string, amt?: number };      // tx: a transaction's id
let palItems: PalItem[] = [], palShown: PalItem[] = [], palIdx = 0;

// Extra words each page answers to, so "debt" finds the Loan planner and "savings" finds Piggy banks
const PAGE_KEYS: Record<string, string> = {
  '': 'home dashboard summary net worth', forecast: 'future cash flow safe to spend what if scenarios', transactions: 'activity spending history expenses income transfers',
  review: 'new imported check review uncategorized categorize inbox sort filed file by habit automatic undo transfers match stores pin places locations unusual anomalies duplicate double charged odd spike',
  accounts: 'banks balances checking savings credit cards', loans: 'debt payoff mortgage interest',
  budgets: 'limits spending plan', categories: 'tags labels', bills: 'subscriptions due calendar recurring repeating charges audit scheduled automatic',
  piggy: 'savings goals', rules: 'automation auto categorize', scorecard: 'grades ratings personality habits score share report card', year: 'wrapped year review annual story recap', timeline: 'history past months net worth over time story milestones scroll back',
  reports: 'charts compare year csv sankey month monthly summary recap highlights merchants payees trends rising falling new pay', settings: 'preferences options',
};
// Settings: [label, extra words, where on the Settings page: a group (#set-…) or a folded section (data-k), which opens]
const SETTINGS: [string, string, string][] = [
  ['Appearance', 'theme dark light color look', '#set-look'],
  ['Change theme by time of day', 'day night schedule automatic sunset evening', '#set-look'],
  ['Colors and glass', 'customize theme color colour background accent liquid glass frosted blur tint frost glow light custom scene wallpaper photo', 'theme-custom'],
  ['Text size', 'font bigger smaller larger zoom', '#set-look'],
  ['Corners', 'round rounded square radius', '#set-look'],
  ['Payee and bank logos', 'logos icons images duckduckgo merchant', '#set-look'],
  ['About logos', 'logos duckduckgo privacy', 'logos'],
  ['Copy or paste your look', 'copy my look share export import appearance theme', 'look-share'],
  ['Reset appearance', 'default undo look theme colors', '#set-look'],
  ['Menu position', 'sidebar left right top bottom', '#set-menu'],
  ['Menu pages', 'hide show move order sidebar pages', 'menu-pages'],
  ['Phone tab bar', 'bottom bar tabs iphone', '#set-menu'],
  ['Reset menu', 'default undo sidebar tabs', '#set-menu'],
  ['Habits card', 'streaks challenges overview', '#set-menu'],
  ['Money scorecard card', 'personality ratings overview', '#set-menu'],
  ['Money scorecard page', 'reports tab', '#set-menu'],
  ['Language', 'language idioma sprache spanish español german deutsch italian italiano french français francais english interface translation', '#set-general'],
  ['Number & date format', 'locale region language format currency decimal comma date week monday sunday euro', '#set-general'],
  ['Haptics', 'haptic feedback vibration vibrate buzz tap feel iphone android', '#set-general'],
  ['Keyboard shortcuts', 'keys hotkeys list', '#set-general'],
  ['Single-key shortcuts', 'one letter keys keyboard voice control', '#set-general'],
  ['Month start day (payday)', 'month starts on cycle pay period budget period', '#set-months'],
  ['Budget warning', 'alert warn threshold 80% percent budget full', '#set-months'],
  ['Leave out closed accounts', 'inactive hide totals', '#set-months'],
  ['Leave out one-offs', 'one-off tag exclude spending trends', '#set-months'],
  ['Hours of work', 'hours work wage hourly salary time cost lens worked', '#set-months'],
  ['Main currency', 'currencies default primary usd euro', '#set-currencies'],
  ['Enable another currency', 'currencies foreign add', 'cur-add'],
  ['Convert foreign currencies in totals', 'exchange rate fx', '#set-currencies'],
  ['Exchange rates', 'today’s rates saved in firefly iii currency conversion rate fx', 'rates'],
  ['Apple Pay', 'shortcut iphone wallet automation ingest address key tag', '#set-applepay'],
  ['Apple Pay cards', 'wallet card account match', 'cards'],
  ['How Apple Pay works', 'shortcut setup instructions how it works', 'applepay-how'],
  ['Hide when I leave the app', 'privacy blur amounts background app switcher', '#set-devices'],
  ['Fingerprint or face sign-in', 'biometric biometrics touch id face id windows hello passkey passkeys unlock pin sign in with login', '#set-devices'],
  ['Devices', 'signed in sign out lost phone session', '#set-devices'],
  ['Sign out automatically', 'auto logout log out idle inactive timeout lock', '#set-devices'],
  ['Dashboard password', 'short sign in security', '#set-devices'],
  ['What syncs', 'sync everything background photo what’s new choose pick checklist theme text size haptics hidden amounts focus sign out logout privacy devices', '#sync-what'],
  ['Sync between devices', 'sync iphone ipad devices cloud preferences update other devices sync now', '#set-data'],
  ['Most-used pages', 'load ahead faster history clear visits', 'most-used'],
  ['Export to CSV', 'download backup excel numbers csv export data', 'export'],
  ['Webhooks', 'home assistant n8n automation url', 'hooks'],
  ['Groups', 'bill piggy bank rename order delete manage', '#set-data'],
  ['Link types', 'linking two transactions wording manage', '#set-data'],
  ['Recalculate everything', 'refresh reload cache wrong totals', '#set-data'],
  ['About and versions', 'version money firefly iii api about', '#set-about'],
  ['What’s new', 'whats new release notes changelog update version highlights', '#set-about'],
  ['Recent problems', 'errors log failed', 'problems'],
  ['Slowest Firefly III calls', 'slow speed performance', 'slow'],
  ['Feedback', 'report a problem or share an idea bug feature request contact github support help', 'feedback'],
];
// The Settings category each folded section lives in (a #set-… target names its own), since Settings shows one at a time
const FOLDED_IN: Record<string, string> = { 'theme-custom': 'look', logos: 'look', 'look-share': 'look', 'menu-pages': 'menu', cards: 'applepay', 'applepay-how': 'applepay', 'cur-add': 'currencies', rates: 'currencies',
  'most-used': 'data', 'sync-what': 'data', export: 'data', hooks: 'data', problems: 'about', slow: 'about', feedback: 'about' };
const settingsCat = (focus: string) => focus.startsWith('#set-') ? focus.slice(5) : FOLDED_IN[focus];
// Piggy banks and recurring transactions aren't in lists(), so fetch them once in a while
let extra: { at: number, items: PalItem[] } | null = null;
async function extras() {
  if (extra && Date.now() - extra.at < 300000) return extra.items;
  const [piggies, recs] = await Promise.all([getAll('/piggy-banks').catch(() => []), getAll('/recurrences').catch(() => [])]);
  const items: PalItem[] = [];
  piggies.map(normPiggy).forEach(p => items.push({ label: p.name, kind: 'Piggy bank', sub: money0(p.current) + (p.target ? ' of ' + money0(p.target) : ' saved'), go: '#/piggy' }));
  recs.forEach(x => items.push({ label: x.attributes.title, kind: 'Recurring', keys: x.attributes.description || '', go: '#/bills', focus: '#recurring', low: true }));
  extra = { at: Date.now(), items };
  return items;
}
function baseItems(): PalItem[] {
  const items: PalItem[] = [{ label: 'Ask a question', kind: 'Ask', sub: 'Plain questions, answered from your Firefly data', keys: 'how much why which where', go: '#/ask' },
    ...NAV.map(([r, label]) => ({ label, kind: 'Page', keys: PAGE_KEYS[r], go: '#/' + r })),
    { label: 'Spending map', kind: 'Page', keys: 'places locations where pins stores', go: '#/transactions?view=map' }];
  items.push({ label: 'New transaction', kind: 'Action', keys: 'add expense income create', run: () => App.quickAdd() }, { label: 'New rule', kind: 'Action', run: () => { location.hash = '#/rules'; setTimeout(() => App.ruleForm(), 400); } },
    { label: 'New recurring transaction', kind: 'Action', run: () => { location.hash = '#/bills'; setTimeout(async () => { await lists(); App.recurForm(); }, 400); } },
    { label: 'Reconcile an account', kind: 'Action', go: '#/accounts' },
    { label: 'Clean up unused payees, categories and tags', kind: 'Action', keys: 'delete remove tidy unused empty zero transactions budgets income sources', go: '#/cleanup' },
    { label: 'Recalculate everything (fetch all numbers fresh)', kind: 'Action', run: () => App.recalcAll() });
  SETTINGS.forEach(([label, keys, focus]) => items.push({ label, kind: 'Setting', keys: 'settings ' + keys, go: '#/settings?s=' + settingsCat(focus), focus }));
  items.push({ label: 'Hide amounts (privacy)', kind: 'Setting', keys: 'settings privacy blur hide numbers', run: () => App.togglePrivacy() },
    { label: 'Hours of work: show what purchases cost in hours', kind: 'Setting', keys: 'settings lens wage hourly time', run: () => App.toggleWorkLens(!LS.get('workLens', false)) },
    { label: 'Compact view', kind: 'Setting', keys: 'settings density compact spacing', run: () => App.toggleDensity() },
    { label: 'Focus mode', kind: 'Setting', keys: 'settings minimal simple clean declutter layout key numbers trends', run: () => App.focusMode() },
    { label: 'Sign out', kind: 'Setting', keys: 'log out', run: () => App.signOut() });
  THEMES.forEach(([k, label]) => items.push({ label: 'Theme: ' + label, kind: 'Setting', keys: 'settings appearance dark light color', run: () => App.setTheme(k) }));
  items.push({ label: 'Change theme', kind: 'Setting', keys: 'settings appearance dark light color look switcher', run: () => App.editTheme() });
  savedSearches().forEach(s => items.push({ label: s.name, kind: 'Saved search', go: '#/transactions?' + s.q }));
  drafts().forEach(d => items.push({ label: draftLabel(d), kind: 'Draft', keys: 'draft unfinished', run: () => App.openDraft(d.id) }));
  if (S.rules) Object.entries(S.rules).forEach(([id, r]) => items.push({ label: r.title, kind: 'Rule', run: () => { location.hash = '#/rules'; setTimeout(() => App.ruleForm(id), 500); }, low: true }));
  return items;
}
let palOpener: HTMLElement | null = null;
// question: open with its answer ('' for the examples)
export async function openPalette(question?: string) {
  const was = document.activeElement; palOpener = was instanceof HTMLElement && was !== document.body && !was.closest('#palette') ? was : palOpener;
  closeDrawer();
  const q = el<HTMLInputElement>('palQ');
  clearTimeout(palOut); el('palette').classList.remove('out');
  el('palette').hidden = false; q.value = ''; q.focus();      // focus before any await, or iPhone won't show the keyboard
  document.documentElement.classList.add('pal-open');
  palItems = baseItems(); palFilter();
  if (question !== undefined) palAsk(question);
  const [L, more] = await Promise.all([lists().catch(() => null), extras().catch(() => [])]);
  if (el('palette').hidden) return;
  const items = baseItems();
  if (L) {
    L.accounts.filter(a => a.active && (isAsset(a) || isLiab(a)))
      .forEach(a => items.push({ label: a.name, kind: isCard(a) ? 'Credit card' : isLiab(a) ? 'Loan' : 'Account',
        sub: isLiab(a) ? moneyIn((a.nat || a).debt, a.currency) + ' owed' : moneyIn((a.nat || a).balance, a.currency), keys: a.number,
        go: '#/account/' + a.id }));
    L.budgets.filter(b => b.active).forEach(b => items.push({ label: b.name, kind: 'Budget', keys: b.notes, go: '#/transactions?budget=' + b.id }));
    L.categories.forEach(c => items.push({ label: c.name, kind: 'Category', keys: c.notes, go: '#/transactions?category=' + c.id }));
    L.tags.forEach(t => items.push({ label: t.name, kind: 'Tag', go: '#/transactions?tag=' + t.id }));
    L.bills.forEach(b => items.push({ label: b.name, kind: 'Bill', go: '#/transactions?bill=' + b.id, low: !b.active }));
    L.expense.forEach(a => items.push({ label: a.name, kind: 'Payee', go: '#/account/' + a.id, low: true }));
    L.revenue.forEach(a => items.push({ label: a.name, kind: 'Income source', go: '#/account/' + a.id, low: true }));
  }
  palItems = items.concat(more); palFilter(true);
}
// Every word typed must match the label or the item's extra words; "export csv" → Export data
function itemScore(it: PalItem, q: string) {
  if (!q) return 1;
  const whole = score(it.label, q); if (whole) return whole;
  const hay = (it.label + ' ' + it.kind + ' ' + (it.keys || '')).toLowerCase(), words = q.split(/\s+/);
  return words.every(w => hay.includes(w)) ? 30 - words.length : 0;
}

/* ---------- Transactions, fetched from Firefly as you type ---------- */
let txFor = '', txHits: PalItem[] = [], txBusy = false, txTimer: ReturnType<typeof setTimeout> | undefined;
const txCache = new Map<string, PalItem[]>();
function txSearch(typed: string) {
  clearTimeout(txTimer);
  if (typed.length < 2) { txFor = ''; txHits = []; txBusy = false; return; }
  if (txCache.has(typed)) { txFor = typed; txHits = txCache.get(typed)!; txBusy = false; return; }
  txBusy = true;
  txTimer = setTimeout(async () => {
    let hits: PalItem[] = [];
    try {
      const res = await api('/search/transactions', { params: { query: amountQuery(typed), page: 1, limit: 8 } });
      hits = arr(res).map(g => keepTx(normGroup(g))).map((g): PalItem => {
        const s = g.splits[0] || {} as Partial<typeof g.splits[0]>, name = String(payeeOf(g).name || g.title || '');
        return { label: name, kind: 'Transaction', tx: g.id, amt: g.type === 'transfer' ? g.total : signed(g),
          sub: fmtDay(g.date) + (s.category ? ' · ' + s.category : '') + (g.splits.length === 1 && s.description && s.description !== name ? ' · ' + s.description : ''),
          run: () => { App.editTx(g.id); } };
      });
    } catch (e) { /* offline or signed out: the other results still work */ }
    txCache.set(typed, hits);
    if (el<HTMLInputElement>('palQ').value.trim() !== typed) return;
    txFor = typed; txHits = hits; txBusy = false; palFilter(true);
  }, 260);
}

const RECENT_MAX = 6;
const recents = (): PalItem[] => (LS.get('palRecent', []) as PalItem[]).filter(r => r && r.label && r.go);
function remember(it: PalItem) {
  if (!it.go || it.tx) return;
  const keep = { label: it.label, kind: it.kind, go: it.go, focus: it.focus };
  LS.set('palRecent', [keep, ...recents().filter(r => !(r.label === it.label && r.go === it.go))].slice(0, RECENT_MAX));
}

// keepIdx: results updated underneath (data or transactions arrived), so leave the highlight where it is
function palFilter(keepIdx?: boolean) {
  if (!keepIdx) showAnswer(false);
  const typed = el<HTMLInputElement>('palQ').value.trim(), q = typed.toLowerCase();
  const prev = keepIdx === true ? palShown[palIdx] : null;
  let shown: PalItem[];
  if (!q) {
    const rec: PalItem[] = recents().map(r => ({ ...r, sub: 'Recent' }));
    shown = rec.concat(palItems.filter(it => it.kind === 'Page' || it.kind === 'Action' || it.kind === 'Ask').filter(it => !rec.some(r => r.go === it.go && r.label === it.label)));
  } else {
    shown = palItems.map(it => ({ it, s: itemScore(it, q) - (it.low && q.length < 3 ? 50 : 0) })).filter(x => x.s > 0)
      .sort((a, b) => b.s - a.s).slice(0, 30).map(x => x.it);
    // A question goes first unless something matched it well
    if (q.includes(' ') && q.length > 6) shown.splice(palItems.some(it => itemScore(it, q) >= 28) ? Math.min(shown.length, 3) : 0, 0, { label: 'Ask: ' + typed, kind: 'Ask', go: '#/ask?q=' + encodeURIComponent(typed) });
    if (!keepIdx) txSearch(typed);
    if (txFor === typed) shown.push(...txHits);
    shown.push({ label: 'Search all transactions for “' + typed + '”', kind: 'Search', go: '#/transactions?search=' + encodeURIComponent(typed) });
  }
  palShown = shown;
  const at = prev ? palShown.indexOf(prev) : -1;
  palIdx = at >= 0 ? at : 0; drawPal();
}
function itemHtml(it: PalItem, i: number): Html {
  const right = it.tx ? html`<span class="num ${it.amt! < 0 ? 'neg' : it.amt! > 0 ? 'pos' : 'neutral'}">${it.amt! > 0 ? '+' : ''}${money(it.amt!)}</span>` : html`<span class="k">${it.kind}</span>`;
  return html`<div class="pal-item${i === palIdx ? ' on' : ''}" role="option" id="palopt${i}" aria-selected="${i === palIdx ? 'true' : 'false'}" data-i="${
    i}" data-ctx="${it.tx ? 'tx:' + it.tx : it.go || ''}" data-onmousemove="App.palHover(${i})" data-onclick="App.palRun(${i})"><span class="pal-main"><span class="pal-l">${it.kind === 'Category' ? catDot(it.label) : ''}${it.label}</span>${
    it.sub ? html`<span class="pal-sub">${it.sub}</span>` : ''}</span>${right}</div>`;
}
function drawPal() {
  const q = el<HTMLInputElement>('palQ').value.trim();
  const parts: Html[] = [];
  let lastGroup = '';
  palShown.forEach((it, i) => {
    const group = !q ? (it.sub === 'Recent' ? 'Recent' : 'Go to') : it.tx ? 'Transactions' : it.kind === 'Search' ? '' : 'Top results';
    if (group && group !== lastGroup) parts.push(html`<div class="pal-h">${group}</div>`);
    if (group) lastGroup = group;
    if (q && it.kind === 'Search' && txBusy) parts.push(html`<div class="pal-h">Transactions</div><div class="pal-item pal-wait"><span class="neutral"><span class="spin"></span>Searching transactions…</span></div>`);
    parts.push(itemHtml(it, i));
  });
  el('palList').innerHTML = String(htmlList(parts));
  const on = el('palList').querySelector('.on'); if (on) on.scrollIntoView({ block: 'nearest' });
  const qi = el<HTMLInputElement>('palQ'); if (on) qi.setAttribute('aria-activedescendant', on.id); else qi.removeAttribute('aria-activedescendant');   // a screen reader follows the highlighted result
}
function palHover(i: number) { if (i !== palIdx) { palIdx = i; drawPal(); } }
function palKey(e: KeyboardEvent) {
  if (!el('palAnswer').hidden) return;      // the results are out of sight: typing brings them back
  if (e.key === 'ArrowDown') { e.preventDefault(); palIdx = Math.min(palShown.length - 1, palIdx + 1); drawPal(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); palIdx = Math.max(0, palIdx - 1); drawPal(); }
  else if (e.key === 'Enter') { e.preventDefault(); palRun(palIdx); }
}
// Escape closes it from anywhere in it: an answer has links to step through, and on a touch screen the box gave up the keyboard.
// Once it is on its way out, the next Escape is for what opened under it, and one with a right-click menu open is the menu's.
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.documentElement.classList.contains('pal-open') && !document.querySelector('.ctx:not(.out)')) { e.preventDefault(); e.stopPropagation(); closePalette(); } }, true);
function palRun(i: number) {
  const it = palShown[i]; if (!it) return;
  if (it.kind === 'Ask') { remember(it); palAsk(new URLSearchParams((it.go || '').split('?')[1] || '').get('q') || ''); return; }
  closePalette(); remember(it);
  if (it.go) {
    const same = (location.hash || '#/') === it.go;
    if (!same) location.hash = it.go;
    if (it.focus) jumpTo(it.focus, same ? 0 : 4000);
  } else if (it.run) it.run();
}
/* ---------- Questions (features/ask.ts): the answer takes the place of the results until you type again ---------- */
let asked = 0;
function showAnswer(on: boolean) {
  asked++;
  const box = el('palAnswer'), q = el('palQ');
  box.hidden = !on; el('palList').hidden = on; q.setAttribute('aria-expanded', String(!on));
  if (on) q.removeAttribute('aria-activedescendant'); else box.replaceChildren();
}
// label: what the search box says, when an example was picked in another language than the one Money reads
async function palAsk(question: string, label = question) {
  const q = el<HTMLInputElement>('palQ'), box = el('palAnswer');
  clearTimeout(txTimer); q.value = label.trim(); showAnswer(true);
  if (question && matchMedia('(hover: none)').matches) q.blur();      // the phone's keyboard would cover the answer
  box.innerHTML = String(html`<p class="neutral"><span class="spin"></span>Working…</p>`);
  const n = asked; let out: Html;
  try { await loadLazy(); out = await App.askCard(question.trim()); } catch (e) { out = html`<p class="form-err">${errText(e)}</p>`; }
  if (n !== asked || el('palette').hidden) return;
  box.innerHTML = String(out); box.scrollTop = 0;
}
// A link or a transaction in an answer leaves the search
function palLeave(e: Event) { if ((e.target as Element).closest('a, button.row')) closePalette(); }
// Scroll to a part of a page once it has drawn (opening it if it's folded away), and flash it
function jumpTo(target: string, wait: number) {
  const t0 = Date.now();
  const look = () => {
    const box = target.startsWith('#') ? document.querySelector<HTMLElement>('#view ' + target) : document.querySelector<HTMLDetailsElement>('#view details[data-k="' + target + '"]');
    if (!box) { if (Date.now() - t0 < wait) setTimeout(look, 120); return; }
    if (box instanceof HTMLDetailsElement) box.open = true;
    box.classList.remove('pal-flash'); void box.offsetWidth; box.classList.add('pal-flash');   // (its scroll-margin keeps it clear of the title bar)
    box.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };
  setTimeout(look, wait ? 150 : 0);
}
// Closing plays the short out-motion first (money.css), if motion is allowed
let palOut: ReturnType<typeof setTimeout> | undefined;
function closePalette() {
  const p = el('palette'); if (p.hidden) return;
  clearTimeout(txTimer); document.documentElement.classList.remove('pal-open');
  if (p.contains(document.activeElement)) { (document.activeElement as HTMLElement).blur(); if (palOpener && palOpener.isConnected && palOpener.matches('a,button,[tabindex]')) palOpener.focus({ preventScroll: true }); }     // the keyboard goes with it, and focus goes back to what opened the search
  const hide = () => { p.hidden = true; p.classList.remove('out'); showAnswer(false); };
  if (getComputedStyle(p).animationName === 'none') return hide();
  p.classList.add('out'); clearTimeout(palOut); palOut = setTimeout(hide, 140);
}

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  openPalette,
  closePalette,
  palFilter,
  palKey,
  palRun,
  palHover,
  palAsk,
  palLeave,
  jumpTo,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
