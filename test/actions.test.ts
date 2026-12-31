// The buttons, switches, keys and menus that aren't forms: each does what it says, on the demo's made-up data.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, S } from '../app/src/core/base';
import { NAV_GROUPS } from '../app/src/core/dom';
import { parseHash } from '../app/src/core/router';
import { rememberedSignIn, signIn, signOut, withAuth } from '../app/src/core/auth';
import { LS } from '../app/src/core/helpers';
import { readFileSync } from 'node:fs';
import { AuthError, CACHE, api } from '../app/src/core/api';
import { $, LSget, confirm, drawer, fail, freshApp, on, open, press, sent, startApp, stopApp, text, toastText, until, view, writes } from './support/app';

vi.setConfig({ testTimeout: 30000 });      // a busy computer is slower, not broken
beforeAll(startApp, 30000); afterAll(stopApp); beforeEach(freshApp);
const last = () => writes().at(-1)!;
const said = (msg: string) => until(() => toastText().includes(msg), msg);
// (jsdom has no form.field, so each is put on the form as well)
const formOf = (v: Record<string, string>) => { const f = document.createElement('form'); for (const [n, x] of Object.entries(v)) { const i = document.createElement('input'); i.name = n; i.value = x; f.append(i); Object.defineProperty(f, n, { value: i }); } return f as any; };
const look = () => document.documentElement;

