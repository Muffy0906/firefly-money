import { noteActive } from '../core/autologout';
import { AuthError, CACHE, PAGES, api, clearCache, type ApiError } from '../core/api';
import { showLogin } from '../core/auth';
import { App, S, fmtD, fmtDate, isoDate } from '../core/base';
import { deviceName } from '../core/devicename';
import { toast } from '../core/dom';
import { LS, cmpVer } from '../core/helpers';
import { FX } from '../core/fx';
import { hapticLids } from '../core/haptics';
import { busyHere, route } from '../core/router';
import { PHOTO_KEY, applyCustom, applyLook, autoThemeNow, currentTheme, wearTheme } from '../core/themevars';
import { forgetPhoto, movePhoto } from './photosync';
import type { FFPreference, One } from '../core/firefly';

/* ---------- Settings that follow you between devices ----------
   The things ticked under Settings → Sync & data → What syncs are kept in one Firefly user preference, so every device signed
   in to the same Firefly sees them. The ticks are kept there too (syncPick), so they are the same everywhere; an unticked
   thing stays as each device has it, and its saved copy is left alone.
   All of them are one saved copy, so a device never just writes its own over it: it reads the copy first and merges, setting by
   setting (mergeSettings). When two devices changed the same setting, the latest change wins. */
type Keys = Record<string, unknown>;
// start: ticked until you change it. plain: what a setting never touched here stands for, so ticking can send that too
type Thing = { id: string, name: string, hint?: string, keys: string[], start: boolean, plain?: () => Keys };
const it = (id: string, name: string, keys: string[], hint?: string): Thing => ({ id, name, hint, keys, start: true });
const opt = (id: string, name: string, plain: () => Keys, hint?: string): Thing => ({ id, name, hint, keys: Object.keys(plain()), start: false, plain });
export const SYNC_ITEMS: [string, Thing[]][] = [
  ['Appearance', [
    opt('theme', 'Theme', () => ({ moneyTheme: autoThemeNow() ? 'auto' : currentTheme() }), 'The one you picked'),
    it('auto', 'Change theme by time of day', ['autoTheme']),
    it('colors', 'Custom colors', ['themeCustom'], 'Your own colors and glass for each theme'),
    opt('photo', 'Background photo', () => ({ bgPhotoId: '' }), 'For Frosted glass. Kept on your Money server.'),
    it('logos', 'Logos', ['logos', 'logoSites']),
    opt('size', 'Text size, corners and compact view', () => ({ textSize: 'm', corners: 'm', compact: false })),
    opt('focus', 'Focus mode', () => ({ focus: false })),
    opt('sky', 'Interstellar’s place and weather', () => ({ skyLoc: null, skyWx: 'off' })),
  ]],
  ['Pages', [
    it('overview', 'Overview cards', ['dash', 'insightsHidden', 'habits', 'scorecard']),
    it('menu', 'Menu and phone tabs', ['navHidden', 'navOrder', 'sidePos', 'tabs', 'scorecardPage']),
    opt('side', 'Collapsed sidebar', () => ({ sideMini: false, focusSide: true })),
    it('pages', 'Options on other pages', ['pageOpts', 'nwYears', 'nwMonths', 'budgetMonths', 'budgetOrder', 'catOrder', 'billsAll'], 'What you set under Customize, and how lists are ordered'),
    opt('views', 'Last used views', () => ({ billsView: 'list', fcBand: true, fundMonths: 6, recapSources: [] }), 'List or calendar in Bills, the forecast’s likely range and the like'),
  ]],
  ['Totals and plans', [
    it('lang', 'Language and formats', ['lang', 'locale']),
    it('totals', 'Budgets & totals', ['cycleDay', 'budgetAlert', 'skipOneOffs', 'hideInactive', 'workLens', 'workHours', 'workRate', 'workSkip'], 'Month start, budget warning and what counts'),
    opt('fx', 'Convert foreign currencies in totals', () => ({ fxConvert: true })),
    it('forecast', 'Forecast and loan plan', ['fcExclude', 'fcBuffer', 'fcDays', 'fcAccount', 'fcWhatIf', 'fcMonths', 'fcEveryday', 'fcSkipCats', 'fcLog', 'loanPlan']),
  ]],
  ['Your work', [
    it('saved', 'Drafts, saved reports and searches', ['drafts', 'savedReports', 'savedSearches']),
    it('todo', 'To do', ['reviewedAt', 'reviewed', 'filingOn', 'xferSkip', 'oddOk', 'stores', 'storeOsm'], 'What you have looked at, and the stores Money learned'),
    it('subs', 'Subscription choices', ['subsHidden', 'subsOff']),
    opt('recent', 'Recent entries and searches', () => ({ lastTx: {}, recentTx: [], palRecent: [] }), 'What Add and Search suggest first'),
  ]],
  ['Privacy and the app', [
    opt('privacy', 'Hide amounts', () => ({ privacy: false }), 'Hiding them on one device hides them on all'),
    opt('away', 'Hide when I leave the app', () => ({ privacyBg: false })),
    opt('out', 'Sign out automatically', () => ({ autoOut: 0 }), 'The same waiting time. Each device still counts its own.'),
    opt('touch', 'Haptics and single-key shortcuts', () => ({ haptics: true, keys: true })),
    it('used', 'Load my most-used pages ahead', ['mostUsed']),
    it('news', 'What’s new', ['seenVersion'], 'Seen on one device, seen on all'),
    opt('tips', 'Tips and cards you closed', () => ({ gsDone: [], gsHide: false, habitsHide: '', swipeHint: false })),
  ]],
];
const ITEMS = SYNC_ITEMS.flatMap(([, items]) => items);
export const SYNCED = [...ITEMS.flatMap(x => x.keys), 'syncPick'];
export const ticked = (x: Thing, pick: unknown) => { const p = pick as Record<string, boolean> | null | undefined; return p?.[x.id] ?? (p?.all || x.start); };      // all: Sync everything, also what a later version adds
export const allTicked = (pick: unknown) => ITEMS.every(x => ticked(x, pick));
export const usualTicks = (pick: unknown) => ITEMS.every(x => ticked(x, pick) === x.start);
export const syncCount = (pick: unknown) => ITEMS.filter(x => ticked(x, pick)).length + ' of ' + ITEMS.length;
// The settings that sync under these ticks
const syncedKeys = (pick: unknown) => [...ITEMS.filter(x => ticked(x, pick)).flatMap(x => x.keys), 'syncPick'];
// The theme is kept as plain text under its own name (core/themeedit.ts)
const read = (k: string): unknown => { if (k !== 'moneyTheme') return LS.get(k, undefined); try { return localStorage.getItem(k) ?? undefined; } catch (e) { return undefined; } };
function write(k: string, v: unknown) {
  if (k !== 'moneyTheme') return LS.set(k, v);
  try { localStorage.setItem(k, String(v)); } catch (e) { /* storage blocked */ }
}
const have = (keys: string[]): Keys => Object.fromEntries(keys.map(k => [k, read(k)]).filter(([, v]) => v !== undefined));
const PREF = 'money_settings', SOON = 400;
let timer: any = 0, applying = false, pulledAt = 0;
const syncOn = () => S.signedIn && !LS.get('syncOff', false);
const snapshot = () => have(syncedKeys(LS.get('syncPick')));
// Trying on a theme or arranging the Overview: other devices get it once you're done, not while you try things
const trying = () => !!S.dashEdit || document.documentElement.classList.contains('theme-edit');
function pushSoon(ms = SOON) {
  clearTimeout(timer);
  timer = setTimeout(() => { if (trying()) return pushSoon(1000); timer = 0; void pushPrefs(); }, ms);
}
// LS.set calls this for every setting it saves
function prefChanged(k: string) {
  // (picked while it isn't ticked: this device's own, not one to send once another device ticks it)
  if (k === PHOTO_KEY && !applying) { LS.set('photoNew', syncedKeys(LS.get('syncPick')).includes('bgPhotoId')); LS.set('photoGot', ''); if (photoOn()) pushSoon(); return; }
  if (applying || !syncedKeys(LS.get('syncPick')).includes(k)) return;
  LS.set('syncDirty', Date.now()); pushSoon();
}
// One at a time on this device, so a save never crosses with a fetch
let line: Promise<unknown> = Promise.resolve();
const inTurn = <T>(work: () => Promise<T>): Promise<T> => { const p = line.then(work); line = p.catch(() => {}); return p; };
type Saved = { t: number, by?: string, keys?: Keys };      // by: the device that saved it
async function readSaved(): Promise<Saved | null> {
  try {
    const r = await api<One<FFPreference>>('/preferences/' + PREF, { fresh: true }), d = r && r.data && r.data.attributes ? r.data.attributes.data as string | Saved : null;
    return typeof d === 'string' ? JSON.parse(d) : d;
  } catch (e) { if ((e as ApiError).status === 404) return null; throw e; }      // nothing saved yet
}
const syncFailed = (e: unknown) => { if (e instanceof AuthError) return void showLogin(e.message); S.syncError = (e as Error).message || 'Firefly didn’t accept the settings.'; };
const pushPrefs = (always = false): Promise<boolean> => inTurn(async () => {
  if (!syncOn()) return false;
  try {
    await photoFirst(); await send(await readSaved(), always); await photoToo(); return !S.syncError;
  } catch (e) { syncFailed(e); return false; }
});
// When the settings were last saved to Firefly, and by which device: the same on every device
function noteSync(t: number, by = '') {
  LS.set('syncLast', { t, by });
  const line = document.getElementById('syncStatus');
  if (line && syncOn() && !S.syncError) line.textContent = lastSynced();
}
function lastSynced(): string {
  const last = LS.get('syncLast', null) as { t: number, by: string } | null, t = last ? last.t : LS.get('syncAt', 0);
  if (!t) return 'Nothing synced yet.';
  const when = 'Last synced ' + fmtDate(isoDate(new Date(t))) + ' at ' + fmtD(new Date(t), { hour: 'numeric', minute: '2-digit' });
  return when + (last && last.by ? ' on ' + last.by : '') + '.';
}
// Saves this device's settings, with what other devices saved since the last sync merged in first
async function send(saved: Saved | null, always = false) {
  if (saved && saved.keys && +saved.t > +LS.get('syncAt', 0)) applyPrefs(saved);
  const dirty = LS.get('syncDirty', 0), keys = { ...saved?.keys, ...snapshot() };      // what doesn't sync here keeps its saved copy
  // Nothing new in it: not saved again, so the other devices aren't told for nothing
  if (!always && saved && saved.keys && same(keys, saved.keys)) { LS.set('syncAt', +saved.t); LS.set('syncBase', keys); LS.set('syncDirty', 0); S.syncError = ''; return; }
  const t = Math.max(Date.now(), (saved ? +saved.t || 0 : 0) + 1), by = deviceName(navigator.userAgent), data = JSON.stringify({ t, by, keys });      // always later than the copy it replaces, also when this device's clock is behind
  // keepCache: saving a setting doesn't change any numbers, so the saved responses stay good
  try { await api('/preferences/' + PREF, { method: 'PUT', body: { data }, keepCache: true }); }
  catch (e) { if (e instanceof AuthError || (e as ApiError).status === 401) throw e; await api('/preferences', { method: 'POST', body: { name: PREF, data }, keepCache: true }); }
  LS.set('syncAt', t); LS.set('syncBase', keys); S.syncError = ''; noteSync(t, by);
  if (LS.get('syncDirty', 0) === dirty) LS.set('syncDirty', 0);      // (something changed while it was saving goes next)
}
const photoOn = () => syncOn() && !window.MONEY_DEMO && syncedKeys(LS.get('syncPick')).includes('bgPhotoId');
// The background photo goes its own way (photosync.ts). When it can't, the settings still sync
let trouble = '';
async function photo() {
  trouble = ''; if (!photoOn() || trying()) return '';
  try {
    const did = await movePhoto();
    if (did === 'got' && !trying()) { applyCustom(); if (App.drawThemeCustom) App.drawThemeCustom(); }
    return did;
  } catch (e) { trouble = (e as Error).message; return ''; }
}
// A new one goes before the settings that name it, so the others never look for one that isn't there yet
const photoFirst = async () => { trouble = ''; if (LS.get('photoNew', false)) await photo(); };
async function photoToo() {
  if (!trouble && await photo() === 'sent') await send(await readSaved());
  if (trouble) S.syncError = trouble;
}
// Fetch the saved settings: newer than this device's → use them; this device has unsaved changes → send those
const syncPrefs = async () => { listen(); if (syncOn()) await inTurn(pull); };
async function pull() {
  if (!syncOn()) return;
  pulledAt = Date.now();
  if (!LS.get('syncBase', null) && LS.get('syncAt', 0) && !LS.get('syncDirty', 0)) LS.set('syncBase', snapshot());      // synced by a version that didn't keep it
  try {
    const saved = await readSaved(); S.syncError = '';
    if (saved) noteSync(+saved.t, saved.by);
    const what = syncDecision(saved, LS.get('syncDirty', 0), LS.get('syncAt', 0), Object.keys(snapshot()).length > 0);
    if (what === 'push' || (what === 'apply' && applyPrefs(saved!))) await send(saved);
    trouble = ''; await photoToo();
  } catch (e) { syncFailed(e); }
}
// What to do with the saved settings: the remote copy wins when it is newer than both this device's last sync and
// its unsaved change; this device's own changes (or settings with nothing saved yet) are sent instead.
export function syncDecision(remote: { t: number, keys?: Record<string, unknown> } | null, dirty: number, at: number, hasLocal: boolean): 'apply' | 'push' | 'none' {
  if (remote && remote.keys && +remote.t > Math.max(at, dirty)) return 'apply';
  if (dirty || (!remote && hasLocal)) return 'push';
  return 'none';
}
// Which synced settings differ between this device and the remote copy (a missing remote value counts as unset)
export function changedKeys(local: (k: string) => unknown, remote: Record<string, unknown>, keys: string[] = SYNCED): string[] {
  return keys.filter(k => JSON.stringify(remote[k] === undefined ? null : remote[k]) !== JSON.stringify(local(k) ?? null));
}
/* ---------- Merging what this device has with the saved copy ----------
   Compared with what both had at the last sync (base), a setting only one side changed is taken from that side. Lists of
   things with an id (drafts, saved reports, what-ifs), lists of marks, and groups of settings (loan plans by loan, page
   options by page) are merged piece by piece, so neither device's new draft is lost. Only when both changed the very same
   thing does the later one win. */
