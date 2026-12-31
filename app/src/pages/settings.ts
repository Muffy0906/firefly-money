import { html, htmlList, raw } from '../core/html';
import { AuthError, CACHE, PAGES, api, clearCache, getAll, type ApiError } from '../core/api';
import { arrive, waitNum } from '../core/arrive';
import { withAuth } from '../core/auth';
import { PROBLEMS, problemReport } from '../core/errors';
import { App, cycleDay, el, fmtD, fmtDate, money, monthRange, nowMonth, num, S, todayIso, weekStart } from '../core/base';
import { NAV_GROUPS, TAB_DEFAULT, confirmBox, drawNav, head, navHidden, navItem, navOrder, opt, tabPages, toast } from '../core/dom';
import { LS, budgetAlert, saveBlob } from '../core/helpers';
import { skipOneOffs } from '../features/refunds';
import { buzz, hapticLids, hapticsOn } from '../core/haptics';
import { logosOn } from '../core/logo';
import { hourlyRate, learnRate, lensOn, setWorkSkip, workHours, workSkip, workSources } from '../core/worklens';
import { setTheme } from '../core/themeedit';
import { THEMES, themeLabel, themeSwatch } from '../core/themepick';
import { applyCustom, applyLook, AUTO_DEFAULT, autoThemeNow, CORNERS, SIDE_POS, type AutoTheme, TEXT_SIZES, currentTheme, shownTheme, type Custom, isHex, KEY, lum, PHOTO_KEY, readCustom, SCENES } from '../core/themevars';
import { type Account, invalidate, isAsset, isLiab, lists, ordinal } from '../core/lists';
import { coloring } from '../core/coloring';
import { reveal } from '../core/motion';
import { VIEWS, focusOn, route } from '../core/router';
import { fxStatus } from '../core/fx';
import { LANGS, langPref, t as tr } from '../core/spanish';
import { cardsOn } from '../features/dashboard';
import '../features/habits';
import { scorecardPageOn } from './scorecard';
import { rateText } from '../features/fxnote';
import { feedbackBody } from '../features/feedback';
import { deviceRows, loadDevices, loadReport, problemRows, slowRows } from './setserver';
import { loadPasskeys, passkeyRows } from './setpasskeys';
import { AUTO_OUT, autoOut, noteActive } from '../core/autologout';
import { loadVisits, visitRows } from '../features/mostused';
import { SYNC_ITEMS, allTicked, syncCount, ticked, usualTicks } from '../features/sync';      // this page also calls its App methods
import '../features/manage';
import type { FFAbout, FFPreference, One } from '../core/firefly';

/* Settings: one column of named groups, like iOS Settings. Each group is a panel of rows (a label, a short hint, the
   control). Forms you rarely need (adding a rate, a webhook, a card, exports) and the longer explanations sit in
   collapsed sections, which stay open across the page's redraws. */
const OPEN = new Set<string>();
document.addEventListener('toggle', e => {
  const d = e.target;
  if (d instanceof HTMLDetailsElement && d.dataset.k) { if (d.open) OPEN.add(d.dataset.k); else OPEN.delete(d.dataset.k); }
}, true);
const group = (id: string, title: string, body: unknown, foot?: unknown) =>
  html`<section class="set-group" id="set-${id}"><h2 class="set-h">${title}</h2><div class="panel set-panel">${body}</div>${foot ? html`<p class="set-foot">${foot}</p>` : ''}</section>`;
// A category with more than one kind of thing in it: a panel for each, under its own small heading
type Panel = { title?: string, body: unknown, foot?: unknown };
const category = (id: string, title: string, panels: Panel[]) =>
  html`<section class="set-group${panels[0].title ? ' set-named' : ''}" id="set-${id}"><h2 class="set-h">${title}</h2>${htmlList(panels.map(p =>
    html`${p.title ? html`<h3 class="set-h set-sub">${p.title}</h3>` : ''}<div class="panel set-panel">${p.body}</div>${p.foot ? html`<p class="set-foot">${p.foot}</p>` : ''}`))}</section>`;
const row = (label: unknown, hint: unknown, ctl: unknown) =>
  html`<div class="set-row"><div class="set-label"><div>${label}</div>${hint ? html`<div class="sub-s">${hint}</div>` : ''}</div>${ctl ? html`<div class="set-ctl">${ctl}</div>` : ''}</div>`;
const more = (k: string, label: unknown, count: unknown, body: unknown, open?: boolean) =>
  html`<details class="set-more" data-k="${k}"${OPEN.has(k) || open ? ' open' : ''}><summary><span>${label}</span><span class="sub-s">${count}</span></summary><div class="set-body">${body}</div></details>`;
// An on/off switch: html`<input ${SWITCH}…>` (the handler stays literal so the smoke test can check it)
const ACCENTS = ['#4f7260', '#3b6fb6', '#6d4cf5', '#c2417a', '#c8642b', '#b8893a'];
const SWITCH = raw('type="checkbox" class="switch" role="switch"');

const EXPORTS = [['transactions', 'Transactions'], ['accounts', 'Accounts'], ['budgets', 'Budgets'], ['categories', 'Categories'], ['tags', 'Tags'],
  ['bills', 'Bills'], ['piggy-banks', 'Piggy banks'], ['recurring', 'Recurring transactions'], ['rules', 'Rules']];