describe('settings', () => {
  it('changes currencies, and offers to remove the rates that block turning one off', async () => {
    await open('settings?s=currencies'); await App.currency('EUR', 'enable'); await said('Enabled EUR'); expect(last().path).toBe('/currencies/EUR/enable');
    on('POST /currencies/EUR/primary', () => fail(404)); await App.currency('EUR', 'primary'); expect(last().path).toBe('/currencies/EUR/default');
    let refused = 0; on('POST /currencies/EUR/disable', () => refused++ ? {} : fail(409));
    S.rates = [{ id: '4', attributes: { from_currency_code: 'EUR', to_currency_code: 'USD' } }] as never;
    const p = App.currency('EUR', 'disable'); expect(await confirm()).toContain('EUR has 1 exchange rate'); await p; await said('Removed 1 rate and disabled EUR');
    expect(writes('/exchange-rates/4')[0].method).toBe('DELETE');
  });
  it('adds and removes a rate and a webhook, refusing what can’t work', async () => {
    await open('settings'); await App.addRate(formOf({ f: 'USD', t: 'USD', r: '1', d: '2026-10-01' })); expect(toastText()).toContain('two different currencies');
    await App.addRate(formOf({ f: 'EUR', t: 'USD', r: '1.1', d: '2026-10-01' })); expect(last()).toMatchObject({ path: '/exchange-rates', body: { from: 'EUR', to: 'USD', rate: '1.1' } });
    const r = App.deleteRate('4'); expect(await confirm()).toContain('Remove this exchange rate?'); await r; expect(last()).toMatchObject({ method: 'DELETE', path: '/exchange-rates/4' });
    const n = writes().length; await App.addHook(formOf({ t: 'Ping', u: 'ftp://x', w: 'A', r: 'B' })); expect(writes()).toHaveLength(n);
    await App.addHook(formOf({ t: 'Ping', u: 'https://example.com/x', w: 'A', r: 'B' })); expect(last()).toMatchObject({ path: '/webhooks', body: { url: 'https://example.com/x', active: true } });
    await App.toggleHook('1', false); expect(last()).toMatchObject({ method: 'PUT', body: { active: false } });
    const p = App.deleteHook('1'); await confirm(); await p; expect(last()).toMatchObject({ method: 'DELETE', path: '/webhooks/1' });
  });
  it('keeps menu order, hidden pages, tabs, text size and corners, and resets them', async () => {
    await open('settings?s=menu'); App.toggleNavPage('forecast', false); expect(LSget('navHidden')).toEqual(['forecast']);
    const g = NAV_GROUPS.map(x => x[1].filter(Boolean)).find(x => x.length > 1)!; App.moveNavPage(g[1], -1); expect(LSget('navOrder').slice(-g.length)).toEqual([g[1], g[0], ...g.slice(2)]);
    App.setTab('0', 'bills'); expect(LSget('tabs')[0]).toBe('bills');
    App.setLook('textSize', 'l'); App.setLook('corners', 'nonsense'); expect([LSget('textSize'), LSget('corners')]).toEqual(['l', null]);
    App.setSidePos('right'); expect(LSget('sidePos')).toBe('right');
    App.resetLook(); expect([LSget('textSize'), LSget('sidePos'), LSget('navHidden'), LSget('tabs')[0]]).toEqual(['m', 'right', ['forecast'], 'bills']);      // the menu stays
    App.resetMenu(); expect([LSget('sidePos'), LSget('navHidden'), LSget('navOrder'), LSget('tabs')]).toEqual(['left', [], [], ['', 'transactions', 'budgets']]);
  });
  it('colours a theme, and puts it back', async () => {
    App.setTheme('dark'); await open('settings?s=look'); App.themeVar('accent', '#336699'); expect(LSget('themeCustom').dark).toEqual({ accent: '#336699' });
    App.resetThemeCustom(); expect(LSget('themeCustom').dark).toBeUndefined();
    App.setTheme('frosted'); App.themeScene('coast'); expect(LSget('themeCustom').frosted.scene).toBe('coast');
    const r = document.createElement('input'), wrap = document.createElement('div'); r.value = '40'; wrap.append(r, document.createElement('output')); App.themeRange('frost', r); expect(text(wrap)).toBe('40%');
    App.autoSet('on', true); expect(LSget('autoTheme')).toMatchObject({ on: true }); App.setTheme('rose'); expect(LSget('autoTheme').on).toBe(false);
  });
  it('tries a theme on without keeping it, until saved', async () => {
    App.setTheme('light'); App.tryTheme('dark'); expect(look().dataset.theme).toBe('dark'); expect(localStorage.getItem('moneyTheme')).toBe('light'); expect($('themeDock')).toBeTruthy(); expect(look().classList).toContain('theme-edit');
    App.cancelTheme(); expect(look().dataset.theme).toBe('light'); await until(() => !$('themeDock'), 'switcher gone'); expect(look().classList).not.toContain('theme-edit');
    App.tryTheme('dark'); App.saveTheme(); expect(localStorage.getItem('moneyTheme')).toBe('dark');
  });
  it('syncs what is ticked, and leaves the saved copy of the rest alone', async () => {
    const PREF = '/preferences/money_settings', stored = async () => { const r = await api<{ data: { attributes: { data: string } } }>(PREF, { fresh: true }); return JSON.parse(r.data.attributes.data) as { t: number, keys: Record<string, unknown> }; };
    const tick = (id: string) => view().querySelector<HTMLInputElement>('input[data-sync="' + id + '"]')!.checked;
    App.setTheme('dark'); await open('settings?s=data'); expect([tick('theme'), tick('lang')]).toEqual([false, true]);
    await App.syncNow(); expect((await stored()).keys.moneyTheme).toBeUndefined();
    await App.pickSync('theme', true); expect((await stored()).keys).toMatchObject({ moneyTheme: 'dark', syncPick: { theme: true } });
    await App.pickSync('size', true); expect((await stored()).keys).toMatchObject({ textSize: 'm', compact: false });      // never set here: what it stands for
    await App.pickSync('theme', false); App.setTheme('light'); await App.syncNow(); expect((await stored()).keys.moneyTheme).toBe('dark');
    await App.pickAll(true); expect([tick('theme'), tick('out'), tick('focus')]).toEqual([true, true, true]); expect((await stored()).keys).toMatchObject({ moneyTheme: 'light', autoOut: 0, focus: false, syncPick: { out: true } });
    await App.pickAll(false); expect([tick('theme'), tick('out'), tick('lang')]).toEqual([false, false, true]);
  });
  it('puts what another device saved in place, and saves nothing when nothing changed', async () => {
    const PREF = '/preferences/money_settings', puts = () => sent.filter(x => x.method !== 'GET' && (x.path === PREF || x.body?.name === 'money_settings')).length;
    App.setTheme('light'); await open('settings?s=data'); await App.pickSync('theme', true);
    const save = (t: number, more: Record<string, unknown>) => api(PREF, { method: 'PUT', body: { data: JSON.stringify({ t, by: 'Phone', keys: { syncPick: { theme: true, size: true, privacy: true, out: true }, ...more } }) } });
    await save(Date.now() + 5000, { moneyTheme: 'nord', compact: true, privacy: true, autoOut: 15 });
    const n = puts(); await App.syncPrefs(); expect(look().dataset.theme).toBe('nord'); expect(localStorage.getItem('moneyTheme')).toBe('nord');
    expect([look().classList.contains('compact'), look().classList.contains('privacy')]).toEqual([true, true]);
    expect(LSget('autoOut')).toBe(15); expect(Date.now() - LSget('activeAt')).toBeLessThan(5000); expect($('login').hidden).toBe(true);      // starts counting now
    await App.syncPrefs(); expect(puts() - n).toBeLessThanOrEqual(1);
    look().classList.remove('compact', 'privacy');
  });
  it('sends a background photo to Money’s server, and fetches the one picked on another device', async () => {
    let kept = 'AAAA', id = 'one', fails = false; const calls: string[] = [], pic = (b: string) => 'data:image/jpeg;base64,' + b;
    on(/ \/api\/money-photo$/, x => {
      calls.push(x.method); if (fails) return fail(507);
      return x.method === 'PUT' ? { id } : x.method === 'DELETE' ? new Response(null, { status: 204 }) : new Response(Uint8Array.from(atob(kept), c => c.charCodeAt(0)), { status: 200, headers: { 'Content-Type': 'image/jpeg', 'X-Photo': id } });
    });
    await open('settings?s=data'); LS.set('bgPhoto', pic('BBBB')); await App.syncNow(); expect(calls).toEqual([]);      // not ticked
    await App.pickSync('photo', true); expect(calls).toEqual(['PUT']); expect([LSget('bgPhotoId'), LSget('photoNew')]).toEqual(['one', false]);
    const stored = async () => JSON.parse((await api<{ data: { attributes: { data: string } } }>('/preferences/money_settings', { fresh: true })).data.attributes.data).keys;
    expect((await stored()).bgPhotoId).toBe('one'); expect(JSON.stringify(await stored())).not.toContain('BBBB');
    id = 'two'; kept = 'CCCC'; await api('/preferences/money_settings', { method: 'PUT', body: { data: JSON.stringify({ t: Date.now() + 5000, keys: { ...await stored(), bgPhotoId: 'two' } }) } });
    await App.syncPrefs(); await App.syncPrefs(); expect(calls).toEqual(['PUT', 'GET']); expect(LSget('bgPhoto')).toBe(pic('CCCC'));
    fails = true; LS.set('bgPhoto', pic('DDDD')); LS.set('budgetAlert', 70); await App.syncNow(); expect(S.syncError).toContain('background photo'); expect((await stored()).budgetAlert).toBe(70);      // the rest still syncs
    fails = false; id = 'three'; await App.syncNow(); expect([S.syncError, (await stored()).bgPhotoId]).toEqual(['', 'three']);
    await App.pickSync('photo', false); expect(calls.at(-1)).toBe('DELETE'); expect(LSget('bgPhoto')).toBe(pic('DDDD'));
  });
  it('takes the photo another device ticked, also after picking one of its own while it wasn’t', async () => {
    const calls: string[] = [], pic = (b: string) => 'data:image/jpeg;base64,' + b;
    on(/ \/api\/money-photo$/, x => { calls.push(x.method); return x.method === 'PUT' ? { id: 'mine' } : new Response(Uint8Array.from(atob('CCCC'), c => c.charCodeAt(0)), { status: 200, headers: { 'X-Photo': 'theirs' } }); });
    await open('settings?s=data'); LS.set('bgPhoto', pic('BBBB')); await App.syncNow();
    await api('/preferences/money_settings', { method: 'PUT', body: { data: JSON.stringify({ t: Date.now() + 5000, keys: { syncPick: { photo: true }, bgPhotoId: 'theirs' } }) } });
    await App.syncPrefs(); expect(calls).toEqual(['GET']); expect([LSget('bgPhoto'), LSget('photoGot')]).toEqual([pic('CCCC'), 'theirs']);
  });
  it('counts afresh when another device leaves out closed accounts', async () => {
    await open('settings?s=data'); await App.syncNow(); await api('/transactions', { params: { start: '2026-09-01', end: '2026-09-30' } }); const kept = () => [...CACHE.keys()].some(k => k.includes('2026-09-01'));
    expect(kept()).toBe(true); await api('/preferences/money_settings', { method: 'PUT', keepCache: true, body: { data: JSON.stringify({ t: Date.now() + 5000, keys: { hideInactive: true } }) } });
    await App.syncPrefs(); expect(LSget('hideInactive')).toBe(true); expect(kept()).toBe(false);
  });
  it('opens What syncs from the search', async () => {
    const at = readFileSync('app/src/features/palette.ts', 'utf8').match(/\['What syncs', '[^']*', '([^']+)'\]/)![1];
    await open('settings?s=data'); expect(view().querySelector('details[data-k="' + at + '"]')).not.toBeNull();
  });
  it('copies a look and pastes it back', async () => {
    let clip = ''; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => { clip = t; } } });
    await open('settings?s=look'); App.setLook('textSize', 'l'); App.lookCopy(); await said('Look copied'); App.setLook('textSize', 'm');
    $<HTMLTextAreaElement>('look-paste').value = clip; App.lookPaste(); expect(LSget('textSize')).toBe('l');
    $<HTMLTextAreaElement>('look-paste').value = '{}'; App.lookPaste(); expect(toastText()).toContain('isn’t a saved look');
  });
  it('finds a place for the sky, and forgets it', async () => {
    App.setTheme('interstellar'); await open('settings?s=look'); on('GET /api/geo', () => ({ results: [{ name: 'Springfield', country: 'Nowhere', latitude: 10.04, longitude: 20.06 }] }));
    App.skySearch('spring'); await until(() => view().querySelector('.sky-pick')); App.skyPick('0'); expect(LSget('skyLoc')).toEqual({ name: 'Springfield, Nowhere', lat: 10, lon: 20.1 });
    App.skyWeather('rain'); expect(LSget('skyWx')).toBe('rain'); App.skyClear(); expect(LSget('skyLoc')).toBeNull();
  });
  it('remembers which account each Wallet card goes to', async () => {
    on('GET /api/money-ingest', () => ({ key: 'made-up-key' })); on('GET /preferences/money_cards', () => ({ data: { attributes: { data: JSON.stringify({ cards: { 'Blue Card': '3' }, unmatched: ['Green Card'] }) } } }));
    S.freshAfter = Date.now() + 1; await open('settings?s=applepay'); await until(() => text(view()).includes('Green Card'));
    await App.setCardAccount(1, '4'); expect(JSON.parse(last().body.data)).toMatchObject({ cards: { 'Blue Card': '3', 'Green Card': '4' }, unmatched: [] });
    await App.removeCard(0); expect(JSON.parse(last().body.data).cards['Blue Card']).toBeUndefined();
    await App.setApplePayTag(false); expect(JSON.parse(last().body.data).applePayTag).toBe(false);
  });
});