type Item = { id: string };
const MARKS = new Set(['reviewed', 'xferSkip', 'oddOk', 'subsHidden', 'subsOff', 'fcExclude', 'fcSkipCats', 'insightsHidden', 'navHidden', 'workSkip', 'gsDone']);      // plain lists whose order means nothing
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const isGroup = (v: unknown): v is Keys => !!v && typeof v === 'object' && !Array.isArray(v);
const isItems = (v: unknown): v is Item[] => Array.isArray(v) && v.every(x => isGroup(x) && 'id' in x);
function mergeItems(base: Item[], mine: Item[], saved: Item[], later: boolean): Item[] {
  const find = (l: Item[], id: string) => l.find(x => x.id === id);
  return [...saved, ...mine.filter(x => !find(saved, x.id))].flatMap(({ id }) => {
    const b = find(base, id), m = find(mine, id), s = find(saved, id);
    if (m && s) return [same(m, b) || (!same(s, b) && !later) ? s : m];
    return same(m || s, b) ? [] : [(m || s)!];      // unchanged and gone from one side: deleted there. New, or changed since: kept
  });
}
function mergeValue(base: unknown, mine: unknown, saved: unknown, later: boolean, marks = false): unknown {
  if (same(mine, saved) || same(mine, base)) return saved;
  if (same(saved, base)) return mine;
  if (marks && Array.isArray(mine) && Array.isArray(saved)) {
    const was = Array.isArray(base) ? base : [];
    return [...saved.filter(x => mine.includes(x) || !was.includes(x)), ...mine.filter(x => !saved.includes(x) && !was.includes(x))];
  }
  if (isItems(mine) && isItems(saved)) return mergeItems(isItems(base) ? base : [], mine, saved, later);
  if (isGroup(mine) && isGroup(saved)) {
    const was = isGroup(base) ? base : {}, out: Keys = {};
    new Set([...Object.keys(saved), ...Object.keys(mine)]).forEach(k => { const v = mergeValue(was[k], mine[k], saved[k], later); if (v !== undefined) out[k] = v; });
    return out;
  }
  return later ? mine : saved;
}
const newest = (a: unknown, b: unknown) => cmpVer(String(a), String(b)) > 0 ? a : b;
// later: this device's changes are newer than the saved copy
// own: what this device has of the things you collect, also where they weren't synced yet. Ticked on another device, both sides' are kept
const COLLECTED = ['drafts', 'savedReports', 'savedSearches', 'fcWhatIf', 'stores', ...MARKS];
export function mergeSettings(base: Keys, mine: Keys, saved: Keys, later: boolean, own: Keys = {}): Keys {
  // A setting is never unset, so one that a side doesn't have is one its version of Money doesn't know: the other side's stays
  const merge = (k: string) => k === 'seenVersion' && k in saved && k in mine ? newest(mine[k], saved[k]) : !(k in saved) ? mine[k] : !(k in mine) ? k in own ? mergeValue(undefined, own[k], saved[k], false, MARKS.has(k)) : saved[k] : mergeValue(base[k], mine[k], saved[k], later, MARKS.has(k));
  // The ticks first: they say which settings to take
  return Object.fromEntries(syncedKeys(merge('syncPick')).filter(k => k in mine || k in saved).map(k => [k, merge(k)]));
}
// Puts the saved settings in place here, merged with what this device hasn't sent yet. True when there is something to send
function applyPrefs(saved: Saved): boolean {
  const changed: string[] = [];
  const dirty = LS.get('syncDirty', 0), mine = snapshot();
  // No base yet (the first sync here): with nothing unsent, what's here is what was last synced; else all of it may be new
  const next = mergeSettings(LS.get('syncBase', null) || (dirty ? {} : mine), mine, saved.keys!, dirty > +saved.t, have(COLLECTED));
  applying = true;
  try {
    Object.entries(next).forEach(([k, v]) => { if (!same(v, read(k))) { changed.push(k); write(k, v); } });
    LS.set('syncAt', +saved.t); LS.set('syncBase', saved.keys);
  } finally { applying = false; }
  const unsent = Object.entries(snapshot()).some(([k, v]) => !same(v, saved.keys![k]));
  if (!unsent) LS.set('syncDirty', 0); else if (!dirty) LS.set('syncDirty', Date.now());      // still to send, also if that fails now
  if (changed.length) redraw(changed);
  return unsent;
}
// What arrived shows at once: the theme (unless the time of day picks it), colors, sizes, what is hidden, and the page
function redraw(changed: string[]) {
  const got = (...keys: string[]) => keys.some(k => changed.includes(k));
  if (changed.every(k => k === 'seenVersion' || k === 'bgPhotoId')) return;      // nothing on the page shows these
  if (got('lang') && !busyHere()) return void location.reload();      // read once at start (core/spanish.ts)
  if (got('moneyTheme', 'autoTheme', 'themeCustom') && !trying()) {
    const t = autoThemeNow() || (read('moneyTheme') as string | undefined);
    if (t && t !== currentTheme()) wearTheme(t);
    applyCustom();
  }
  if (got('textSize', 'corners', 'sidePos')) { applyLook(); dispatchEvent(new Event('resize')); }
  if (got('privacy', 'compact') && App.drawPrefs) App.drawPrefs();
  if (got('focus')) void App.focusMode(!!read('focus'));
  if (got('sideMini', 'focusSide')) App.foldSide();
  if (got('skyLoc', 'skyWx')) dispatchEvent(new Event('skyprefs'));
  if (got('autoOut')) noteActive();      // the time starts now, not when this device was last touched
  if (got('haptics')) hapticLids();
  if (got('hideInactive')) { CACHE.clear(); clearCache(); }      // the saved lists were cut to what counted before
  if (got('fxConvert')) { FX.missing.clear(); S.listsAt = 0; }
  S.pageKey = ''; PAGES.clear(); route({ quiet: true });
}
// Ticking something sends what this device has of it, and the others take that over
const pickSync = (id: string, on: boolean) => pick(ITEMS.filter(x => x.id === id), () => on);
const pickAll = (all: boolean) => pick(ITEMS, x => all || x.start, { all });
async function pick(items: Thing[], want: (x: Thing) => boolean, more: Record<string, boolean> = {}) {
  const was = LS.get('syncPick', {}), added = items.filter(x => want(x) && !ticked(x, was)), keys = added.flatMap(x => x.keys);
  added.forEach(x => Object.entries(x.plain?.() || {}).forEach(([k, v]) => { if (read(k) === undefined) write(k, v); }));
  const pic = items.find(x => x.id === 'photo'), dropped = !!pic && ticked(pic, was) && !want(pic);
  if (pic && added.includes(pic) && LS.get(PHOTO_KEY, '')) LS.set('photoNew', true);
  LS.set('syncPick', { ...was, ...more, ...Object.fromEntries(items.map(x => [x.id, want(x)])) });
  clearTimeout(timer); timer = 0;
  await inTurn(async () => {
    if (!syncOn()) return;
    try {
      const saved = await readSaved();
      if (saved && saved.keys) {
        // Its saved copy is from before: not newer than what is here, whatever the clocks say
        const base = LS.get('syncBase', null);
        if (base) LS.set('syncBase', { ...base, ...Object.fromEntries(keys.filter(k => k in saved.keys! && !COLLECTED.includes(k)).map(k => [k, saved.keys![k]])) });
        applyPrefs(saved);
      }
      await photoFirst(); await send(saved); if (dropped) await forgetPhoto(); await photoToo();
    } catch (e) { syncFailed(e); }
  });
  await route({ quiet: true });
}
function toggleSync(on: boolean) {
  LS.set('syncOff', !on); listen();
  if (on) syncPrefs().then(() => route());
}
async function syncNow() {
  const done = await pushPrefs(true);
  if (done) toast('Settings synced'); else if (S.syncError) toast('Couldn’t sync: ' + S.syncError, true);
  route();
}
/* ---------- At once ----------
   While Money is on screen it keeps a line open to its server (gateway/live.ts), which says when another device saved something.
   Off screen the line is closed; coming back opens it, and what was missed is fetched then. */