const TRIG = [['STORE_TRANSACTION', 'A transaction is added'], ['UPDATE_TRANSACTION', 'A transaction is changed'], ['DESTROY_TRANSACTION', 'A transaction is deleted']];
let syncLooked = 0;
VIEWS.settings = async (r, paint) => {
  const L = await lists(true), cat = SET_MOVED[r.q.s] || r.q.s;
  // What this server answers itself is quick; what Firefly answers fills in when it comes
  const keyP = ingestKey(), parts = {
    about: api<FFAbout>('/about').catch((): Partial<FFAbout> => ({})), rates: getAll('/exchange-rates').catch(() => null), hooks: getAll('/webhooks').catch(() => null), ingest: keyP,
    devices: loadDevices(), passkeys: loadPasskeys(), visits: loadVisits(), report: (cat === 'about' ? loadReport() : null) as ReturnType<typeof loadReport>, rate: (lensOn() ? learnRate() : null) as Promise<unknown>, cards: keyP.then(k => k ? loadCards() : null),
  };
  await arrive(r, paint, parts, ['ingest', 'devices', 'passkeys', 'visits', 'report', ...(cat === 'applepay' ? ['cards' as const] : [])], got => {
  const { about, rates = null, hooks = null, ingest, devices, passkeys, visits, report } = got, cards = got.cards ?? null;
  const enabled = L.currencies.filter(c => c.enabled), disabled = L.currencies.filter(c => !c.enabled);
  S.rates = rates || [];

  const day = cycleDay(), alertPct = budgetAlert(), ex = monthRange(...nowMonth());
  const months = category('months', 'Budgets & totals', [{ body: html`
    ${row('Month starts on', 'Your payday, if you like', html`<select aria-label="Month starts on" data-onchange="App.setCycleDay(this.value)">${htmlList([...Array(28)].map((_, i) => opt(i + 1, 'the ' + ordinal(i + 1), day)))}</select>`)}
    ${row('Budget warning', 'When a budget is this full', html`<select aria-label="Warn when a budget reaches" data-onchange="App.setBudgetAlert(this.value)">${htmlList([50, 60, 70, 75, 80, 85, 90, 95].map(p => opt(p, p + '%', alertPct)))}</select>`)}`,
    foot: 'This month runs ' + fmtDate(ex.start) + ' – ' + fmtDate(ex.end) + '. Budgets, the Overview and reports all use it.' +
      (day > 1 ? ' Firefly’s own pages still use calendar months, and auto-budgets still reset on the 1st.' : '') },
  { title: 'What counts', body: html`
    ${row('Leave out closed accounts', 'Transactions to or from an inactive account stay out of lists, totals and charts. Its own page still shows them.',
      html`<input ${SWITCH} aria-label="Leave out closed accounts"${
        LS.get('hideInactive', false) ? ' checked' : ''} data-onchange="App.toggleHideClosed(this.checked)">`)
    }
    ${row('Leave out one-offs', 'Spending tagged “One-off” stays out of Spent, trends, pace and reports', html`<input ${SWITCH} aria-label="Leave out one-offs"${skipOneOffs() ? ' checked' : ''} data-onchange="App.toggleOneOffs(this.checked)">`)}
    ${row('Hours of work', 'Under each purchase, the hours you worked to pay for it', html`<input ${SWITCH} aria-label="Hours of work"${lensOn() ? ' checked' : ''} data-onchange="App.toggleWorkLens(this.checked)">`)}
    ${lensOn() ? html`${row('Hours a week', 'How long you work', html`<input type="number" inputmode="decimal" min="1" max="168" step="0.5" class="set-num" aria-label="Hours a week" value="${workHours()}" data-onchange="App.setWorkHours(this.value)">`)}
    ${row('Hourly take-home',
      +LS.get('workRate', 0) > 0 ? 'Yours. Clear it to work it out from your income.'
        : hourlyRate() ? 'Worked out from what came in over the last six months: ' + money(hourlyRate()) + ' an hour' : 'Working it out from your income…',
      html`<input type="number" inputmode="decimal" min="0" step="0.01" class="set-num" aria-label="Hourly take-home" placeholder="${
        hourlyRate() ? hourlyRate().toFixed(2) : 'Auto'}" value="${
        +LS.get('workRate', 0) > 0 ? String(LS.get('workRate', 0)) : ''}" data-onchange="App.setWorkRate(this.value)">`)
    }
    ${workSources().length ? more('workinc', 'Income counted',
      workSources().length - workSkip().filter(n => workSources().includes(n)).length + ' of ' + workSources().length,
      html`<p class="sub-s">Untick what isn’t pay, like tax refunds. Counted by who paid it, over the last six months.</p>${
        workSources().map((n, i) => html`<label class="set-row"><span class="set-label">${
          n}</span><input ${SWITCH} aria-label="${n}"${workSkip().includes(n) ? '' : ' checked'} data-onchange="App.toggleWorkSource(${
          i}, this.checked)"></label>`)
        }`) : ''
    }` : ''
    }` }]);

  const privacy = !!LS.get('privacy', false), compact = !!LS.get('compact', false);
  const look = category('look', 'Appearance', [{ body: html`
    ${row('Theme', html`<span class="th-now">${themeNow()}</span>`, html`<button class="btn small" type="button" data-onclick="App.editTheme()" aria-label="Change theme">Change</button>`)}
    ${row('Change theme by time of day', autoHint(), html`<input ${SWITCH} aria-label="Change theme by time of day"${autoOn().on ? ' checked' : ''} data-onchange="App.autoSet('on', this.checked)">`)}
    ${autoOn().on ? html`<div class="auto-rows">
      ${row('Day theme', '', html`<select aria-label="Day theme" data-onchange="App.autoSet('day', this.value)">${htmlList(THEMES.filter(t => !t[0].endsWith('auto')).map(([v, n]) => opt(v, n, autoOn().day || AUTO_DEFAULT.day)))}</select>`)}
      ${row('Night theme', '', html`<select aria-label="Night theme" data-onchange="App.autoSet('night', this.value)">${htmlList(THEMES.filter(t => !t[0].endsWith('auto')).map(([v, n]) => opt(v, n, autoOn().night || AUTO_DEFAULT.night)))}</select>`)}
      ${row('Night starts', '', html`<input type="time" aria-label="Night starts" value="${autoOn().from || AUTO_DEFAULT.from}" data-onchange="App.autoSet('from', this.value)">`)}
      ${row('Day starts', '', html`<input type="time" aria-label="Day starts" value="${autoOn().to || AUTO_DEFAULT.to}" data-onchange="App.autoSet('to', this.value)">`)}</div>` : ''}
    ${currentTheme() === 'auto' ? ''
      : row('Accent', 'One tap, or pick any color under Colors and glass',
        html`<span class="themes acc-sw">${
          htmlList(ACCENTS.map(c => html`<button type="button" aria-label="Accent ${c}" title="${c}" style="background:${c}" data-c="${
            c}" data-onclick="App.themeVar('accent', this.dataset.c)"></button>`))
          }</span>`)
    }
    ${more('theme-custom', 'Colors and glass', html`<span class="tc-name">${themeName()}</span>`, html`<div class="theme-custom">${customizer()}</div>`)}
    ${row('Text size', 'Everything scales with it', html`<select aria-label="Text size" data-onchange="App.setLook('textSize', this.value)">${htmlList(TEXT_SIZES.map(([v, n]) => opt(v, n, LS.get('textSize', 'm'))))}</select>`)}
    ${row('Corners', 'How round cards and buttons are', html`<select aria-label="Corners" data-onchange="App.setLook('corners', this.value)">${htmlList(CORNERS.map(([v, n]) => opt(v, n, LS.get('corners', 'm'))))}</select>`)}
    ${row('Compact view', 'Tighter spacing to fit more in', html`<input ${SWITCH} aria-label="Compact view" data-pref="compact"${compact ? ' checked' : ''} data-onchange="App.toggleDensity()">`)}
    ${row('Logos', 'Logos of well-known shops and banks instead of initials', html`<input ${SWITCH} aria-label="Show logos"${logosOn() ? ' checked' : ''} data-onchange="App.toggleLogos(this.checked)">`)}
    ${more('logos', 'About logos', '',
      html`<p class="sub-s">Money knows the websites of well-known shops, banks and services. For any other payee, type its website in the account’s settings; until then it shows initials and nothing is looked up. Your Money server fetches each logo from DuckDuckGo’s icon service by that website and keeps it, so your browser never contacts another site.</p>`)
    }
    ${more('look-share', 'Copy or paste your look', '',
      html`<p class="sub-s">Copy your appearance and menu settings to use them on another device, or paste ones you saved.</p><div style="display:flex;flex-wrap:wrap;gap:8px"><button class="btn small" type="button" data-onclick="App.lookCopy()">Copy my look</button></div><textarea id="look-paste" rows="3" aria-label="Paste a look" placeholder="Paste here" style="width:100%;margin-top:8px"></textarea><button class="btn small" type="button" style="margin-top:8px" data-onclick="App.lookPaste()">Apply</button>`)
    }
    ${row('Reset appearance', 'Text size, corners, spacing and this theme’s colors. Your menu stays as it is.', html`<button class="btn small" type="button" data-onclick="App.resetLook()">Reset</button>`)}`,
    foot: 'Choose what follows you to your other devices under Sync & data → What syncs.' }]);
  const menuCat = category('menu', 'Menu & cards', [{ title: 'Menu', body: html`
    ${row('Menu position', 'Where the menu sits on a computer. Phones keep the bottom bar.', html`<select aria-label="Menu position" data-onchange="App.setSidePos(this.value)">${htmlList(SIDE_POS.map(([v, n]) => opt(v, n, LS.get('sidePos', 'left'))))}</select>`)}
    ${more('menu-pages', 'Menu pages', menuPages().filter(r => !navHidden().includes(r)).length + ' shown', html`<p class="sub-s">Hide pages you don’t use, or move them up and down. Hidden pages stay reachable from search and links.</p><div class="menu-pages">${menuRows()}</div>`)}
    ${row('Phone tab bar', 'The three pages in the bottom bar. The + and More stay.',
  html`<span class="tab-pick">${
    htmlList([0, 1, 2].map(i => html`<select aria-label="Tab ${i + 1}" data-i="${i}" data-onchange="App.setTab(this.dataset.i, this.value)">${
      htmlList(tabChoices().map(r => opt(r, navItem(r)[1], tabPages()[i])))}</select>`))
    }</span>`)
}
    ${row('Reset menu', 'Menu on the left, every page shown in its usual place, and the usual phone tabs', html`<button class="btn small" type="button" data-onclick="App.resetMenu()">Reset</button>`)}` },
  { title: 'Extra cards', body: html`
    ${row('Habits card', 'Streaks, weekly challenges and a short to-do on Overview', html`<input ${SWITCH} aria-label="Habits card"${cardsOn('habits') ? ' checked' : ''} data-onchange="App.toggleHabits(this.checked)">`)}
    ${row('Money scorecard card', 'Your personality and six ratings on Overview', html`<input ${SWITCH} aria-label="Money scorecard card"${cardsOn('scorecard') ? ' checked' : ''} data-onchange="App.toggleScorecard(this.checked)">`)}
    ${row('Money scorecard page', 'Show it as a tab in Reports', html`<input ${SWITCH} aria-label="Money scorecard page"${scorecardPageOn() ? ' checked' : ''} data-onchange="App.toggleScorecardPage(this.checked)">`)}`,
    foot: 'The Overview’s other cards are under Customize on that page.' }]);
  const general = category('general', 'General', [{ title: 'Language and formats', body: html`
    ${row('Language', 'Interface language. Amounts and dates follow the format below.', html`<select aria-label="Language" data-onchange="App.setLang(this.value)">${htmlList(LANGS.map(([v, n]) => opt(v, n, langPref())))}</select>`)}
    ${row('Number & date format', localeSample(), html`<select aria-label="Number and date format" data-onchange="App.setLocale(this.value)">${htmlList(localeOptions())}</select>`)}` },
  { title: 'Touch and keyboard', body: html`
    ${row('Haptics', 'A light tap on your phone when you save, delete, change tabs or flip a switch. Browsers can’t use a Mac’s trackpad for this yet.', html`<input ${SWITCH} aria-label="Haptics"${hapticsOn() ? ' checked' : ''} data-haptic-switch data-onchange="App.toggleHaptics(this.checked)">`)}
    ${row('Keyboard shortcuts', 'Every shortcut, in one list. Press ? anywhere to open it.', html`<button type="button" class="btn small" data-onclick="App.shortcutsSheet()">Show list</button>`)}
    ${row('Single-key shortcuts', 'j, k, p, [, ? and other one-letter keys on the page. Turn off if they get in the way of voice control or a switch.',
      html`<input ${SWITCH} aria-label="Single-key shortcuts"${LS.get('keys', true) !== false ? ' checked' : ''} data-onchange="App.toggleKeys(this.checked)">`)
    }`,
    foot: 'Choose what follows you to your other devices under Sync & data → What syncs.' }]);

  const syncOff = !!LS.get('syncOff', false);
  if (!syncOff && Date.now() - syncLooked > 10000) { syncLooked = Date.now(); App.syncPrefs(); }      // another device may have synced since
  const syncStatus = syncOff ? 'Off: this device keeps its own settings.' : S.syncError ? html`<span class="up">Couldn’t sync: ${S.syncError}</span>`
    : html`<span id="syncStatus">${App.lastSynced()}</span>`;
  const pick = LS.get('syncPick', {});
  const sync = html`
    ${row('Sync between devices', syncStatus, html`<input ${SWITCH} aria-label="Sync this device’s settings"${syncOff ? '' : ' checked'} data-onchange="App.toggleSync(this.checked)">`)}
    ${syncOff ? '' : row('Update other devices', 'Send this device’s settings and fetch the others’ now', html`<button class="btn small" type="button" data-onclick="App.syncNow()">Sync now</button>`)}
    ${syncOff ? '' : more('sync-what', 'What syncs', syncCount(pick), html`<p class="sub-s">Ticked items are the same on all your devices. The rest stay as each device has them.</p><div class="sync-all">${
      allTicked(pick) ? '' : html`<button class="btn small" type="button" data-onclick="App.pickAll(true)">Sync everything</button>`}${
      usualTicks(pick) ? '' : html`<button class="btn small" type="button" data-onclick="App.pickAll(false)">Back to the usual ones</button>`}</div>${
      htmlList(SYNC_ITEMS.map(([name, items]) => html`<div class="sync-pick" role="group" aria-label="${name}"><div class="sync-of">${name}</div>${
        htmlList(items.map(x => html`<label class="check"><input type="checkbox" data-sync="${x.id}"${
          ticked(x, pick) ? ' checked' : ''} data-onchange="App.pickSync('${x.id}', this.checked)"><span>${x.name}${x.hint ? html`<span class="sub-s">${x.hint}</span>` : ''}</span></label>`))}</div>`))}`)}
    ${more('most-used', 'Most-used pages', '', html`${row('Load my most-used pages ahead',
      'Money remembers which pages you open most, on this server, and fetches them in the background after it opens. Only page names and counts are kept.',
      html`<input ${SWITCH} aria-label="Load my most-used pages ahead"${
        LS.get('mostUsed', true) !== false ? ' checked' : ''} data-onchange="App.toggleMostUsed(this.checked)">`)
    }
    ${row('Most-used history', 'Forget which pages you use most, on every device', html`<button class="btn small" type="button" data-onclick="App.clearMostUsed()">Clear</button>`)}
    ${visits ? html`<div class="set-body">${visitRows(visits)}</div>` : ''}`)}`;

  const showAll = r.q.rates === 'all', fxs = fxStatus();
  const rateBody = html`${
    rates && rates.length ? html`<div class="list">${
        htmlList(rates.slice(0, showAll ? 500 : 6)
          .map(x => {
            const a = x.attributes;
            return html`<div class="row"><span class="name">1 ${a.from_currency_code || a.from} = ${num(a.rate)} ${
              a.to_currency_code || a.to} <span class="sub-s">${
              tr('on {date}', { date: fmtDate(a.date) })}</span></span><button class="link" data-onclick="App.deleteRate('${x.id}')">Remove</button></div>`;
          }))
        }</div>${
        rates.length > 6 ? html`<p style="margin:12px 0 0"><a class="link" href="#/settings?s=currencies${showAll ? '' : '&rates=all'}">${
          showAll ? 'Show fewer' : 'Show all ' + rates.length + ' rates'}</a></p>` : ''
        }`
      : html`<p class="sub-s" style="margin:0">Used to convert foreign amounts in reports. No rates yet.</p>`
    }<form style="margin-top:16px" data-onsubmit="event.preventDefault();App.addRate(this)"><div class="grid2"><label>From<select name="f">${
    htmlList(enabled.map(c => opt(c.code, c.code, S.currency)))}</select></label><label>To<select name="t">${
    htmlList(enabled.map(c => opt(c.code, c.code, (enabled.find(x => x.code !== S.currency) || {}).code)))
    }</select></label><label>Rate<input type="number" step="any" min="0" name="r" required></label><label>Date<input type="date" name="d" value="${
    todayIso()}" required></label></div><button class="btn small">Add rate</button></form>`;
  const cur = group('currencies', 'Currencies', html`
    ${htmlList(enabled.map(c => row(html`${c.code} · ${c.name}${c.code === S.currency ? html` <span class="chip good">Main</span>` : ''}`, '',
      c.code !== S.currency ? html`<button class="link" data-onclick="App.currency('${c.code}','primary')">Make main</button><button class="link" data-onclick="App.currency('${c.code}','disable')">Disable</button>` : '')))}
    ${disabled.length ? more('cur-add', 'Enable another currency', '',
      html`<form class="set-inline" data-onsubmit="event.preventDefault();App.currency(this.c.value,'enable')"><select name="c" aria-label="Currency">${
        htmlList(disabled.map(c => opt(c.code, c.code + ' · ' + c.name, '')))}</select><button class="btn small">Enable</button></form>`) : ''
    }
    ${row('Convert foreign currencies in totals',
      fxs.foreign.length ? 'Totals add accounts and bills in ' + fxs.foreign.join(', ') + ' at today’s rate. Off: they are left out of totals.'
        : 'Used when an account or a bill is in another currency. None is right now.',
      html`<input ${SWITCH} aria-label="Convert foreign currencies in totals"${fxs.on ? ' checked' : ''} data-onchange="App.fxToggle(this.checked)">`)
    }
    ${row('Today’s rates',
      fxs.rows.length ? html`${
          htmlList(fxs.rows.map(x => html`<span class="fx-rate${x.old ? ' up' : ''}">${
            rateText(x.code, x.rate)} · ${x.old ? 'last fetched ' : ''}${
            fmtD(new Date(x.at), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>`))
          }${
          fxs.missing.length ? html`<span class="fx-rate up">No rate for ${fxs.missing.join(', ')}</span>` : ''}`
        : fxs.missing.length ? html`<span class="up">No rate for ${fxs.missing.join(', ')}</span>`
        : 'Fetched once an hour, only for the currencies your accounts use.',
      html`<button class="btn small" type="button" data-onclick="App.fxRefresh(this)">Refresh rates</button>`)
    }
    ${rates === null ? got.rates === undefined ? row('Rates saved in Firefly III', '', waitNum()) : '' : more('rates', 'Rates saved in Firefly III', rates.length || '', rateBody, showAll)}`,
    'Enabled currencies can be used for foreign amounts and accounts. Totals use today’s rates from Frankfurter (or open.er-api.com), not the ones saved in Firefly III.');

  const yr = new Date().getFullYear();
  const exp = html`<div class="grid2"><label>From (transactions only)<input type="date" id="ex-start" value="${
    yr - 1}-01-01"></label><label>To<input type="date" id="ex-end" value="${todayIso()}"></label></div><div style="display:flex;flex-wrap:wrap;gap:8px">${
    htmlList(EXPORTS.map(([k, l]) => html`<button class="btn small" data-onclick="App.exportData('${k}', this)">${l}</button>`))}</div>`;
  const hookBody = hooks === null ? ''
    : html`<p class="sub-s" style="margin:0 0 12px">Firefly calls these web addresses when transactions change, for automations like Home Assistant or n8n.</p>${
      hooks.length ? html`<div class="list">${htmlList(hooks.map(x => { const a = x.attributes, tr = a.trigger || (a.triggers || [])[0];
      return html`<div class="row"><span class="name"><label class="check" style="margin:0;display:inline-flex"><input type="checkbox"${
        a.active ? ' checked' : ''} data-onchange="App.toggleHook('${x.id}',this.checked)"> ${a.title}</label><br><span class="sub-s">${
        (TRIG.find(t => t[0] === tr) || [0, tr])[1]} → ${a.url}</span></span><button class="link" data-onclick="App.deleteHook('${
        x.id}')">Delete</button></div>`;
    }))
      }</div>` : ''
      }<form data-onsubmit="event.preventDefault();App.addHook(this)" style="margin-top:16px"><div class="grid2"><label>Name<input type="text" name="t" required></label><label>When<select name="w">${
      htmlList(TRIG.map(([v, l]) => opt(v, l, '')))
      }</select></label></div><label>URL<input type="text" name="u" placeholder="https://…" required></label><div class="grid2"><label>Send<select name="r">${
      opt('TRANSACTIONS', 'The transaction', '')}${opt('ACCOUNTS', 'The accounts involved', '')}${
      opt('NONE', 'Nothing (just ping)', '')}</select></label><span></span></div><button class="btn small">Add webhook</button></form>`;
  const data = category('data', 'Sync & data', [{ title: 'Sync', body: sync,
    foot: 'What syncs is kept in Firefly III, so it follows you to every device.' },
  { title: 'Data', body: html`
    ${more('export', 'Export to CSV', '', html`<p class="sub-s" style="margin:0 0 12px">Files you can open in Excel or Numbers.</p>${exp}`)}
    ${hooks === null ? got.hooks === undefined ? row('Webhooks', '', waitNum()) : '' : more('hooks', 'Webhooks', hooks.length ? hooks.filter(x => x.attributes.active).length + ' on' : '', hookBody)}
    ${row('Groups', 'Rename, order or delete bill and piggy bank groups', html`<button class="btn small" type="button" data-onclick="App.manageGroups()">Manage</button>`)}
    ${row('Link types', 'The wording for linking two transactions', html`<button class="btn small" type="button" data-onclick="App.manageLinks()">Manage</button>`)}
    ${row('Clean up', 'Payees, categories, tags and budgets that nothing uses', html`<a class="btn small" href="#/cleanup">Review</a>`)}
    ${row('Recalculate everything', 'If a total looks wrong: fetch every number fresh from Firefly III. Your data there isn’t changed.', html`<button class="btn small" type="button" data-onclick="App.recalcAll(this)">Recalculate</button>`)}` }]);

  const ab: Partial<FFAbout['data']> = (about && about.data) || {};
  const aboutHtml = category('about', 'About & feedback', [{ body: html`
    ${row('Money', '', moneyVersion() || 'Local build')}
    ${row('What’s new', 'The highlights of this version', html`<button class="btn small" type="button" data-onclick="App.whatsNew(true)">Show</button>`)}
    ${row('Firefly III', '', about ? ab.version || '—' : waitNum())}
    ${row('API', '', about ? ab.api_version || '—' : waitNum())}
    ${PROBLEMS.length ? row('Unexpected errors', 'Errors in the app itself since it opened. Copy the details to report them.', html`<button class="btn small" type="button" data-onclick="App.copyProblems()">Copy</button>`) : ''}
    ${report ? more('problems', 'Recent problems', report.problems.length || 'None', html`${problemRows(report)}${report.problems.length ? html`<button class="btn small" type="button" style="margin-top:12px" data-onclick="App.copyReport()">Copy details</button>` : ''}`) : ''}
    ${report ? more('slow', 'Slowest Firefly III calls', '', slowRows(report)) : ''}`,
    foot: 'Your Firefly profile, password, two-factor login, API tokens and user administration aren’t available through Firefly’s API, so change those in Firefly III itself.' },
  { title: 'Feedback', body: more('feedback', 'Report a problem or share an idea', '', feedbackBody(ab), r.q.s === 'feedback'),
    foot: 'Nothing is sent until you send it from GitHub. GitHub reports are public, so leave out anything private.' }]);

  const devs = category('devices', 'Privacy & devices', [{ title: 'Privacy', body: html`
    ${row('Hide amounts', 'Blur every amount. Press P to switch.', html`<input ${SWITCH} aria-label="Hide amounts" data-pref="privacy"${privacy ? ' checked' : ''} data-onchange="App.togglePrivacy()">`)}
    ${row('Hide when I leave the app', 'Blur amounts as the app goes to the background, so the app switcher doesn’t show them',
      html`<input ${SWITCH} aria-label="Hide amounts when the app is in the background"${
        LS.get('privacyBg', false) ? ' checked' : ''} data-onchange="App.togglePrivacyBg(this.checked)">`)
    }${window.MONEY_DEMO ? '' : row('Sign out automatically', 'When the app isn’t used, even while it’s closed', html`<select aria-label="Sign out automatically" data-onchange="App.setAutoOut(this.value)">${
      htmlList(AUTO_OUT.map(([v, n]) => opt(v, n, autoOut())))}</select>`)}`,
    foot: 'Choose what follows you to your other devices under Sync & data → What syncs.' },
  ...passkeys ? [{ title: 'Fingerprint or face', body: passkeyRows(passkeys),
    foot: 'Your fingerprint and face stay on your device. Changing the dashboard password removes every one of these.' }] : [],
  // (an older server doesn't say which devices are signed in)
  ...devices ? [{ title: 'Signed in', body: html`${
      S.shortPassword ? row(html`Dashboard password <span class="chip warn">Short</span>`,
        'It has fewer than 12 characters, so it could be guessed. Set a longer DASH_PASSWORD on your server; every device then signs in again.', '') : ''
      }${
      deviceRows(devices)}`,
    foot: passkeys?.list.length ? 'Lost a phone? Sign it out here and remove its fingerprint or face sign-in above. Changing the dashboard password does both, for every device.'
      : 'Lost a phone? Sign it out here. Changing the dashboard password signs out every device.' }] : []]);

  // One category at a time: the list of them sits on the left on wide screens, and on phones it's the first screen,
  // where tapping one slides it in. The groups that have nothing to show (Apple Pay without the server key) drop out.
  const groups: Record<string, unknown> = { look, menu: menuCat, general, months, devices: devs, applepay: applePayHtml(ingest, cards, L.own.filter(a => isAsset(a) || isLiab(a))), currencies: cur, data, about: aboutHtml };
  const cats = SET_SECTIONS.filter(([id]) => groups[id] && String(groups[id]));
  const wide = innerWidth >= SET_WIDE, at = cats.find(c => c[0] === cat) || (wide ? cats[0] : null);
  const nav = htmlList(cats.map(([id, t]) => html`<a href="#/settings?s=${id}" class="${at && at[0] === id ? 'on' : ''}"${at && at[0] === id ? raw(' aria-current="page"') : ''}>${t}</a>`));
  // On a phone the list comes in blocks, a card each; beside the settings on a wide screen it is one plain list, evenly spaced
  const blocks = SET_BLOCKS.map(b => cats.filter(c => b.includes(c[0]))).filter(b => b.length);
  const menu = htmlList(blocks.map(b => html`<div class="panel set-panel set-menu">${
    htmlList(b.map(([id, t, hint]) => html`<a class="set-row" href="#/settings?s=${id}"><span class="set-label"><span>${t}</span><span class="sub-s">${
      hint
      }</span></span><svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></a>`))
    }</div>`));
  const back = html`<a class="set-back" href="#/settings"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>Settings</a>`;
  // The title is the page's top-level head like every other page; the back link (phones) and the category list sit under it
  const title = at && !wide ? html`${head(at[1], String(at[2] || ''), '')}${back}` : head('Settings', html`<span class="fm-stay">Preferences, data and your Firefly link</span>`, '');
  // One switch for the whole app, so it stays in reach: over every category on a wide screen, on the first screen on a phone
  const focus = at && !wide ? '' : html`<div class="panel set-panel set-focus">${row('Focus mode', 'Every page pared down to its key numbers and trends', html`<input ${SWITCH} aria-label="Focus mode" data-focus${focusOn() ? ' checked' : ''} data-onchange="App.focusMode(this.checked)">`)}</div>`;
  paint(html`${title}<div class="set-layout"><div class="set-side"><nav class="set-nav" id="setNav" aria-label="Settings categories">${nav}</nav></div><div class="settings">${focus}${at ? groups[at[0]] : menu}</div></div>`);
  });
};
/* ---------- The categories, with what's in each (the phone's list shows it under the name) ---------- */
const SET_WIDE = 1100;          // the width at which the category list sits beside the settings (money.css matches it)
const SET_SECTIONS: [string, string, string][] = [['look', 'Appearance', 'Theme, colors, text size, logos'], ['menu', 'Menu & cards', 'What shows in the menu and on Overview'],
  ['general', 'General', 'Language, formats, touch and keys'], ['months', 'Budgets & totals', 'Month start, warnings, what counts'], ['currencies', 'Currencies', 'Main currency, exchange rates'],
  ['applepay', 'Apple Pay', 'Add expenses as you pay'], ['devices', 'Privacy & devices', 'Hidden amounts, how and where you sign in'], ['data', 'Sync & data', 'Sync, export, webhooks, clean up'],
  ['about', 'About & feedback', 'Versions, problems, send an idea']];