describe('forecast and loans', () => {
  it('adds a what-if, takes it away, and leaves an event out', async () => {
    await open('forecast'); App.fcWhatIfAdd(formOf({ amount: '', label: 'Sofa', date: '2026-11-02', sign: '-1', repeat: 'once' })); expect(toastText()).toContain('above zero');
    App.fcWhatIfAdd(formOf({ amount: '300', label: 'Sofa', date: '2026-11-02', sign: '-1', repeat: 'once' })); await until(() => text(view()).includes('Sofa'));
    const [w] = LSget('fcWhatIf'); expect(w).toMatchObject({ amount: -300, label: 'Sofa' }); App.fcWhatIfDel(w.id); expect(LSget('fcWhatIf')).toEqual([]);
    App.fcToggle('x', false); expect(LSget('fcExclude')).toEqual(['x']); App.fcToggle('x', true); expect(LSget('fcExclude')).toEqual([]);
  });
  it('keeps the months, categories, buffer and band it is based on', async () => {
    await open('forecast'); App.fcCat('Dining'); App.fcBuffer('-5'); App.fcBand(false); App.fcEveryday(false);
    expect([LSget('fcSkipCats'), LSget('fcBuffer'), LSget('fcBand'), LSget('fcEveryday')]).toEqual([['Dining'], 0, false, false]);
    App.fcMonth('2026-08'); await until(() => LSget('fcMonths')?.length); expect(LSget('fcMonths')).not.toContain('2026-08'); App.fcMonthsReset(); expect(LSget('fcMonths')).toEqual([]);
    App.fcExpect('Island Air', '900'); expect(view().querySelector<HTMLFormElement>('form.whatif')!.elements).toMatchObject({ label: { value: 'Island Air' }, amount: { value: '900' } });
    App.fcSet('days', '60'); expect(location.hash).toContain('days=60');
  });
  it('plans the loans', async () => {
    await open('loans'); App.loanSet('extra', '200'); App.loanSet('strategy', 'avalanche'); expect(LSget('loanPlan')).toMatchObject({ extra: 200, strategy: 'avalanche' });
    App.loanFixed('12'); expect(LSget('loanPlan').fixed['12']).toBe(true); App.loanReset(); expect(LSget('loanPlan')).toMatchObject({ extra: 0, strategy: 'snowball', fixed: { 12: true } });
  });
});