let live: EventSource | null = null, retry: any = 0, told: any = 0, tries = 0, heard = 0;
const hidden = () => document.visibilityState !== 'visible';
function hangUp() { live?.close(); live = null; clearTimeout(retry); retry = 0; clearTimeout(told); }
function listen() {
  if (!syncOn() || hidden() || window.MONEY_DEMO || typeof EventSource === 'undefined') return hangUp();
  if (live || retry) return;
  const s = live = new EventSource('/api/money-live');
  s.onopen = () => { heard = Date.now(); tries = 0; if (Date.now() - pulledAt > 5000) arrived(); };
  s.addEventListener('beat', () => { heard = Date.now(); });
  s.addEventListener('settings', () => { heard = Date.now(); arrived(); });
  // The browser calls again by itself after a lost connection, but not after a refusal (a proxy's 502 while the server restarts)
  s.onerror = () => { if (s.readyState !== 2 || live !== s) return; live = null; retry = setTimeout(() => { retry = 0; listen(); }, Math.min(3e5, 5000 * 2 ** tries++)); };
}
// Not under your fingers: what you are typing or trying on is finished first
function arrived() {
  clearTimeout(told);
  if (!syncOn()) return hangUp();
  const a = document.activeElement, typing = !!a && a.matches('input:not([type=checkbox]):not([type=radio]), textarea, select');
  if (trying() || typing || busyHere()) told = setTimeout(arrived, 2000); else void syncPrefs();
}
// A line that went silent without closing (the computer slept) is opened again
setInterval(() => { if (live && heard && Date.now() - heard > 70000) { hangUp(); heard = 0; } if (S.signedIn || live) listen(); }, 30000);
document.addEventListener('visibilitychange', () => {
  // Leaving: a change still waiting is sent now, while the app may
  if (hidden()) { if (timer && !trying()) { clearTimeout(timer); timer = 0; void pushPrefs(); } return hangUp(); }
  tries = 0; listen();
  if (Date.now() - pulledAt > 60000) arrived();
});

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  prefChanged,
  syncPrefs,
  toggleSync,
  pickSync,
  pickAll,
  syncNow,
  lastSynced,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
