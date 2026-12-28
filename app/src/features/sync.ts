import { AuthError, PAGES, api, type ApiError } from '../core/api';
import { showLogin } from '../core/auth';
import { App, S, fmtD, fmtDate, isoDate } from '../core/base';
import { deviceName } from '../core/devicename';
import { toast } from '../core/dom';
import { LS } from '../core/helpers';
import { route } from '../core/router';
import { applyCustom } from '../core/themevars';
import type { FFPreference, One } from '../core/firefly';

/* ---------- Settings that follow you between devices ----------
   The Overview layout and the choices below are kept in one Firefly user preference, so every device signed in to
   the same Firefly sees them. Your colours for each theme follow too; the theme itself, hide amounts and density stay with each device.
   All of them are one saved copy, so a device never just writes its own over it: it reads the copy first and merges, setting by
   setting (mergeSettings). When two devices changed the same setting, the latest change wins. */
export const SYNCED = ['dash', 'insightsHidden', 'fcExclude', 'skipOneOffs', 'hideInactive', 'billsAll', 'fcBuffer', 'fcDays', 'fcAccount', 'fcWhatIf',
  'fcMonths', 'fcEveryday', 'fcSkipCats', 'budgetMonths', 'budgetOrder', 'loanPlan', 'subsHidden', 'subsOff', 'nwYears', 'nwMonths', 'logos', 'logoSites', 'catOrder',
  'reviewedAt', 'reviewed', 'filingOn', 'cycleDay', 'budgetAlert', 'drafts', 'fcLog', 'savedReports', 'savedSearches', 'xferSkip', 'oddOk', 'themeCustom',
  'workLens', 'workHours', 'workRate', 'workSkip', 'pageOpts', 'locale', 'lang', 'habits', 'scorecard', 'scorecardPage', 'stores', 'storeOsm', 'mostUsed',
  'navHidden', 'sidePos', 'navOrder', 'tabs', 'autoTheme'];
const PREF = 'money_settings';
let timer: any = 0, applying = false, pulledAt = 0;
const syncOn = () => S.signedIn && !LS.get('syncOff', false);
function snapshot() {
  const keys: Record<string, unknown> = {};
  SYNCED.forEach(k => { const v = LS.get(k, undefined); if (v !== undefined) keys[k] = v; });
  return keys;
}
// LS.set calls this for every setting it saves
function prefChanged(k: string) {
  if (applying || !SYNCED.includes(k)) return;
  LS.set('syncDirty', Date.now());
  clearTimeout(timer); timer = setTimeout(pushPrefs, 1500);
}
type Keys = Record<string, unknown>;
type Saved = { t: number, by?: string, keys?: Keys };      // by: the device that saved it
async function readSaved(): Promise<Saved | null> {
  try {
    const r = await api<One<FFPreference>>('/preferences/' + PREF, { fresh: true }), d = r && r.data && r.data.attributes ? r.data.attributes.data as string | Saved : null;
    return typeof d === 'string' ? JSON.parse(d) : d;
  } catch (e) { if ((e as ApiError).status === 404) return null; throw e; }      // nothing saved yet
}
const syncFailed = (e: unknown) => { if (e instanceof AuthError) return void showLogin(e.message); S.syncError = (e as Error).message || 'Firefly didn’t accept the settings.'; };
async function pushPrefs(): Promise<boolean> {
  if (!syncOn()) return false;
  try { await send(await readSaved()); return true; } catch (e) { syncFailed(e); return false; }
}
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
async function send(saved: Saved | null) {
  if (saved && saved.keys && +saved.t > +LS.get('syncAt', 0)) applyPrefs(saved);
  const dirty = LS.get('syncDirty', 0), keys = snapshot();
  const t = Math.max(Date.now(), (saved ? +saved.t || 0 : 0) + 1), by = deviceName(navigator.userAgent), data = JSON.stringify({ t, by, keys });      // always later than the copy it replaces, also when this device's clock is behind
  // keepCache: saving a setting doesn't change any numbers, so the saved responses stay good
  try { await api('/preferences/' + PREF, { method: 'PUT', body: { data }, keepCache: true }); }
  catch (e) { if (e instanceof AuthError || (e as ApiError).status === 401) throw e; await api('/preferences', { method: 'POST', body: { name: PREF, data }, keepCache: true }); }
  LS.set('syncAt', t); LS.set('syncBase', keys); S.syncError = ''; noteSync(t, by);
  if (LS.get('syncDirty', 0) === dirty) LS.set('syncDirty', 0);      // (something changed while it was saving goes next)
}
// Fetch the saved settings: newer than this device's → use them; this device has unsaved changes → send those
async function syncPrefs() {
  if (!syncOn()) return;
  pulledAt = Date.now();
  if (!LS.get('syncBase', null) && LS.get('syncAt', 0) && !LS.get('syncDirty', 0)) LS.set('syncBase', snapshot());      // synced by a version that didn't keep it
  try {
    const saved = await readSaved(); S.syncError = '';
    if (saved) noteSync(+saved.t, saved.by);
    const what = syncDecision(saved, LS.get('syncDirty', 0), LS.get('syncAt', 0), Object.keys(snapshot()).length > 0);
    if (what === 'push' || (what === 'apply' && applyPrefs(saved!))) await send(saved);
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
const MARKS = new Set(['reviewed', 'xferSkip', 'oddOk', 'subsHidden', 'subsOff', 'fcExclude', 'fcSkipCats', 'insightsHidden', 'navHidden', 'workSkip']);      // plain lists whose order means nothing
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
// later: this device's changes are newer than the saved copy
export function mergeSettings(base: Keys, mine: Keys, saved: Keys, later: boolean): Keys {
  // A setting is never unset, so one that a side doesn't have is one its version of Money doesn't know: the other side's stays
  return Object.fromEntries(SYNCED.filter(k => k in mine || k in saved).map(k => [k, !(k in saved) ? mine[k] : !(k in mine) ? saved[k] : mergeValue(base[k], mine[k], saved[k], later, MARKS.has(k))]));
}
// Puts the saved settings in place here, merged with what this device hasn't sent yet. True when there is something to send
function applyPrefs(saved: Saved): boolean {
  let changed = false;
  const dirty = LS.get('syncDirty', 0), mine = snapshot();
  // No base yet (the first sync here): with nothing unsent, what's here is what was last synced; else all of it may be new
  const next = mergeSettings(LS.get('syncBase', null) || (dirty ? {} : mine), mine, saved.keys!, dirty > +saved.t);
  applying = true;
  try {
    Object.entries(next).forEach(([k, v]) => { if (!same(v, mine[k])) { changed = true; LS.set(k, v); } });
    LS.set('syncAt', +saved.t); LS.set('syncBase', saved.keys);
  } finally { applying = false; }
  const unsent = Object.entries(next).some(([k, v]) => !same(v, saved.keys![k]));
  if (!unsent) LS.set('syncDirty', 0);
  if (changed) { applyCustom(); S.pageKey = ''; PAGES.clear(); route({ quiet: true }); }
  return unsent;
}
function toggleSync(on: boolean) {
  LS.set('syncOff', !on);
  if (on) syncPrefs().then(() => route());
}
async function syncNow() {
  const done = await pushPrefs();
  if (done) toast('Settings synced'); else if (S.syncError) toast('Couldn’t sync: ' + S.syncError, true);
  route();
}
// Coming back to the app after a while picks up changes made on another device
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - pulledAt > 60000) syncPrefs(); });

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  prefChanged,
  syncPrefs,
  toggleSync,
  syncNow,
  lastSynced,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