describe('to do and reports', () => {
  it('makes one transfer of a matching expense and income', async () => {
    await open('review'); await until(() => $('tdPairs')); const id = /mergeTransfer\('([^']+)'/.exec($('tdPairs').innerHTML)![1];
    const p = App.mergeTransfer(id); await confirm(); await p; const [out, inn] = id.split(':');
    expect(writes('/transactions')[0].body.transactions[0]).toMatchObject({ type: 'transfer', source_id: '1', destination_id: '2', amount: '250' });
    // The two are gone from the page at once, and from Firefly when Undo is over
    expect(text($('undo'))).toContain('Transfer made'); expect($('tdPairs')?.innerHTML || '').not.toContain(id); expect(writes().map(x => x.method)).toEqual(['POST']);
    await S.undoCommit!(); expect(writes().slice(1).map(x => x.method + ' ' + x.path)).toEqual(['DELETE /transactions/' + out, 'DELETE /transactions/' + inn]);
  });
  it('takes the attached files along into the transfer, and Undo takes the transfer back', async () => {
    await open('review'); await until(() => $('tdPairs')); const id = /mergeTransfer\('([^']+)'/.exec($('tdPairs').innerHTML)![1], [out, inn] = id.split(':');
    on('GET /transactions/' + out + '/attachments', () => ({ data: [{ id: '7', attributes: { filename: 'slip.pdf', title: 'Slip' } }] })); on('GET /attachments/7/download', () => new Response('x'));
    let p = App.mergeTransfer(id); await confirm(); await p;
    expect(writes('/attachments')[0].body).toMatchObject({ filename: 'slip.pdf', title: 'Slip', attachable_type: 'TransactionJournal' }); expect(writes('/attachments/1/upload')).toHaveLength(1);
    $('undo').querySelector('button')!.click(); await until(() => last().method === 'DELETE'); await said('Restored');
    expect(writes().filter(x => x.method === 'DELETE')).toHaveLength(1); expect(['/transactions/' + out, '/transactions/' + inn]).not.toContain(last().path);
    // A file that can't be copied: the transfer goes again and the two stay
    await until(() => $('tdPairs')?.innerHTML.includes(id)); on('GET /attachments/7/download', () => fail(500)); sent.length = 0;
    p = App.mergeTransfer(id); await confirm(); await p; expect(writes().map(x => x.method)).toEqual(['POST', 'DELETE']); expect(toastText()).toContain('nothing was changed');
  });
  it('leaves a pair alone when told to', async () => {
    await open('review'); await until(() => $('tdPairs')); const id = /skipPair\('([^']+)'/.exec($('tdPairs').innerHTML)![1];
    App.skipPair(id); expect(LSget('xferSkip')).toEqual([id]); expect($('tdPairs')).toBeNull(); App.reviewAll(); expect(LSget('reviewedAt')).toMatch(/^2026-10/);
  });
  it('saves a report, compares, and exports it', async () => {
    let name = ''; URL.createObjectURL = () => 'blob:x'; URL.revokeObjectURL = () => {}; HTMLAnchorElement.prototype.click = function () { name = this.download; };
    await open('reports'); App.reportSaveOpen(); expect($('savedReports').hidden).toBe(false); App.reportCustom(); expect($('reportRange').hidden).toBe(false);
    App.saveReport(formOf({ n: 'Monthly look' })); const [r] = LSget('savedReports'); expect(r).toMatchObject({ name: 'Monthly look', q: 'preset=this-month' });
    App.reportCsv(); expect(name).toBe('money-report-2026-10-20.csv'); App.deleteReport(r.id); expect(LSget('savedReports')).toEqual([]);
    App.reportCompare('year'); expect(parseHash().q.cmp).toBe('year');
  });
});

describe('customizing the Overview', () => {
  const order = () => [...document.querySelectorAll<HTMLElement>('#dash [data-w]')].map(w => w.dataset.w!);
  it('hides, adds, moves and resizes cards, and can cancel or start over', async () => {
    await open(''); App.dashEdit(true); await until(() => document.querySelector('#dash.editing')); const was = order(), k = was[1];
    App.dashMove(k, -1); await until(() => order()[0] === k); App.dashHide(k); await until(() => !order().includes(k)); expect(LSget('dash').hidden).toContain(k);
    App.dashHide(k); await until(() => order().at(-1) === k); App.dashSize(k); expect(LSget('dash').size[k]).toBeTruthy();
    App.dashOpts(k); expect(S.dashOptsOpen).toBe(k); App.dashCancel(); await until(() => !document.querySelector('#dash.editing')); expect(LSget('dash')).toEqual({});
    App.dashCols('3'); expect(LSget('dash').cols).toBe(3); App.dashReset(); expect(LSget('dash')).toEqual({});
  });
  it('keeps what a page’s Customize sheet sets, and puts it back on Cancel', async () => {
    await open('piggy'); App.pageCustomize('piggy'); expect(text(drawer())).toContain('Customize'); App.pageSet('piggy', 'style', 'bar'); expect(LSget('pageOpts').piggy).toEqual({ style: 'bar' });
    App.pageCancel('piggy'); expect(LSget('pageOpts').piggy).toBeUndefined(); App.pageCustomize('piggy'); App.pageSet('piggy', 'style', 'bar'); App.pageReset('piggy'); expect(LSget('pageOpts').piggy).toBeUndefined();
  });
});

describe('a transaction', () => {
  const first = () => view().querySelector<HTMLElement>('tr[data-gid]')!.dataset.gid!;
  it('is copied, refunded and kept as a draft', async () => {
    await open('transactions?type=withdrawal'); await App.editTx(first()); await until(() => S.form?.id); App.duplicateTx(); expect(S.form).toMatchObject({ id: '', date: '2026-10-20' });
    App.refundTx(); expect(S.form.type).toBe('deposit'); expect(S.form.splits[0]).toMatchObject({ tags: 'Refund' }); expect(S.form.splits[0].description).toMatch(/^Refund: /);
    App.saveDraft(); const [d] = LSget('drafts'); App.openDraft(d.id); expect(S.form).toMatchObject({ draft: d.id, type: 'deposit' }); App.deleteDraft(d.id); expect(LSget('drafts')).toEqual([]); expect(writes()).toEqual([]);
  });
  it('asks before throwing away what was typed', async () => {
    await open('transactions'); await App.newTx(); await until(() => $('txForm')); const a = document.querySelector<HTMLInputElement>('#txForm [data-k="amount"]')!; a.value = '12';
    let p = App.closeDrawerAsk(); expect(await confirm(false)).toContain('Discard this transaction?'); await p; expect(drawer().classList.contains('open')).toBe(true);
    p = App.closeDrawerAsk(); await confirm(); await p; expect(drawer().classList.contains('open')).toBe(false);
  });
  it('is deleted only once Undo has passed', async () => {
    await open('transactions'); const id = first(); App.softDeleteTx([id]); expect(view().querySelector('tr[data-gid="' + id + '"]')).toBeNull(); expect(writes()).toEqual([]); expect($('undo').hidden).toBe(false);
    $('undo').querySelector('button')!.click(); await until(() => view().querySelector('tr[data-gid="' + id + '"]')); expect(writes()).toEqual([]);
    App.softDeleteTx([id]); await S.undoCommit!(); expect(writes().map(x => x.method + ' ' + x.path)).toEqual(['DELETE /transactions/' + id]);
  });
  it('more of the list loads as you scroll, and a failed page can be retried', async () => {
    S.all = true; await open('transactions'); const rows = () => view().querySelectorAll('tr[data-gid]').length, n = rows(); expect(await App.feedMore()).toBe(true); expect(rows()).toBeGreaterThan(n);
    on('GET /transactions', () => fail(422)); expect(await App.feedMore()).toBe(false); expect(text($('feedMore'))).toBe('Couldn’t load more. Try again');
  });
});