// The phone's list comes in three blocks: how the app looks and feels, your money, and this install
const SET_BLOCKS = [['look', 'menu', 'general'], ['months', 'currencies', 'applepay'], ['devices', 'data', 'about']];
// Categories that became part of another one, and which, so their old addresses still lead there
const SET_MOVED: Record<string, string> = { sync: 'data', feedback: 'about' };
/* ---------- Customize colors: your own background, accent and (for the glass themes) light, tint and blur ---------- */
const themeName = () => { const t = THEMES.find(x => x[0] === shownTheme()); return t ? t[1] : ''; };
const themeNow = () => html`<i class="th-sw" style="background:${themeSwatch(currentTheme())};background-origin:border-box"></i>${themeLabel(currentTheme())}`;
// The colour the theme shows right now (yours, or its own), as #rrggbb for a colour well
function shown(v: string) {
  const x = getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  if (isHex(x)) return x.toLowerCase();
  const m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(x);
  return m ? '#' + m[1] + m[1] + m[2] + m[2] + m[3] + m[3] : '#000000';
}
// Text sits right on the background (titles, the month), so warn when the two get too close
function lowContrast() { const a = lum(shown('--bg')), b = lum(shown('--text')); return (Math.max(a, b) + .05) / (Math.min(a, b) + .05) < 4.5; }
// Frosted glass: what's behind the glass. Swatches hint at each scene's colors.
const SCENE_SW: Record<string, string> = {
  room: 'linear-gradient(135deg,#efe4d6,#b98a64 55%,#8a5a3c)', dunes: 'radial-gradient(circle at 70% 30%,#fff1d6 0 18%,transparent 22%),linear-gradient(180deg,#f3c9b8,#b5654a)',
  garden: 'linear-gradient(135deg,#fffbe6,#a9bf8e 50%,#5f8050)', coast: 'linear-gradient(180deg,#f2f8fb 30%,#3f87a3 52%,#e8d8bd 72%)',
  blossom: 'linear-gradient(135deg,#d47fa8,#fff4f8 50%,#a596e0)', night: 'radial-gradient(circle at 30% 40%,#ff7a3d 0 12%,transparent 15%),radial-gradient(circle at 70% 60%,#2bb3c9 0 10%,transparent 13%),linear-gradient(180deg,#3b2a6b,#120f1c)',
};
function scenePicker(c: Custom) {
  const cur = c.scene || 'room';
  const btns = htmlList(SCENES.map(([k, label]) => html`<button type="button" title="${label}" aria-label="${label} scene" class="${k === cur ? 'on' : ''}" style="background:${SCENE_SW[k]};background-origin:border-box" data-s="${k}" data-onclick="App.themeScene(this.dataset.s)"></button>`));
  const photo = LS.get(PHOTO_KEY, '');
  return html`<div class="themes scenes">${btns}${
    photo ? html`<button type="button" title="Your photo" aria-label="Your photo" class="${cur === 'photo' ? 'on' : ''}" style="background:center/cover url('${
      photo}')" data-onclick="App.themeScene('photo')"></button>` : ''
    }<label class="btn small">${
    photo ? 'New photo…' : 'Your photo…'}<input type="file" accept="image/*" hidden data-onchange="App.themePhoto(this)"></label></div>`;
}
// Interstellar: the place the sun and the weather follow, and the weather in the sky. Both stay on this device unless ticked under What syncs.
const SKY_WX: [string, string][] = [['off', 'Off'], ['live', 'Live (needs a place)'], ['clear', 'Preview: clear'], ['cloudy', 'Preview: cloudy'], ['fog', 'Preview: fog'], ['rain', 'Preview: rain'], ['snow', 'Preview: snow'], ['storm', 'Preview: storm']];
type SkyPlace = { name: string, lat: number, lon: number };
let skyFound: SkyPlace[] = [], skyTimer = 0, skySeq = 0;
function skyRows() {
  const loc = LS.get('skyLoc', null), wx = LS.get('skyWx', 'off'), here = LS.get('syncOff', false) || !SYNC_ITEMS.some(([, xs]) => xs.some(x => x.id === 'sky' && ticked(x, LS.get('syncPick'))));
  return html`
    ${row('Place', loc ? html`<strong>${loc.name || 'Your location'}</strong><br>${here ? 'The sun and live weather follow it. Kept on this device.' : 'The sun and live weather follow it.'}`
      : here ? 'Search for a city or postcode. Without one, the sky follows your time zone. Kept on this device.' : 'Search for a city or postcode. Without one, the sky follows your time zone.',
      loc ? html`<button class="btn small" type="button" data-onclick="App.skyClear()">Remove</button>` : '')}
    ${row('Find a place', '', html`<input type="search" aria-label="Search for a city or postcode" placeholder="City or postcode" autocomplete="off" maxlength="60" data-oninput="App.skySearch(this.value)">`)}
    <div id="sky-res" class="sky-res" role="status"></div>
    ${row('Use my location', 'Optional. Your browser asks first. Rounded to about 10 km.', html`<button class="btn small" type="button" data-onclick="App.skyLocation()">Use my location</button>`)}
    ${row('Weather', 'Live asks Open-Meteo through this server, not from your browser. Previews show an effect now.', html`<select aria-label="Weather in the sky" data-onchange="App.skyWeather(this.value)">${htmlList(SKY_WX.map(([v, n]) => opt(v, n, wx)))}</select>`)}`;
}
const skyChanged = () => window.dispatchEvent(new Event('skyprefs'));
const skyMsg = (t: string) => html`<p class="sub-s" style="margin:8px 0">${t}</p>`;
const skyRes = (h: unknown) => { const e = document.getElementById('sky-res'); if (e) e.innerHTML = String(h); };
function skySearch(q: string) {
  clearTimeout(skyTimer); q = q.trim(); const seq = ++skySeq;
  if (q.length < 2) { skyFound = []; skyRes(''); return; }
  skyTimer = window.setTimeout(async () => {
    skyRes(skyMsg('Searching…'));
    try {
      const r = await fetch('/api/geo?q=' + encodeURIComponent(q) + '&l=' + (['es', 'de', 'it', 'fr', 'zh-CN', 'zh-TW'].find(l => l === LS.get('lang', '')) || 'en'), { credentials: 'same-origin' });
      const j = r.ok ? await r.json() as { results?: { name: string, admin1?: string, country?: string, latitude: number, longitude: number }[] } : null;
      if (seq !== skySeq) return;
      if (!j) { skyFound = []; skyRes(skyMsg('Place search isn’t available right now.')); return; }
      skyFound = (j.results || []).map(x => ({ name: [x.name, x.admin1, x.country].filter((v, i, a) => v && a.indexOf(v) === i).join(', '), lat: Math.round(x.latitude * 10) / 10, lon: Math.round(x.longitude * 10) / 10 }));
      skyRes(skyFound.length ? htmlList(skyFound.map((f, i) => html`<button class="sky-pick" type="button" data-i="${i}" data-onclick="App.skyPick(this.dataset.i)">${f.name}</button>`)) : skyMsg('No places found.'));
    } catch (e) { if (seq === skySeq) { skyFound = []; skyRes(skyMsg('Place search isn’t available right now.')); } }
  }, 350);
}
function skyPick(i: string) {
  const f = skyFound[+i]; if (!f) return;
  LS.set('skyLoc', { lat: f.lat, lon: f.lon, name: f.name }); skyFound = []; skyChanged(); drawThemeCustom(); buzz(8);
}
function skyClear() { LS.set('skyLoc', null); skyChanged(); drawThemeCustom(); }
function skyLocation() {
  if (!navigator.geolocation) { toast('This browser can’t share its location'); return; }
  navigator.geolocation.getCurrentPosition(p => {
    LS.set('skyLoc', { lat: Math.round(p.coords.latitude * 10) / 10, lon: Math.round(p.coords.longitude * 10) / 10, name: '' });
    skyChanged(); drawThemeCustom(); buzz(8);
  }, () => toast('Location is off for this site. Allow it in your browser settings.'), { maximumAge: 36e5, timeout: 15000 });
}
function skyWeather(v: string) {
  if (!SKY_WX.some(x => x[0] === v)) return;
  if (v === 'live' && !LS.get('skyLoc', null)) toast('Choose a place for live weather');
  LS.set('skyWx', v); skyChanged();
}
function customizer() {
  const t = shownTheme();
  if (t === 'auto') return html`<p class="sub-s" style="margin:4px 0 0">Calm switches between light and dark with your system, so it can’t take your own colors. Pick Calm light, Calm dark or another theme to customize it.</p>`;
  const c: Custom = readCustom()[t] || {}, num = (v: string) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(v)) || 0;
  const frost = num('--glass-tint'), blur = num('--glass-blur');
  return html`
    ${row('Background', html`Behind everything<span class="up tc-warn"${lowContrast() ? '' : ' hidden'}>. Text may be hard to read on this color.</span>`,
      html`<input type="color" aria-label="Background color" value="${shown('--bg')}" data-oninput="App.themeVar('bg', this.value)">`)}
    ${row('Accent', 'Buttons, switches and highlights', html`<input type="color" aria-label="Accent color" value="${shown('--accent')}" data-oninput="App.themeVar('accent', this.value)">`)}
    ${t === 'interstellar' ? skyRows() : ''}
    ${t === 'frosted' ? row('Scene', 'What’s behind the glass', scenePicker(c)) : ''}
    ${t === 'glass' || t === 'frosted' || t === 'spatial' || t === 'matte' || t === 'polar' ? html`
    ${row(t === 'glass' ? 'Light' : 'Room', t === 'glass' ? 'The three colors glowing behind the glass' : 'The three colors of the room behind the glass',
      html`<input type="color" aria-label="First light color" value="${
        shown('--glow1')}" data-oninput="App.themeVar('glow1', this.value)"><input type="color" aria-label="Second light color" value="${
        shown('--glow2')}" data-oninput="App.themeVar('glow2', this.value)"><input type="color" aria-label="Third light color" value="${
        shown('--glow3')}" data-oninput="App.themeVar('glow3', this.value)">`)
    }
    ${row('Glass tint', 'The color of the cards', html`<input type="color" aria-label="Glass tint" value="${shown('--glass-base')}" data-oninput="App.themeVar('tint', this.value)">`)}
    ${row('Frost', 'Clear to solid', html`<input type="range" min="0" max="90" step="1" aria-label="Frost" value="${frost}" data-oninput="App.themeRange('frost', this)"><output>${frost}%</output>`)}
    ${row('Blur', 'How much the light softens behind the cards', html`<input type="range" min="0" max="60" step="1" aria-label="Blur" value="${blur}" data-oninput="App.themeRange('blur', this)"><output>${blur}px</output>`)}
    ${t === 'glass' ? row('Moving light', 'Let the light drift slowly', html`<input ${SWITCH} aria-label="Moving light"${c.motion === true ? ' checked' : ''} data-onchange="App.themeVar('motion', this.checked)">`) : ''}` : ''}
    ${Object.keys(c).length ? row('', '', html`<button class="btn small" type="button" data-onclick="App.resetThemeCustom()">Reset ${themeName()}</button>`) : ''}`;
}
// The same colors as one row, for the theme switcher (core/themeedit.ts). The sky's place and weather stay in Settings
function ownColors() {
  const t = shownTheme();
  if (t === 'auto') return html`<p>Pick Calm light or Calm dark to set your own colors.</p>`;
  const c: Custom = readCustom()[t] || {}, num = (v: string) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(v)) || 0;
  const glassy = ['glass', 'frosted', 'spatial', 'matte', 'polar'].includes(t), frost = num('--glass-tint'), blur = num('--glass-blur');
  return html`
    ${t === 'interstellar' ? '' : html`<label><input type="color" aria-label="Background color" value="${shown('--bg')}" data-oninput="App.themeVar('bg', this.value)"><span>Background</span></label>`}
    <label><input type="color" aria-label="Accent color" value="${shown('--accent')}" data-oninput="App.themeVar('accent', this.value)"><span>Accent</span></label>
    ${glassy ? html`<div class="te-set"><input type="color" aria-label="First light color" value="${shown('--glow1')}" data-oninput="App.themeVar('glow1', this.value)"><input type="color" aria-label="Second light color" value="${
      shown('--glow2')}" data-oninput="App.themeVar('glow2', this.value)"><input type="color" aria-label="Third light color" value="${shown('--glow3')}" data-oninput="App.themeVar('glow3', this.value)"><span>${t === 'glass' ? 'Light' : 'Room'}</span></div>
    <label><input type="color" aria-label="Glass tint" value="${shown('--glass-base')}" data-oninput="App.themeVar('tint', this.value)"><span>Glass tint</span></label>
    <label><span>Frost</span><input type="range" min="0" max="90" step="1" aria-label="Frost" value="${frost}" data-oninput="App.themeRange('frost', this)"><output>${frost}%</output></label>
    <label><span>Blur</span><input type="range" min="0" max="60" step="1" aria-label="Blur" value="${blur}" data-oninput="App.themeRange('blur', this)"><output>${blur}px</output></label>` : ''}
    ${t === 'frosted' ? html`<div class="te-set"><span>Scene</span>${scenePicker(c)}</div>` : ''}
    ${t === 'glass' ? html`<label><span>Moving light</span><input ${SWITCH} aria-label="Moving light"${c.motion === true ? ' checked' : ''} data-onchange="App.themeVar('motion', this.checked)"></label>` : ''}
    <button type="button" class="te-reset" data-onclick="App.resetThemeCustom()"${Object.keys(c).length ? '' : ' hidden'}>Reset</button>
    <span class="tc-warn" role="status"${lowContrast() ? '' : ' hidden'}>Text may be hard to read on this color.</span>`;
}
// Redraw after the theme changes (setTheme) or the colors are reset
function drawThemeCustom() {
  document.querySelectorAll('.theme-custom').forEach(e => { e.innerHTML = String(customizer()); });
  document.querySelectorAll('.tc-name').forEach(e => { e.textContent = themeName(); });
  document.querySelectorAll('.th-now').forEach(e => { e.innerHTML = String(themeNow()); });
  document.querySelectorAll('.te-own').forEach(e => { e.innerHTML = String(ownColors()); });
}
function saveCustom(k: keyof Custom, v: string | number | boolean) {
  const t = shownTheme(), all = readCustom(), had = !!all[t];
  all[t] = { ...all[t], [k]: v };
  coloring(); LS.set(KEY, all); applyCustom(t);
  document.querySelectorAll<HTMLElement>('.te-own .te-reset').forEach(e => { e.hidden = false; });
  if (!had) drawThemeCustom();        // shows the Reset button (the colour well being dragged stays: same value)
}
function themeVar(k: keyof Custom, v: string | boolean) {
  saveCustom(k, v);
  if (k === 'bg' || k === 'accent') { clearTimeout(warnSoon); warnSoon = window.setTimeout(warn, 160); }
}
// Reading the colors back makes the browser restyle the whole page at once, so it waits until the picker rests
let warnSoon = 0;
function warn() { const low = lowContrast(); document.querySelectorAll<HTMLElement>('.tc-warn').forEach(e => reveal(e, low)); }
function themeRange(k: 'frost' | 'blur', input: HTMLInputElement) {
  const v = +input.value, out = input.nextElementSibling;
  if (out) out.textContent = v + (k === 'blur' ? 'px' : '%');
  saveCustom(k, v);
}
// A scene brings its own colors, so picking one drops colors you'd set for the last
function themeScene(k: string) {
  if (k !== 'photo' && !SCENES.some(x => x[0] === k)) return;
  const t = shownTheme(), all = readCustom(), c = { ...all[t], scene: k };
  delete c.bg; delete c.glow1; delete c.glow2; delete c.glow3; delete c.accent;
  all[t] = c; LS.set(KEY, all); applyCustom(t); drawThemeCustom(); buzz(8);
}
// Your own photo behind the glass: made smaller (it's blurred anyway) and kept on this device, and on the others when it's ticked under What syncs
function themePhoto(input: HTMLInputElement) {
  const f = input.files && input.files[0]; if (!f) return;
  const img = new Image(), url = URL.createObjectURL(f);
  img.onload = () => {
    URL.revokeObjectURL(url);
    const k = Math.min(1, 1200 / Math.max(img.width, img.height)), cv = document.createElement('canvas');
    cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
    cv.getContext('2d')!.drawImage(img, 0, 0, cv.width, cv.height);
    const data = cv.toDataURL('image/jpeg', .8);
    LS.set(PHOTO_KEY, data);
    if (LS.get(PHOTO_KEY, '') !== data) { toast('That photo is too big to keep. Try a smaller one.'); return; }
    themeScene('photo');
  };
  img.onerror = () => { URL.revokeObjectURL(url); toast('Couldn’t open that photo'); };
  img.src = url;
}
function setLook(k: string, v: string) {
  const list = k === 'textSize' ? TEXT_SIZES : CORNERS; if (!list.some(x => x[0] === v)) return;
  LS.set(k, v); applyLook(); buzz(8);
}
const tabChoices = () => [''].concat(menuPages());
const menuPages = () => NAV_GROUPS.flatMap(g => g[1]).filter(r => r);
// Each page in its menu group's order, with an on/off switch and up/down buttons
function menuRows() {
  const hid = navHidden(), ord = navOrder();
  return htmlList(NAV_GROUPS.map(([title, rs]) => {
    const sorted = [...rs].filter(r => r).sort((a, b) => (ord.indexOf(a) + 1 || 99) - (ord.indexOf(b) + 1 || 99));
    return html`${title && sorted.length ? html`<div class="eyebrow menu-h">${title}</div>` : ''}${htmlList(sorted.map((r, i) => { const n = navItem(r);
      return html`<div class="set-row"><span class="set-label">${n[1]}</span><span class="set-ctl"><button type="button" class="btn small" aria-label="Move ${
        n[1]} up" data-r="${r}" data-onclick="App.moveNavPage(this.dataset.r, -1)"${
        i === 0 ? ' disabled' : ''}>↑</button><button type="button" class="btn small" aria-label="Move ${n[1]} down" data-r="${
        r}" data-onclick="App.moveNavPage(this.dataset.r, 1)"${i === sorted.length - 1 ? ' disabled' : ''}>↓</button><input ${SWITCH} aria-label="${n[1]}"${
        hid.includes(r) ? '' : ' checked'} data-r="${r}" data-onchange="App.toggleNavPage(this.dataset.r, this.checked)"></span></div>`;
    }))
      }`;
  }));
}
const curRoute = () => location.hash.replace(/^#\//, '').split(/[?/]/)[0];
function redrawMenuPages() { document.querySelectorAll('.menu-pages').forEach(e => { e.innerHTML = String(menuRows()); }); drawNav(curRoute()); }
function moveNavPage(r: string, d: number) {
  const g = NAV_GROUPS.find(x => x[1].includes(r)); if (!g) return;
  const ord = navOrder(), cur = g[1].filter(x => x).sort((a, b) => (ord.indexOf(a) + 1 || 99) - (ord.indexOf(b) + 1 || 99)), i = cur.indexOf(r), j = i + d;
  if (j < 0 || j >= cur.length) return;
  [cur[i], cur[j]] = [cur[j], cur[i]];
  LS.set('navOrder', [...ord.filter(x => !cur.includes(x)), ...cur]); redrawMenuPages(); buzz(8);
}
function setTab(i: string, r: string) {
  const t = [...tabPages()], k = +i; if (!(k >= 0 && k < 3)) return;
  const o = t.indexOf(r); if (o >= 0 && o !== k) t[o] = t[k];       // picking a page that's already a tab swaps the two
  t[k] = r; LS.set('tabs', t);
  document.querySelectorAll('.tab-pick')
    .forEach(e => {
      e.innerHTML = String(htmlList([0, 1,
        2].map(n => html`<select aria-label="Tab ${n + 1}" data-i="${n}" data-onchange="App.setTab(this.dataset.i, this.value)">${
          htmlList(tabChoices().map(p => opt(p, navItem(p)[1], tabPages()[n])))}</select>`)));
    });
  if (App.drawTabbar) App.drawTabbar(curRoute()); buzz(8);
}
const autoOn = (): AutoTheme => LS.get('autoTheme', {}) || {};
const autoHint = () => autoOn().on ? 'Switches to ' + themeLabelOf(autoOn().night || AUTO_DEFAULT.night) + ' at ' + (autoOn().from || AUTO_DEFAULT.from) + ' and back at ' + (autoOn().to || AUTO_DEFAULT.to) + '. Picking a theme yourself turns this off.' : 'Use one theme by day and another at night';
const themeLabelOf = (k: string) => (THEMES.find(t => t[0] === k) || [k, k])[1];
function drawAutoTheme() { if (curRoute() === 'settings') route({ quiet: true }); }
function autoSet(k: string, v: string | boolean) {
  const a = { ...autoOn(), [k]: v } as AutoTheme;
  if (k === 'on' && v && !a.day) { a.day = AUTO_DEFAULT.day; a.night = AUTO_DEFAULT.night; a.from = AUTO_DEFAULT.from; a.to = AUTO_DEFAULT.to; }
  LS.set('autoTheme', a); buzz(8);
  const now = autoThemeNow(); if (now) setTheme(now, false);
  route({ quiet: true });
}
const LOOK_KEYS = ['moneyTheme', 'textSize', 'corners', 'compact', 'sidePos', 'navHidden', 'navOrder', 'tabs', 'autoTheme', 'themeCustom'];
function lookCopy() {
  const out: Record<string, unknown> = {};
  LOOK_KEYS.forEach(k => { try { const v = localStorage.getItem((k === 'moneyTheme' ? '' : 'money.') + k); if (v !== null) out[k] = k === 'moneyTheme' ? v : JSON.parse(v); } catch (e) { /* skip */ } });
  const text = JSON.stringify({ firefly: 'look', v: 1, ...out });
  (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast('Look copied'), () => { const t = document.getElementById('look-paste') as HTMLTextAreaElement | null; if (t) { t.value = text; t.select(); } toast('Copy it from the box below'); });
}
function lookPaste() {
  const box = document.getElementById('look-paste') as HTMLTextAreaElement | null; if (!box) return;
  let d: Record<string, unknown>;
  try { d = JSON.parse(box.value); if (!d || d.firefly !== 'look') throw 0; } catch (e) { toast('That isn’t a saved look'); return; }
  LOOK_KEYS.forEach(k => { if (d[k] === undefined) return; if (k === 'moneyTheme') { if (typeof d[k] === 'string' && THEMES.some(t => t[0] === d[k])) try { localStorage.setItem('moneyTheme', d[k] as string); App.prefChanged('moneyTheme'); } catch (e) { /* skip */ } } else LS.set(k, d[k]); });
  const t = localStorage.getItem('moneyTheme') || 'auto'; applyLook(); applyCustom(t);
  if (t !== currentTheme()) setTheme(t, false);
  route({ quiet: true }); toast('Look applied');
}
function setSidePos(v: string) {
  if (!SIDE_POS.some(x => x[0] === v)) return;
  LS.set('sidePos', v); applyLook(); buzz(8); dispatchEvent(new Event('resize'));
}
function toggleNavPage(r: string, on: boolean) {
  const hid = navHidden().filter(x => x !== r); if (!on) hid.push(r);
  LS.set('navHidden', hid); drawNav(curRoute()); buzz(8);
}
// The menu has its own reset, so putting the look back never loses pages you hid or moved
function resetLook() {
  LS.set('textSize', 'm'); LS.set('corners', 'm'); LS.set('compact', false);
  document.documentElement.classList.remove('compact'); applyLook();
  const all = readCustom(), c = all[shownTheme()];
  if (c) { delete c.accent; delete c.bg; delete c.glow1; delete c.glow2; delete c.glow3; delete c.tint; LS.set(KEY, all); applyCustom(shownTheme()); }
  route({ quiet: true }); buzz(8); toast('Appearance reset');
}
function resetMenu() {
  LS.set('sidePos', 'left'); LS.set('navHidden', []); LS.set('navOrder', []); LS.set('tabs', TAB_DEFAULT);
  if (App.drawTabbar) App.drawTabbar(curRoute()); drawNav(curRoute()); applyLook(); dispatchEvent(new Event('resize'));
  route({ quiet: true }); buzz(8); toast('Menu reset');
}
function resetThemeCustom() {
  const all = readCustom();
  delete all[shownTheme()];
  LS.set(KEY, all); applyCustom(); drawThemeCustom();
}
// The build stamped into the Docker image by GitHub, e.g. "c78fd51 · 2026-09-30". Empty for a local build or plain files.
function moneyVersion() {
  const m = document.querySelector<HTMLMetaElement>('meta[name="money-version"]'), v = m ? m.content.trim() : '';
  return v && !v.startsWith('$') ? v : '';
}
async function currency(code: string, action: string) {
  if (!code) return;
  await withAuth(async () => {
    try { await api('/currencies/' + code + '/' + action, { method: 'POST' }); }
    catch (e) {
      if (action === 'primary') await api('/currencies/' + code + '/default', { method: 'POST' });
      else if (action === 'disable' && (e as ApiError).status === 409) return disableInUse(code);
      else throw e;
    }
    invalidate(); toast(({ enable: 'Enabled ', disable: 'Disabled ', primary: 'Main currency is now ' } as Record<string, string>)[action] + code); route();
  });
}
// Firefly refuses (409) to disable a currency that anything still uses. Exchange rates are the usual
// culprit (Firefly adds a set of EUR rates itself), so offer to remove those and try again.
async function disableInUse(code: string) {
  const rates = (S.rates || []).filter(x => [x.attributes.from_currency_code || x.attributes.from, x.attributes.to_currency_code || x.attributes.to].includes(code));
  if (!rates.length) {
    return confirmBox(code + ' is still in use', 'Firefly won’t disable ' + code + ' while an account, bill, budget, piggy bank or transaction uses it. Change those to another currency first.', 'OK');
  }
  if (!await confirmBox(code + ' is still in use', code + ' has ' + rates.length + ' exchange rate' + (rates.length === 1 ? '' : 's') + ', which stops Firefly from disabling it. Remove ' +
    (rates.length === 1 ? 'that rate' : 'those rates') + ' and disable ' + code + '?', 'Remove & disable')) return;
  let done = 0;
  for (const x of rates) { try { await api('/exchange-rates/' + x.id, { method: 'DELETE' }); done++; } catch (e) { if (e instanceof AuthError) throw e; } }
  try {
    await api('/currencies/' + code + '/disable', { method: 'POST' });
    toast('Removed ' + done + ' rate' + (done === 1 ? '' : 's') + ' and disabled ' + code);
  } catch (e) {
    if ((e as ApiError).status !== 409) throw e;
    await confirmBox(code + ' is still in use', 'The exchange rates are gone, but something else still uses ' + code + ' — an account, bill, budget, piggy bank or transaction. Change those first.', 'OK');
  }
  invalidate(); route();
}
async function addRate(f: HTMLFormElement) {
  if (f.f.value === f.t.value) return toast('Pick two different currencies.');
  await withAuth(async () => { await api('/exchange-rates', { method: 'POST', body: { from: f.f.value, to: f.t.value, rate: String(num(f.r.value)), date: f.d.value } }); toast('Rate added'); route(); });
}
async function deleteRate(id: string) {
  if (!await confirmBox('Remove this exchange rate?', 'Amounts it converted will use another rate you have, or show as not converted.', 'Remove')) return;
  await withAuth(async () => { await api('/exchange-rates/' + id, { method: 'DELETE' }); toast('Rate removed'); route(); });
}
async function exportData(kind: string, btn: HTMLButtonElement) {
  btn.disabled = true;
  await withAuth(async () => {
    const params: Record<string, string> = { type: 'csv' };
    if (kind === 'transactions') { params.start = el<HTMLInputElement>('ex-start').value; params.end = el<HTMLInputElement>('ex-end').value; }
    const blob = await api<Blob>('/data/export/' + kind, { params, as: 'blob' });
    saveBlob(blob, 'firefly-' + kind + '-' + todayIso() + '.csv');
  });
  btn.disabled = false;
}
async function addHook(f: HTMLFormElement) {
  const body = { title: f.t.value.trim(), url: f.u.value.trim(), active: true, trigger: f.w.value, response: f.r.value, delivery: 'JSON',
    triggers: [f.w.value], responses: [f.r.value], deliveries: ['JSON'] };
  if (!/^https?:\/\//.test(body.url)) return toast('The URL must start with http:// or https://');
  await withAuth(async () => { await api('/webhooks', { method: 'POST', body }); toast('Webhook added'); route(); });
}
async function toggleHook(id: string, on: boolean) {
  await withAuth(async () => {
    try { await api('/webhooks/' + id, { method: 'PUT', body: { active: on } }); }
    catch (e) { const box = document.querySelector<HTMLInputElement>('input[data-onchange*="toggleHook(\'' + id + '\'"]'); if (box) box.checked = !on; throw e; }   // back to what the server still has
    toast(on ? 'Webhook on' : 'Webhook off');
  });
}
async function deleteHook(id: string) {
  if (!await confirmBox('Delete this webhook?', 'Firefly will stop calling that address.')) return;
  await withAuth(async () => { await api('/webhooks/' + id, { method: 'DELETE' }); toast('Webhook deleted'); route(); });
}

// Apple Pay auto-logging (gateway/ingest.ts): the address and key the iPhone Shortcut sends each payment to.
// Null when this server doesn't have it (an older image, or the app's files on some other web server).
// The key doesn't change while the server runs, so it's asked for once.
let ingestKeyMemo: string | null = null;
async function ingestKey(): Promise<string | null> {
  if (ingestKeyMemo) return ingestKeyMemo;
  try {
    const r = await fetch('/api/money-ingest', { cache: 'no-store', headers: { 'X-Money': '1' } });
    return ingestKeyMemo = r.ok ? (await r.json()).key || null : null;
  } catch (e) { return null; }
}
// Which account each Wallet card goes to, when its name doesn't say (gateway/ingest.ts reads the same preference).
// unmatched: cards the server couldn't place, so you can pick their account here.
type Cards = { exists: boolean, cards: Record<string, string>, unmatched: string[], applePayTag: boolean, failed?: boolean };
const CARD_PREF = 'money_cards';
let cardState: Cards = { exists: false, cards: {}, unmatched: [], applePayTag: true }, cardNames: string[] = [];
// Kept until the next refresh (S.freshAfter), so redrawing Settings doesn't ask Firefly again; saving updates it.
let cardsMemo: { t: number, v: Cards } | null = null;
async function loadCards(): Promise<Cards> {
  if (cardsMemo && cardsMemo.t >= S.freshAfter) return cardsMemo.v;
  const v = await fetchCards(); if (!v.failed) cardsMemo = { t: Date.now(), v }; return v;
}
async function fetchCards(): Promise<Cards> {
  try {
    const r = await api<One<FFPreference>>('/preferences/' + CARD_PREF, { fresh: true }), d = r && r.data && r.data.attributes ? r.data.attributes.data as string | Partial<Cards> : null;
    const v: Partial<Cards> | null = typeof d === 'string' ? JSON.parse(d) : d;
    return { exists: true, cards: (v && v.cards) || {}, unmatched: (v && v.unmatched) || [], applePayTag: !v || v.applePayTag !== false };
  } catch (e) { return { exists: false, cards: {}, unmatched: [], applePayTag: true, failed: (e as ApiError).status !== 404 }; }   // only a 404 means none saved yet
}
async function saveCards() {
  if (cardState.failed) return void toast('Couldn’t load your saved cards, so nothing was changed. Reload Settings and try again.');
  const data = JSON.stringify({ cards: cardState.cards, unmatched: cardState.unmatched, applePayTag: cardState.applePayTag });
  await withAuth(async () => {
    if (cardState.exists) await api('/preferences/' + CARD_PREF, { method: 'PUT', body: { data }, keepCache: true });
    else { await api('/preferences', { method: 'POST', body: { name: CARD_PREF, data }, keepCache: true }); cardState.exists = true; }
    cardsMemo = { t: Date.now(), v: cardState };
    toast('Saved');
  });
}
const sameCard = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
async function setCardAccount(i: number, id: string) {
  const name = cardNames[i]; if (name === undefined) return;
  if (id) cardState.cards[name] = id; else delete cardState.cards[name];
  cardState.unmatched = cardState.unmatched.filter(x => !sameCard(x, name));
  await saveCards(); route();
}
async function removeCard(i: number) {
  const name = cardNames[i]; if (name === undefined) return;
  delete cardState.cards[name]; cardState.unmatched = cardState.unmatched.filter(x => !sameCard(x, name));
  await saveCards(); route();
}
async function setApplePayTag(on: boolean) {
  cardState.applePayTag = !!on;
  await saveCards(); route();
}
async function addCard(f: HTMLFormElement) {
  const name = (f.elements.namedItem('n') as HTMLInputElement).value.trim(), id = (f.elements.namedItem('a') as HTMLSelectElement).value;
  if (!name || !id) return toast('Type the card’s name as Wallet shows it, and pick its account.');
  Object.keys(cardState.cards).forEach(k => { if (sameCard(k, name)) delete cardState.cards[k]; });
  cardState.cards[name] = id; cardState.unmatched = cardState.unmatched.filter(x => !sameCard(x, name));
  await saveCards(); route();
}
function cardsHtml(cards: Cards | null, accounts: Account[]) {
  if (!cards) return '';
  cardState = cards;
  cardNames = Object.keys(cards.cards).concat(cards.unmatched.filter(u => !Object.keys(cards.cards).some(k => sameCard(k, u))));
  const options = (sel: string, none: string) => html`${opt('', none, sel)}${htmlList(accounts.map(a => opt(a.id, a.name, sel)))}`;
  const needs = cardNames.filter(n => !cards.cards[n]).length;
  return more('cards', 'Cards', needs ? html`<span class="chip warn">${needs} need${needs === 1 ? 's' : ''} an account</span>` : cardNames.length || '',
    html`<p class="sub-s" style="margin:0 0 8px">Money finds the account by the card’s name in Wallet. When the names differ, pick the account here. Cards Money couldn’t place show up here after their first payment.</p>${
      cardNames.length ? html`<div class="list">${
        htmlList(cardNames.map((n, i) => {
          const id = cards.cards[n] || '';
          return html`<div class="row" style="flex-wrap:wrap;gap:8px"><span class="name" style="min-width:0">${
            n}${
            id ? '' : html` <span class="chip warn">Needs an account</span>`
            }</span><span style="display:flex;gap:8px;align-items:center;min-width:0;flex:1 1 200px"><select aria-label="Account for this card" data-onchange="App.setCardAccount(${
            i}, this.value)" style="flex:1;min-width:0">${
            options(id, 'Pick an account')}</select><button class="link" type="button" data-onclick="App.removeCard(${i})">Remove</button></span></div>`;
        }))
        }</div>` : ''
      }<form style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap" data-onsubmit="event.preventDefault();App.addCard(this)"><input name="n" type="text" placeholder="Card name in Wallet" aria-label="Card name in Wallet" style="flex:1;min-width:140px"><select name="a" aria-label="Account" style="flex:1;min-width:140px">${
      options('', 'Pick an account')}</select><button class="btn small">Add</button></form>`,
    needs > 0);
}
function applePayHtml(key: string | null, cards: Cards | null, accounts: Account[]) {
  if (!key) return '';
  const url = location.origin + '/api/money-ingest';
  return group('applepay', 'Apple Pay', html`
    ${row('Address', html`<code class="set-code">${url}</code>`, html`<button class="link" type="button" data-onclick="App.copyText('${url}', 'Address copied')">Copy</button>`)}
    <div class="set-row"><div class="set-label"><div>Key</div><div class="sub-s">Treat it like a password: anyone with it can add expenses.</div></div><div class="set-ctl set-key"><input id="applePayKey" type="password" readonly value="${
    key
    }" aria-label="Apple Pay key" autocomplete="off" spellcheck="false" data-onclick="App.selectKey()"><button class="link" type="button" data-onclick="App.showKey(this)">Show</button><button class="link" type="button" data-onclick="App.copyText('${
    key}', 'Key copied')">Copy</button></div></div>
    ${row('Add Apple Pay tag', 'Keep a searchable “Apple Pay” tag on these payments.', html`<input ${SWITCH} aria-label="Add Apple Pay tag"${cards?.applePayTag !== false ? ' checked' : ''} data-onchange="App.setApplePayTag(this.checked)">`)}
    ${cardsHtml(cards, accounts)}
    ${more('applepay-how', 'How it works', '',
      html`<p class="sub-s">An iPhone Shortcut sends the amount, merchant, card and (optionally) location here when you pay. Money adds the expense to the card’s account, reuses the category, budget and tags from the merchant’s recent movements, and stores location in Firefly’s location fields. The Apple Pay tag is optional above. Your iPhone must be able to reach this address when you pay, so outside your home network it needs a VPN (like Tailscale) or a reverse proxy. Changing the dashboard password or Firefly token gives a new key.</p>`)
    }`,
    html`Log purchases the moment you pay. <a class="link" href="https://www.icloud.com/shortcuts/0438843e50e74fb89c7fa20e4eda6ca0" target="_blank" rel="noopener">Add the shortcut ↗</a> (it asks for the address and key) · <a class="link" href="https://github.com/Muffy0906/firefly-money/blob/main/docs/apple-pay.md" target="_blank" rel="noopener">Setup guide ↗</a>`);
}
// The Clipboard API only works over HTTPS (or localhost), and most installs are plain HTTP on a home network,
// so fall back to the older copy command, and if that's blocked too, show the key selected for copying by hand.
const copyProblems = () => copyText(problemReport(moneyVersion()), 'Details copied');
async function copyText(text: string, done: string) {
  try {
    if (window.isSecureContext && navigator.clipboard) { await navigator.clipboard.writeText(text); return toast(done); }
  } catch (e) { /* blocked: try the old way */ }
  const ta = document.createElement('textarea');
  ta.value = text; ta.readOnly = true; ta.setAttribute('aria-hidden', 'true');
  ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0';
  document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (e) { /* not supported */ }
  ta.remove();
  if (ok) return toast(done);
  const key = document.getElementById('applePayKey') as HTMLInputElement | null;
  if (key && key.value === text) { if (key.type === 'password') showKey(key.parentElement!.querySelector('button')); else selectKey(); return toast('Your browser blocked copying. The key is selected: copy it from there.'); }
  toast('Your browser blocked copying. Select the text and copy it yourself.');
}
function selectKey() { const k = el<HTMLInputElement>('applePayKey'); k.focus(); k.select(); k.setSelectionRange(0, k.value.length); }
function showKey(btn: HTMLElement | null) {
  const k = el<HTMLInputElement>('applePayKey'), hide = k.type === 'text' && btn && btn.textContent === 'Hide';
  k.type = hide ? 'password' : 'text';
  if (btn) btn.textContent = hide ? 'Show' : 'Hide';
  if (!hide) selectKey();
}

function toggleOneOffs(on: boolean) { LS.set('skipOneOffs', !!on); PAGES.clear(); toast(on ? 'One-offs left out of spending' : 'One-offs counted again'); }
function toggleHideClosed(on: boolean) { LS.set('hideInactive', !!on); CACHE.clear(); clearCache(); PAGES.clear(); toast(on ? 'Closed accounts left out' : 'Closed accounts counted again'); }
function toggleLogos(on: boolean) { LS.set('logos', !!on); toast(on ? 'Logos on' : 'Logos off'); }
function toggleKeys(on: boolean) { LS.set('keys', !!on); toast(on ? 'Shortcuts on' : 'Shortcuts off'); }
function toggleHaptics(on: boolean) { LS.set('haptics', !!on); hapticLids(); if (on) buzz(); toast(on ? 'Haptics on' : 'Haptics off'); }
// The month start day: stay on the current month, and redraw every page with the new ranges
function setCycleDay(v: string) { LS.set('cycleDay', Math.min(28, Math.max(1, Math.floor(num(v)) || 1))); S.all = false; [S.y, S.m] = nowMonth(); PAGES.clear(); toast('Months now start on the ' + ordinal(cycleDay())); route(); }
// Hours of work (core/worklens.ts): every amount list is drawn again with or without the hours
function toggleWorkLens(on: boolean) { LS.set('workLens', !!on); PAGES.clear(); toast(on ? 'Purchases show the hours of work they cost' : 'Hours of work off'); if (on) learnRate(); route({ quiet: true }); }
/* ---------- Number & date format ----------
   Automatic follows the browser's language; the others are the common ways of writing amounts and dates. */
const LOCALES = ['en-US', 'en-GB', 'en-CA', 'en-AU', 'en-IN', 'de-DE', 'de-CH', 'fr-FR', 'fr-CA', 'es-ES', 'es-MX', 'it-IT', 'nl-NL', 'pt-PT', 'pt-BR', 'sv-SE', 'da-DK', 'nb-NO', 'fi-FI', 'pl-PL', 'cs-CZ', 'ja-JP', 'zh-CN', 'ko-KR'];
const langName = (tag: string) => { try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(tag) || tag; } catch (e) { return tag; } };
function localeOptions() {
  const pick = String(LS.get('locale', '') || '');
  const list = pick && !LOCALES.includes(pick) ? [...LOCALES, pick] : LOCALES;
  return [opt('', 'Automatic', pick), ...list.map(t => opt(t, langName(t), pick))];
}
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const localeSample = () => money(1234.56) + ' · ' + fmtDate(todayIso()) + ' · weeks start on ' + DAYS[weekStart()];
function setLocale(v: string) { LS.set('locale', v); PAGES.clear(); S.pageKey = ''; toast('Amounts and dates now look like ' + money(1234.56) + ' and ' + fmtDate(todayIso())); route({ quiet: true }); }
// The language is read once at start, so the page reloads to apply it (core/spanish.ts)
function setLang(v: string) { LS.set('lang', LANGS.some(([code]) => code === v) ? v : 'en'); location.reload(); }
function setWorkHours(v: string) { LS.set('workHours', Math.min(168, Math.max(1, num(v))) || 40); PAGES.clear(); route({ quiet: true }); }
function toggleWorkSource(i: number, on: boolean) { const n = workSources()[i]; if (n == null) return; const k = workSkip().filter(x => x !== n); setWorkSkip(on ? k : [...k, n]); PAGES.clear(); route({ quiet: true }); }
function setWorkRate(v: string) { LS.set('workRate', Math.max(0, Math.round(num(v) * 100) / 100)); PAGES.clear(); route({ quiet: true }); }
function setBudgetAlert(v: string) { LS.set('budgetAlert', num(v)); PAGES.clear(); toast('Budget warnings at ' + budgetAlert() + '%'); }

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  setAutoOut: (v: string) => { LS.set('autoOut', +v); noteActive(); },
  currency,
  toggleLogos,
  toggleOneOffs,
  toggleHideClosed,
  toggleHaptics,
  toggleKeys,
  toggleWorkLens,
  setLocale,
  setLang,
  setWorkHours,
  setWorkRate,
  toggleWorkSource,
  setCycleDay,
  setBudgetAlert,
  copyText,
  copyProblems,
  selectKey,
  showKey,
  setCardAccount,
  setApplePayTag,
  removeCard,
  addCard,
  addRate,
  deleteRate,
  exportData,
  addHook,
  toggleHook,
  deleteHook,
  themeVar,
  themeRange,
  resetThemeCustom,
  setLook,
  setSidePos,
  moveNavPage,
  setTab,
  autoSet,
  drawAutoTheme,
  lookCopy,
  lookPaste,
  toggleNavPage,
  resetLook,
  resetMenu,
  themeScene,
  themePhoto,
  skyLocation,
  skySearch,
  skyPick,
  skyClear,
  skyWeather,
  drawThemeCustom,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