describe('keys, menus and the calendar', () => {
  it('moves through the list and opens, selects and hides by key', async () => {
    await open('transactions'); press('j'); press('j'); press('k'); const row = view().querySelector<HTMLElement>('tr.kfocus')!; expect(row).toBe(view().querySelector('tr[data-gid]'));
    press('x'); expect(row.querySelector<HTMLInputElement>('input[data-sel]')!.checked).toBe(true); press('x');
    press('p'); expect(look().classList.contains('privacy')).toBe(true); press('p'); expect(look().classList.contains('privacy')).toBe(false);
    press('Enter'); await until(() => S.form?.id === row.dataset.gid); App.closeDrawer(); press('Escape'); expect(view().querySelector('.kfocus')).toBeNull();
    press('?'); expect(text(drawer())).toContain('Keyboard shortcuts'); App.closeDrawer(); localStorage.setItem('money.keys', 'false'); press('?'); expect(drawer().classList.contains('open')).toBe(false);
  });
  const menu = (t: Element) => {
    document.dispatchEvent(new Event('scroll')); dispatchEvent(new Event('scroll')); vi.setSystemTime(Date.now() + 2000);
    t.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); return [...document.querySelectorAll('.ctxmenu button')].map(text);
  };
  it('right-click offers what fits the thing under it', async () => {
    await open('transactions?type=withdrawal'); const tx = menu(view().querySelector('tr[data-gid] .desc')!); expect(tx).toEqual(expect.arrayContaining(['Open', 'Again', 'Copy amount', 'Delete']));
    await open('accounts'); expect(menu(view().querySelector('[data-onclick*="#/account/1\'"]')!)).toEqual(expect.arrayContaining(['Open', 'Add transaction', 'Reconcile', 'Edit', 'Delete']));
    await open('piggy'); const items = menu(view().querySelector('section.panel h2:not(.x)')!); expect(items.length).toBeGreaterThan(0);
    await open('rules'); expect(menu(view().querySelector('[data-onclick*="ruleForm(\'2\')"]')!)).toEqual(expect.arrayContaining(['Run…', 'Edit', 'Delete']));
    await open('categories'); expect(menu(view().querySelector('a[href*="category="]')!)).toEqual(['Show transactions', 'Add transaction', 'Edit', expect.stringMatching(/^Copy “/), 'Copy details', 'Delete']);
    expect(menu(view())).toEqual(expect.arrayContaining(['Add transaction', 'Search', 'Hide amounts', 'Settings']));
    press('Escape', document.querySelector('.ctxmenu button')!); expect(document.querySelector('.ctx')).toBeNull();
  });
  const pick = (label: string) => [...document.querySelectorAll<HTMLElement>('.ctxmenu button')].find(b => text(b).startsWith(label))!.click();
  it('copies any words shown, and all that is known about a transaction', async () => {
    const copied: string[] = []; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (s: string) => { copied.push(s); } } });
    await open('transactions?type=withdrawal'); const row = view().querySelector('tr[data-gid]')!, g = S.txMeta[(row as HTMLElement).dataset.gid!].g, sp = g.splits[0];
    sp.notes = 'Sample note'; sp.tags = ['Sample tag'];
    menu(row.querySelector('.desc')!); pick('Copy “'); menu(row.querySelector('.catcol span')!); pick('Copy “'); menu(row.querySelector('.desc')!); pick('Copy details');
    expect(copied.slice(0, 2)).toEqual([sp.description, sp.category]);
    for (const x of [sp.description, 'Date: ', 'From: ' + sp.source_name, 'To: ' + sp.destination_name, 'Category: ' + sp.category, 'Tags: Sample tag', 'Notes: Sample note']) expect(copied[2]).toContain(x);
    // While amounts are hidden, none is written on the menu
    const p = document.createElement('p'); p.textContent = 'About $12 left'; view().append(p); localStorage.setItem('money.privacy', 'true');
    expect(menu(p)).toContain('Copy text'); localStorage.removeItem('money.privacy'); expect(menu(p)).toContain('Copy “About $12 left”');
  });
  it('right-click knows days, months, and things a row only mentions', async () => {
    await open('transactions'); const head = view().querySelector<HTMLElement>('tr.dayhead')!, day = head.dataset.day!;
    expect(menu(head.querySelector('.dl')!)).toEqual(['Show this day’s transactions', 'Add transaction on this day', 'Copy date', 'Copy details']);
    pick('Add transaction on this day'); await until(() => $('txForm')); expect(S.form.date).toBe(day); App.closeDrawer();
    const mo = document.createElement('article'); mo.dataset.ctx = 'month:2026:9'; mo.innerHTML = '<h2>October 2026</h2>'; view().append(mo);      // (a card of the Timeline)
    expect(menu(mo.firstElementChild!)).toEqual(expect.arrayContaining(['Show transactions', 'Show overview', 'Show report'])); pick('Show transactions'); expect(location.hash).toBe('#/transactions?start=2026-10-01&end=2026-10-31');
    await open('forecast'); const pay = menu(view().querySelector('tr[data-ctx^="#/account/"] .desc')!); expect(pay).toEqual(expect.arrayContaining(['Open account', 'Edit account', 'Leave out of the forecast'])); expect(pay).not.toContain('Delete');
    await open('categories'); const cat = view().querySelector('a[href*="category="]')!; menu(cat); pick('Add transaction'); await until(() => $('txForm')); expect(S.form.splits[0].category).toBe(text(cat)); App.closeDrawer();
  });
  it('right-click has a row’s own buttons too, each once', async () => {
    await open('review'); const items = menu(view().querySelector('.td-odd .desc')!); expect(items).toEqual(expect.arrayContaining(['Open', 'Looks right', 'Delete'])); expect(new Set(items).size).toBe(items.length);
    // "Everything else" stands for many categories, so it offers none of them
    const d = document.createElement('div'); d.className = 'list'; d.innerHTML = '<div class="row"><span class="name">Two</span><a href="#/transactions?category=1">a</a><a href="#/transactions?category=2">b</a></div>'; view().append(d);
    expect(menu(d.querySelector('.name')!)).not.toContain('Edit');
  });
  it('picks a date', () => {
    const i = document.createElement('input'); i.type = 'date'; i.value = '2026-10-20'; view().append(i); i.click(); const pop = $('calpop'); expect(pop.hidden).toBe(false); expect(text(pop)).toContain('October 2026');
    pop.querySelector<HTMLElement>('[data-nav="1"]')!.click(); expect(text(pop)).toContain('November 2026'); pop.querySelector<HTMLElement>('[data-d="2026-11-05"]')!.click(); expect(i.value).toBe('2026-11-05'); expect(pop.hidden).toBe(true);
    i.click(); press('Escape'); expect(pop.hidden).toBe(true);
  });
  it('tells the year in cards, one at a time on a phone', async () => {
    await open('').catch(() => {}); history.replaceState(null, '', '#/year?y=2025'); S.pageKey = ''; await App.reload(); await until(() => $('story')); const cards = [...$('story').querySelectorAll('.st-card')], at = () => cards.findIndex(c => c.classList.contains('on'));
    App.yearPlay(0); App.yearStep(1); expect(at()).toBe(1); press('ArrowLeft'); expect(at()).toBe(0); App.yearStep(-1); expect(at()).toBe(0);
    const b = document.createElement('button'); App.yearPause(b); expect(b.getAttribute('aria-label')).toBe('Play'); App.yearPause(b); expect(b.getAttribute('aria-label')).toBe('Pause'); App.yearClose(); await until(() => parseHash().name !== 'year');
  });
});

describe('signing in, and the connection to Firefly', () => {
  it('signs in and out, and says why it couldn’t', async () => {
    on('POST /api/money-session', () => new Response(null, { status: 204 })); await signIn('made-up', true); expect(sent.at(-1)!.body).toEqual({ password: 'made-up', remember: true }); expect(rememberedSignIn()).toBe(true);
    on('POST /api/money-session', () => fail(401)); await expect(signIn('no', false)).rejects.toThrow('isn’t right'); on('POST /api/money-session', () => fail(429)); await expect(signIn('no', false)).rejects.toThrow('Too many');
    on('DELETE /api/money-session', () => fail(500)); expect(await signOut()).toBe(false); on('DELETE /api/money-session', () => new Response(null, { status: 204 })); expect(await signOut()).toBe(true);
  });
  it('shows the sign-in screen and forgets everything when the session ends', async () => {
    await open('budgets'); await withAuth(async () => { throw new AuthError('Please sign in again.'); }); expect($('login').hidden).toBe(false);
    expect($('app').hidden).toBe(true); expect(text($('loginErr'))).toBe('Please sign in again.'); expect(S.lists).toBeNull();
    expect(rememberedSignIn()).toBe(false);
  });
  it('says which part is down', async () => {
    const pill = document.createElement('button'); pill.className = 'ff-pill'; document.body.append(pill); App.ffPop(pill); const pop = $('ffPop'); expect(pop.hidden).toBe(false);
    App.ffSet('auth'); expect(text(pop)).toContain('Token rejected'); App.ffSet('offline'); expect(text(pop)).toContain('Offline'); App.ffSet('ok'); expect(text(pop)).toContain('Connected'); press('Escape'); expect(pop.hidden).toBe(true); pill.remove();
  });
  it('says when and on which device settings last synced, and confirms Sync now', async () => {
    on('GET /preferences/money_settings', () => ({ data: { attributes: { data: JSON.stringify({ t: Date.now() - 1000, by: 'Safari on iPad', keys: {} }) } } })); await App.syncPrefs(); expect(App.lastSynced()).toMatch(/^Last synced .+ at .+ on Safari on iPad\.$/);
    await App.syncNow(); expect(text($('toast'))).toBe('Settings synced'); const sentBy = JSON.parse(writes('/preferences/money_settings').at(-1)!.body.data).by; expect(sentBy).toBeTruthy(); expect(App.lastSynced()).toContain(' on ' + sentBy);
  });
  it('syncs settings: a newer copy from another device wins, then this one’s is sent', async () => {
    on('GET /preferences/money_settings', () => ({ data: { attributes: { data: JSON.stringify({ t: Date.now() + 1e6, keys: { fcBuffer: 77 } }) } } })); await App.syncPrefs(); expect(LSget('fcBuffer')).toBe(77);
    await App.syncNow(); expect(JSON.parse(writes('/preferences/money_settings').at(-1)!.body.data).keys.fcBuffer).toBe(77); App.toggleSync(false); sent.length = 0; await App.syncPrefs(); expect(sent).toEqual([]);
  });
});

describe('the rest of the app', () => {
  it('draws every Overview card, and folds the last ones away on a phone', async () => {
    localStorage.setItem('money.dash', JSON.stringify({ v: 3, shown: ['scorecard', 'cash', 'cards', 'heatmap', 'loans', 'payees', 'flow', 'income', 'goals', 'pace', 'savings', 'recent', 'trends', 'subs'] }));
    Object.defineProperty(view(), 'clientWidth', { configurable: true, value: 390 });
    await open(''); const names = [...document.querySelectorAll<HTMLElement>('#dash [data-w]')].map(w => w.dataset.w); expect(names).toEqual(expect.arrayContaining(['scorecard', 'goals', 'subs', 'flow', 'heatmap']));
    for (const w of document.querySelectorAll('#dash [data-w]')) expect(text(w), (w as HTMLElement).dataset.w).not.toBe('');
    const b = document.querySelector<HTMLElement>('.dash-more')!; expect($('dashRest').hidden).toBe(true); App.dashMore(b); expect($('dashRest').hidden).toBe(false); App.dashMore(b);
    expect(await App.activityRedraw()).toBe(true); expect(await App.nwRedraw()).toBe(true); S.dashEdit = true; S.pageKey = ''; await App.reload();
    await until(() => document.querySelector('#dash.editing')); expect(document.querySelectorAll('#dash .wopts').length).toBeGreaterThan(0);
    delete (view() as any).clientWidth;
  });
  it('places tiles freely once a column count is picked', async () => {
    Object.defineProperty(view(), 'clientWidth', { configurable: true, value: 1200 }); localStorage.setItem('money.dash', JSON.stringify({ v: 3, cols: 3 }));
    try {
      await open(''); App.dashEdit(true); const d = () => document.querySelector<HTMLElement>('#dash.grid.editing'); await until(d); const k = d()!.querySelector<HTMLElement>('[data-w]')!.dataset.w!, tile = () => d()!.querySelector<HTMLElement>('[data-w="' + k + '"]')!;
      const was = tile().dataset.gw; App.dashWide(k); expect(tile().dataset.gw).not.toBe(was); expect(LSget('dash').free[k][2]).toBe(+tile().dataset.gw!); App.dashTidy(); App.dashEdit(false); await until(() => !S.dashEdit);
      const spots = Object.values<number[]>(LSget('dash').free); expect(Math.min(...spots.map(s => s[1]))).toBe(0); expect(spots.every(s => s[0] >= 0 && s[0] + s[2] <= 24)).toBe(true);
    } finally { delete (view() as any).clientWidth; }
  });
  it('hides an insight for good', async () => {
    await open(''); await until(() => document.querySelector('.insight .x')); const c = document.querySelector('.insight .x')!.closest<HTMLElement>('.insight')!, id = c.dataset.ins!;
    App.hideInsight(c.querySelector('button') || c); expect(LSget('insightsHidden')[id]).toBeGreaterThan(0);
    expect(document.querySelector('.insight[data-ins="' + id + '"]')).toBeNull();
  });
  it('shows bills, budgets and trends in one Alerts row, urgent first, all of them to scroll or open', async () => {
    localStorage.removeItem('money.insightsHidden'); await open(''); await until(() => document.querySelector('.alerts .insight .x'));
    const box = document.querySelector<HTMLElement>('.alerts')!, cards = [...box.querySelectorAll('.insight')];
    expect(document.querySelector('.w[data-w="attention"]')).toBeNull();
    const more = box.querySelector<HTMLElement>('.panel-head .link')!; expect(cards.length).toBeGreaterThan(3); expect(more.textContent).toMatch(/^\d+ more$/);
    App.alertsMore(more); expect(box.classList.contains('open')).toBe(true); expect(more.textContent).toBe('Show less'); App.alertsMore(more);
    expect(cards[0].querySelector('.x')).toBeNull();      // a to-do comes first, and can't be dismissed
  });
  it('adds older months to the Timeline', async () => {
    history.replaceState(null, '', '#/timeline'); S.pageKey = ''; await App.reload(); const n = () => view().querySelectorAll('#tl > li').length; await until(() => n() > 1); const was = n(); App.tlMore(); await until(() => n() > was);
  });
  it('opens a payee with what was spent there, month by month', async () => {
    await open('account/100'); expect(text(view())).toContain('Green Grocer'); expect(view().querySelectorAll('svg .pt').length).toBeGreaterThan(3);
  });
  it('starts a transaction like the last one, and offers the phone’s menu', async () => {
    await open('transactions?type=withdrawal'); const id = view().querySelector<HTMLElement>('tr[data-gid]')!.dataset.gid!; App.againTx(id); await until(() => S.form && !S.form.id); expect(S.form.splits[0].counter).toBe(S.txMeta[id].g.splits[0].destination_name); App.closeDrawer();
    App.tabTap('more'); expect(text(drawer())).toContain('More'); App.closeDrawer(); App.tabTap('budgets'); expect(location.hash).toBe('#/budgets');
  });
  it('fills a payee’s usual category', async () => {
    await open('transactions'); await App.newTx(); await until(() => $('txForm')); await App.payeeFill(0, 'Green Grocer'); expect(document.querySelector<HTMLInputElement>('#txForm [data-k="category"]')!.value).toBe('Groceries');
  });
  it('fetches everything again when asked to', async () => {
    await open('budgets'); sent.length = 0; await App.recalcAll(); await said('Recalculated everything'); expect(sent.map(x => x.path)).toEqual(expect.arrayContaining(['/accounts', '/budgets', '/budget-limits']));
  });
  it('shows exchange rates, and converts or not', async () => {
    await open('accounts'); App.fxInfo(); expect(text($('fxPop'))).toContain('Exchange rates'); press('Escape'); App.fxToggle(false); expect(LSget('fxConvert')).toBe(false); App.fxToggle(true);
  });
  it('opens What’s new, and closes it', async () => { App.whatsNew(true); await until(() => $<HTMLDialogElement>('whatsNew').open); App.whatsNewClose(); expect($<HTMLDialogElement>('whatsNew').open).toBe(false); });
  it('keeps the small switches', async () => {
    await open('settings'); App.toggleDensity(); expect(look().classList.contains('compact')).toBe(true); App.toggleDensity(); App.togglePrivacyBg(true); expect(LSget('privacyBg')).toBe(true);
    App.toggleScorecard(false); App.toggleHabits(false); await App.reload(); expect(text(view())).toContain('Settings'); App.setBudgetAlert('90'); App.setCycleDay('15'); expect(LSget('cycleDay')).toBe(15);
  });
});

describe('saving a transaction', () => {
  const start = async (v: Record<string, string>) => { await open('transactions'); await App.newTx(); await until(() => $('txForm')); put(v); };
  const put = (v: Record<string, string>) => { for (const [k, x] of Object.entries(v)) document.querySelector<HTMLInputElement>('#txForm [data-k="' + k + '"]')!.value = x; };
  const save = () => App.saveTx($<HTMLFormElement>('txForm')), error = () => text(drawer().querySelector('.form-err')), tea = { description: 'Tea', amount: '4.5', counter: 'Green Grocer', category: 'Dining' };
  it('sends it once, to the payee that is already there', async () => {
    await start(tea); await save(); await until(() => writes('/transactions').length); await until(() => !drawer().classList.contains('open'));
    expect(writes('/transactions')).toHaveLength(1); expect(writes('/transactions')[0].body.transactions[0]).toMatchObject({ type: 'withdrawal', amount: '4.5', description: 'Tea', destination_id: '100', category_name: 'Dining' });
  });
  it('refuses no description, no amount and a minus sign', async () => {
    await start({ amount: '3' }); await save(); expect(error()).toContain('needs a description'); put({ description: 'Tea', amount: '-3' }); await save(); expect(error()).toContain('without a minus sign');
    put({ amount: '0' }); await save(); expect(error()).toContain('above zero'); put({ amount: '3', location: 'somewhere' }); await save(); expect(error()).toContain('latitude'); expect(writes()).toEqual([]);
  });
  it('asks before saving the same one twice', async () => {
    await start(tea); await save(); await until(() => writes('/transactions').length === 1); await start(tea); const p = save(); expect(await confirm(false)).toContain('Already have this one?'); await p; expect(writes('/transactions')).toHaveLength(1);
  });
  it('brings the form back when Firefly fails, and checks whether it was saved after all', async () => {
    await start(tea); let gone = false; on('POST /transactions', () => { gone = true; return fail(500, 'Server error'); }); await save(); await until(() => gone && $('txForm') && error()); expect(error()).toContain('Server error'); expect(S.form.maybeSaved).toBe(true);
    on('GET /transactions', () => ({ data: [{ id: '1',
      attributes: { created_at: new Date().toISOString(), transactions: [{ description: 'Tea', amount: '4.50', date: '2026-10-20' }] } }] }));
    const p = save(); expect(await confirm(false)).toContain('looks already saved'); await p; expect(writes('/transactions')).toHaveLength(1);
  });
  it('puts an edit back with Undo', async () => {
    await open('transactions?type=withdrawal'); const id = view().querySelector<HTMLElement>('tr[data-gid]')!.dataset.gid!, was = S.txMeta[id].g.splits[0].description; await App.editTx(id); await until(() => S.form?.id === id && $('txForm')); put({ description: 'Renamed' }); await save();
    const puts = () => writes('/transactions/' + id); await until(() => puts().length === 1); expect(puts()[0].body.transactions[0].description).toBe('Renamed'); await until(() => !$('undo').hidden);
    $('undo').querySelector<HTMLElement>('[data-act=undo]')!.click(); await until(() => puts().length === 2); expect(puts()[1].body.transactions[0].description).toBe(was);
  });
  it('links a refund to its purchase', async () => {
    await open('transactions?type=withdrawal'); const id = view().querySelector<HTMLElement>('tr[data-gid]')!.dataset.gid!; await App.editTx(id); await until(() => S.form?.id === id && $('txForm')); App.refundTx(); await save();
    await until(() => writes('/transaction-links').length); expect(writes('/transaction-links')[0].body).toMatchObject({ link_type_id: '2', inward_id: id });
  });
});

describe('small choices', () => {
  it('each settings switch is kept', async () => {
    await open('settings'); App.toggleOneOffs(true); App.toggleHideClosed(true); App.toggleLogos(false); App.toggleKeys(false); App.toggleHaptics(false); App.toggleMostUsed(false);
    expect(['skipOneOffs', 'hideInactive', 'logos', 'keys', 'haptics', 'mostUsed'].map(LSget)).toEqual([true, true, false, false, false, false]);
    App.setLocale('de-DE'); await said('1.234,56'); App.setLocale('');
  });
  it('shows purchases as hours of work, from the income it finds', async () => {
    await open('settings'); App.setWorkHours('500'); expect(LSget('workHours')).toBe(168); App.setWorkHours('40'); App.toggleWorkLens(true); await until(() => LSget('workRateAuto')?.v > 0); const n = LSget('workRateAuto').src.length; expect(n).toBeGreaterThan(0);
    App.toggleWorkSource(0, false); expect(LSget('workSkip') || LSget('workRateSkip')).toHaveLength(1); App.setWorkRate('30.004'); expect(LSget('workRate')).toBe(30); App.toggleWorkLens(false);
  });
  it('exports, and signs other devices out', async () => {
    URL.createObjectURL = () => 'blob:x'; let name = ''; HTMLAnchorElement.prototype.click = function () { name = this.download; }; on('GET /data/export/budgets', () => new Response('a,b')); await open('settings?s=data'); const b = document.createElement('button');
    await App.exportData('budgets', b); expect(name).toBe('firefly-budgets-2026-10-20.csv'); expect(b.disabled).toBe(false);
  });
  it('counts only the income sources picked as pay', async () => {
    await open('reports'); await App.payForm(); const f = $<HTMLFormElement>('payForm'), box = f.querySelector<HTMLInputElement>('input[name=src]')!;
    f.querySelectorAll<HTMLInputElement>('input[name=src]').forEach(x => { x.checked = x === box; }); App.paySave(f);
    expect(LSget('recapSources')).toEqual([box.value]);
  });
  it('sets the net worth range, and goes back to a month', async () => {
    await open(''); App.nwSet('0.1'); expect(toastText()).toContain('3 months to 50 years'); App.nwSet('2'); expect(LSget('nwMonths')).toBe(24); const g = document.querySelector<HTMLElement>('.nw-gear')!; App.nwOpts(g); expect(g.getAttribute('aria-expanded')).toBe('true');
    const row = g.closest('.panel-head')!.nextElementSibling as HTMLElement; expect(row.className).toBe('nwcust'); expect(row.hidden).toBe(false);     // under the heading it opened from
    App.nwOpen(2026, 5); expect([S.y, S.m]).toEqual([2026, 5]);
  });
  it('changes a loan’s payment, a budget’s months and a reconcile period', async () => {
    await open('loans'); await App.loanPay('12', '175'); expect(last()).toMatchObject({ method: 'PUT', path: '/accounts/12' });
    expect(last().body.notes).toContain('Monthly payment: $175.00'); App.budgetMonth('2026-09', '2026-08,2026-09,2026-10');
    expect(LSget('budgetMonths')).toEqual(['2026-08', '2026-10']);
    await open('reconcile/1'); $('rc-start').value = '2026-09-01'; $('rc-bal').value = '10'; App.recDates(); expect(parseHash().q).toMatchObject({ start: '2026-09-01', balance: '10' });
  });
  it('moves a pin on the map, and puts it back', async () => {
    (window as any).L = (await import('leaflet')).default; history.replaceState(null, '', '#/transactions?view=map'); S.pageKey = ''; void App.reload();
    await until(() => document.querySelector('script[src*="leaflet"]')); document.querySelector('script[src*="leaflet"]')!.dispatchEvent(new Event('load')); await until(() => view().querySelector('.map-pin'));
    App.fixSpot(0); await until(() => text($('mapList')).includes('Correct location')); await App.fixSave(); expect(writes().every(x => x.method === 'PUT' && x.body.transactions[0].latitude)).toBe(true); expect(writes().length).toBeGreaterThan(0); const n = writes().length;
    await App.fixUndo(); expect(toastText()).toContain('Moved back'); expect(writes().length).toBe(2 * n);
  });
});
