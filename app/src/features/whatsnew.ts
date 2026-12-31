import { type Html, html, htmlList } from '../core/html';
import { App, S, el } from '../core/base';
import { LS, cmpVer } from '../core/helpers';
import { buzz } from '../core/haptics';
import { closeDialog } from '../core/motion';
import { focusOn } from '../core/router';
import { currentTheme } from '../core/themevars';
import { type Show, hero, play, tiles } from './showcase';

/* ================= What's new: shown once after each update to a new version ================= */
// The version comes from the build stamp (meta money-version), e.g. "v2.1.0 (c78fd51 · 2026-11-02)" for a release image.
// Images built from main between releases, and local builds, have no version in the stamp: they count as the newest
// release in NOTES. Someone who used an older version sees the popup once, on the first open after each update.
// A brand-new install skips it (they have the whole app to discover) and just remembers the version.
// With each release, add its highlights to NOTES (keep them in step with the release notes). A version without
// highlights here still gets the popup, with a short note and a link to its release notes. A big release can have a `show`
// in place of the list: a hero and a drawn tile per change (features/showcase.ts).
// The popup lists every release since the one updated from. A `quiet` release doesn't open it by itself: its highlights
// wait for the next popup, or Settings → About.
const ICONS: Record<string, Html> = {
  glass: html`<path d="M12 3.5c3 3.4 5.5 6.6 5.5 9.8a5.5 5.5 0 0 1-11 0c0-3.2 2.5-6.4 5.5-9.8z"/><path d="M9.4 14.2a2.7 2.7 0 0 0 2.4 2.4"/>`,
  bento: html`<rect x="3.5" y="3.5" width="7.5" height="9" rx="2"/><rect x="13" y="3.5" width="7.5" height="5" rx="2"/><rect x="13" y="10.5" width="7.5" height="10" rx="2"/><rect x="3.5" y="14.5" width="7.5" height="6" rx="2"/>`,
  lens: html`<path d="M3 17l5-5 4 3 7-8"/><circle cx="12" cy="15" r="1.6"/><path d="M12 3.5v2M12 18.5V21"/>`,
  list: html`<rect x="3.5" y="4" width="17" height="7" rx="2"/><rect x="3.5" y="13" width="17" height="7" rx="2"/><path d="M7 7.5h6M7 16.5h4"/>`,
  phone: html`<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M10.5 18.5h3"/>`,
  split: html`<path d="M4 12h6l4-6h6M14 18h6M10 12l4 6"/><path d="M17.5 3.5L20 6l-2.5 2.5M17.5 15.5L20 18l-2.5 2.5"/>`,
  hover: html`<path d="M6 4l11 6.5-4.8 1.2-2 4.6z"/><path d="M15 15l3.5 3.5"/>`,
  sliders: html`<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>`,
  print: html`<path d="M7 9V3.5h10V9"/><rect x="3.5" y="9" width="17" height="8" rx="2"/><path d="M7 14.5h10v6H7z"/>`,
  pulse: html`<path d="M3 12h4l2.5-6 5 12 2.5-6h4"/>`,
  calendar: html`<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M10 15h4M12.5 13.2L14.3 15l-1.8 1.8"/>`,
  globe: html`<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.4 3.6 5.2 3.6 8.5s-1.2 6.1-3.6 8.5c-2.4-2.4-3.6-5.2-3.6-8.5s1.2-6.1 3.6-8.5z"/>`,
};
type Notes = { quiet?: boolean } & ({ lead: string, items: [string, string, string][] } | { show: Show });
const NOTES: Record<string, Notes> = {
  '3.0.2': { quiet: true, lead: 'Fingerprint or face sign-in, a new way to try themes, your choice of what syncs, and Money in French.', items: [
    ['phone', 'Sign in with your fingerprint or face', 'Set it up on each device in Settings → Privacy & devices. It needs HTTPS. Money can also sign you out by itself after a while.'],
    ['glass', 'Try themes on the whole app', 'The app shrinks into a frame while you pick a theme or your own colors. In most browsers, drop down lists follow the theme too.'],
    ['sliders', 'Choose what syncs', 'Tick what your devices share, up to every setting and the background photo. Changes show on your other open devices at once.'],
    ['globe', 'French translation', 'Pick Français in Settings → General → Language. Thanks to NagaDorset for the translation.'],
    ['list', 'Quicker to describe', 'Describe it reads times and completes names, and you can tap a part to change it. New transactions suggest your earlier descriptions.'],
    ['lens', 'One account in Reports', 'Filter Reports to show a single account.'],
    ['split', 'More from recurring', 'Split a recurring transaction into parts, repeat on the nth weekday of the month, or create the next one now.'],
    ['pulse', 'Totals that add up', 'Every total and chart is summed from your transactions, the same on every page.'],
    ['sliders', 'More Firefly fields', 'Set IBAN and other account details and budget order, and manage bill groups and link types in Settings.'],
    ['bento', 'Settings and fixes', 'Settings is sorted into nine menus. Net worth shows All time again, and scrolling a list on a phone no longer refreshes the page.'],
  ] },
  '3.0.1': { lead: 'Soft gets a dark version, reports can follow a category over time, and a round of fixes.', items: [
    ['glass', 'Soft, now in dark', 'Choose Auto, Light or Dark for the Soft theme. Auto follows your device.'],
    ['lens', 'Reports over time', 'See a category or tag month by month, as bars or a line, compare up to five, and pick This quarter or Last quarter.'],
    ['list', 'Faster entry', 'Set a piggy bank on a transfer, use Make this repeat, edit tags, and tap a quick add chip to correct it.'],
    ['bento', 'Tidier pages', 'Alerts sit in one row with Needs attention, Bills is denser on phones, and Timeline runs sideways on wide screens.'],
    ['pulse', 'Clearer chart colors', 'Charts that compare things use colors that are easy to tell apart, and each category keeps its color everywhere.'],
    ['phone', 'On your phone', 'Haptics work on iPhone, and Settings shows when and where your settings last synced.'],
    ['sliders', 'Fixes', 'Describe it and filing by habit are steadier, search in Transactions keeps its width, and report cards line up.'],
  ] },
  '3.0.0': { show: {
    title: 'Meet the Soft theme', text: 'A calm, light look where everything is round: cards rise off the page, fields press into it.',
    tiles: [
      { pic: 'focus', wide: true, title: 'Focus mode', text: 'One switch pares every page down to its key numbers and trends. Switch it off in Settings and your own layout is back.', act: ['focus', 'Turn on Focus mode'] },
      { pic: 'phone', wide: true, title: 'Made for your thumb', text: 'On phones, a new bar sits around the + button, folds away as you scroll and comes back when you need it.' },
      { pic: 'filing', title: 'It learns your habits', text: 'After three from the same payee, the next one is ready to file. Or let your server file it as it arrives.', act: ['filing', 'Open To do'] },
      { pic: 'menu', title: 'Right-click anything', text: 'Or touch and hold. Transactions, accounts, budgets and cards show what you can do with them.' },
      { pic: 'short', title: 'Less scrolling', text: 'Reports and Budgets are about half as long, with one card where there were four.' },
      { pic: 'trust', title: 'Honest numbers', text: 'Many fixes to totals, bills, loans and refunds. A figure that can’t be read says so instead of showing zero.' },
      { pic: 'words', title: 'Now in Italian', text: 'Six languages to choose from. Thanks to Timmy93 for the translation.', act: ['language', 'Choose a language'] },
      { pic: 'server', title: 'A new server inside', text: 'Same settings, one small container. Logos, maps, weather and exchange rates now need you to be signed in.' },
    ],
    also: ['Saved searches', 'Search by amount', 'Files on transactions', 'Undo after adding', 'Smoother moves between pages', 'Richer colours on wide-colour screens'],
  } },
  '2.9.0': { lead: 'Make the app look your way, forecasts from your daily spending, and faster everyday entry.', items: [
    ['glass', 'Your look', 'Text size, corner roundness, accent swatches, theme by time of day and a new Neumorphic coral theme. Try a theme across pages, then save or cancel.'],
    ['sliders', 'Your menu', 'Put the menu left, right, top or bottom, reorder or hide pages, and choose the phone tab bar.'],
    ['globe', 'Chinese translations', 'Simplified and Traditional Chinese join the interface languages.'],
    ['pulse', 'Better forecasts', 'Budgets and Forecast predict the month from daily spending, set one-offs apart and detect income by its usual amount.'],
    ['list', 'Faster to add', 'One-tap recent expenses, the usual amount for a payee, SMS paste, undo, and totals for filtered transactions.'],
    ['phone', 'Lighter and smoother', 'The Overview makes far fewer requests, long lists load in pages, and the page title shrinks as you scroll on a phone.'],
    ['lens', 'Fixes', 'New transactions get the current time, budget cards match in height and shared copies stay current.'],
  ] },
  '2.8.1': { lead: 'Cleaner money amounts, a smarter spending map, and layout fixes on phones.', items: [
    ['globe', 'Spending map', 'Pins group by place with real counts and cluster when zoomed out. The card stack has more breathing room.'],
    ['sliders', 'Money formatting', 'Amounts use each currency\'s own decimals, so yen and other zero-decimal currencies no longer show .00.'],
    ['glass', 'Phone polish', 'The What\'s new sheet, More search field, exchange rates footer and tab pills now sit correctly inside the phone frame.'],
  ] },
  '2.8.0': { lead: 'A simpler sidebar, a smoother Bills page, more flexible loans and piggy banks, and calmer motion.', items: [
    ['list', 'Simpler sidebar', '21 items folded into 10 plus Settings, with related pages as tabs. Every icon has its own hover motion.'],
    ['bento', 'One page head', 'The same title, subtitle and tab strip on every page, kept in place while pages load. On phones the title slims down as you scroll.'],
    ['calendar', 'Bills by month', 'Bills lists what is due in the selected month, with Show all bills and Not due this month. Split payments link into one row, and bills can use their own currency.'],
    ['split', 'Loans and piggy banks', 'A chosen loan strategy sends every freed payment to one loan. Piggy banks can span several accounts with an amount each.'],
    ['pulse', 'Budget rings', 'Rings show the real percent past 100 with a second lap for the overshoot.'],
    ['glass', 'Readable custom backgrounds', 'Text, cards and accents follow your background so every theme stays readable.'],
    ['sliders', 'Calmer and faster', 'Folding the sidebar no longer redraws the Overview, the page resizes with the rail, and the Budgets icon hover is smooth.'],
  ] },
  '2.7.0': { lead: 'German, a Money scorecard and Habits, Activity in 3D, and a lot of polish.', items: [
    ['globe', 'German translation', 'Pick Deutsch in Settings → General → Language. English stays the default. Thanks to Psykosoldier for the translation.'],
    ['pulse', 'Money scorecard and Habits', 'A personality card and six rating cards for how you handle money, plus Habits. Add them from Customize.'],
    ['calendar', 'Activity in 3D', 'Tap the activity grid to open it in 3D in a slide-in drawer.'],
    ['phone', 'Apple Pay logging', 'Better quick-add parsing and tags, and tag drill-down on category charts.'],
    ['sliders', 'Even spacing', 'Every padding, margin and gap sits on one 4px scale, with fixes to the collapsed sidebar and Forecast spacing.'],
    ['bento', 'Faster to load', 'Language catalogs load only when picked, and cards keep their height while charts draw.'],
    ['split', 'Cross-currency transfers', 'The foreign currency picker now includes your main currency and defaults to the destination account’s currency. Thanks to a1803244gav-blip for the fix.'],
  ] },
  '2.6.0': { lead: 'Spanish, any Net worth range, a cleaner look, and easier navigation and forms.', items: [
    ['globe', 'Spanish translation', 'Pick Spanish in Settings → General → Language. English stays the default. Thanks to GinesRico for the original translation.'],
    ['sliders', 'Modes and accents', 'Themes are now a mode (Auto, Light, Dark or a glass look) plus an accent. The pastel and bold themes became accents under Light and Dark, and your saved theme carries over.'],
    ['lens', 'Any Net worth range', 'Type any number of years, or choose All time, from the options menu on the Net worth card.'],
    ['sliders', 'A cleaner interface', 'Sentence-case labels, even spacing, lighter text weights, and no emoji or looping pulse.'],
    ['bento', 'Map re-analyze', 'Re-analyze all is always available on the Map, with a range box for how far back to look.'],
    ['phone', 'Easier on a phone', 'More lights up on the tab bar, Home is now Overview, and the add form asks for the amount first, with less-used fields under More details.'],
    ['list', 'Safer edits', 'Closing a form with changes asks before discarding, and bulk changes over 25 rows ask you to confirm.'],
    ['hover', 'Accessibility', 'Skip link, keyboard-reachable rows and pills, larger touch targets, move buttons on dashboard tiles, and a Pause button on Year in Money that respects reduced motion.'],
  ] },
  '2.5.0': { lead: 'Prices in any currency add up, your own weekly hours, and a round of fixes from a full audit.', items: [
    ['globe', 'Every currency adds up', 'Amounts in other currencies are converted into your main currency in every total, with the original shown beside them. Accounts can have their own currency.'],
    ['pulse', 'Your hours, your income', 'Set any weekly hours from 1 to 168, and pick which income counts toward your hourly take-home.'],
    ['lens', 'Audit fixes', 'Forecast no longer adds a paycheck for 1st-and-15th pay, Net worth ranges cover the full period, Hide amounts leaks are closed, and a double tap no longer saves a transaction twice.'],
    ['phone', 'Safer forms and offline', 'Escape on an edited form asks before discarding, and Money no longer shows stale data when Firefly is down.'],
  ] },
  '2.4.0': { lead: 'Pay cards in a tap, leave out closed accounts, and more accurate bills and audit fixes.', items: [
    ['list', 'Pay now on cards', 'Credit card balances get a Pay now button that opens a prefilled transfer into the card, like bills.'],
    ['sliders', 'Leave out closed accounts', 'A new setting leaves closed accounts’ transactions out of lists and totals. Thanks to Amatsugu for the request.'],
    ['calendar', 'Bills that add up', 'Bills paid early no longer show as overdue or get deducted from Safe to spend again. Thanks to rdjong80 for the report.'],
    ['glass', 'Matte and Polar glass, calmer motion', 'Two new glass themes, and sheets, dialogs and the tab bar no longer overshoot or spring.'],
    ['lens', 'Audit fixes', 'Forecast, custom month start, foreign currency symbols, duplicate recurring items, 320px tables and security hardening. The activity grid hint now says brighter days cost more, thanks to rdjong80.'],
  ] },
  '2.3.0': { lead: 'Smarter insights, new themes, a Places tab, and more privacy and speed when you add transactions.', items: [
    ['pulse', 'Look ahead', 'A 30-day cash flow calendar, a subscription audit, unusual charges, budget history and pace, and a Money health card.'],
    ['glass', 'Seven new themes', 'Six pastel themes and Spatial glass, a dark visionOS-style theme. All 18 themes now pass a text contrast check.'],
    ['bento', 'Places tab', 'Match payees to real stores, see pin suggestions on the Map, and pin several stores at once.'],
    ['list', 'Faster to add', 'Add transaction starts from your last account and category, and warns before saving a duplicate. Swipe a To do card right to accept its suggestion.'],
    ['lens', 'Private in the app switcher', 'Optionally blur amounts when you leave the app, so the iPhone app switcher shows no numbers.'],
    ['phone', 'Smoother everywhere', 'Smoother month changes, a steadier page title and Overview scrolling, and a Reports activity grid.'],
  ] },
  '2.2.1': { lead: 'A polish release: easier taps, readable hints, and cards that fill properly.', items: [
    ['phone', 'Easier to tap', 'Buttons and controls now have full-size tap areas, with clearer hint text and no tiny print.'],
    ['bento', 'Cards that fill', 'Top payees, Income sources, Savings goals and Safe to spend now fill and centre in their cards.'],
    ['lens', 'Steadier behind the scenes', 'More reliable automated checks, plus a tooling update.'],
  ] },
  '2.2.0': { lead: 'Months change in place, every page gets its own Customize options, and Money tells you plainly when Firefly is down.', items: [
    ['pulse', 'Know when Firefly is down', 'A status pill shows whether Firefly is reachable. When Firefly or Money is down, Money says so instead of showing old numbers.'],
    ['calendar', 'Months change in place', 'Cards keep their place and height, numbers roll and charts glide to the new month, with no flash of the old one.'],
    ['sliders', 'Customize every page', 'Reports, Budgets, Categories, Transactions and more have their own Customize sheet with extra charts to pick from.'],
    ['globe', 'Your number and date format', 'Pick how amounts and dates are written in Settings → General, or let your browser decide.'],
    ['print', 'Print in your theme', 'Print and Save as PDF keep your theme’s colours and background.'],
    ['lens', 'More trustworthy numbers', 'A full audit fixed Forecast, Bills, Loans, Budgets and Recap totals, and tightened layouts down to small phones.'],
  ] },
  '2.1.0': { lead: 'Split transactions stay whole, the desktop comes alive under your mouse, and Settings is easier to find your way around.', items: [
    ['split', 'Split transactions stay whole', 'Categorizing, reconciling or bulk editing one part of a split no longer deletes the other parts. Thanks to GeorgeBark for the report.'],
    ['hover', 'Hover that feels alive', 'Sidebar icons swell like the Dock, buttons and cards lean toward your mouse, and text stays sharp while they move.'],
    ['sliders', 'Settings, one topic at a time', 'Pick a category from the list, and search takes you straight to the right one.'],
    ['print', 'Better printing', 'Print or Save as PDF keeps chart colours and leaves out the tab bar and buttons.'],
  ] },
  '2.0.0': { lead: 'A new look, a bento Overview you build yourself, and animations that stay smooth on a phone.', items: [
    ['glass', 'Frosted glass', 'A new theme with real backgrounds, or a photo of your own, and pill shapes in every theme.'],
    ['bento', 'A bento Overview', 'Tiles in even rows, new Net worth, Spent and Earned tiles, and Add cards with a preview of each. Drag them where you like.'],
    ['lens', 'New ways to see your money', 'Scrub back through Net worth, see spending as hours of work, and play your Year in Money.'],
    ['list', 'A nicer Transactions page', 'The month at a glance, a card for each day, and swipe left to categorize or delete.'],
    ['phone', 'Smoother on iPhone', 'No more stutter, and the tab bar and title tuck away while you scroll.'],
  ] },
};
// The version this build is: from the stamp when it has one, otherwise the newest release with notes
export function appVersion(stamp: string) {
  const m = /^v?(\d+\.\d+\.\d+)\b/.exec(stamp.trim());
  return m ? m[1] : Object.keys(NOTES).sort(cmpVer).pop()!;
}
const stamp = () => { const m = document.querySelector<HTMLMetaElement>('meta[name="money-version"]'); return m ? m.content : ''; };
const svg = (k: string) => html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k]}</svg>`;

// Whether this device used Money before this page load: boot.ts looks at localStorage before anything writes to it
function returning() { return !!window.MONEY_RETURNING || !!S.bootStale; }
// Never back to an older one: another device may be ahead, and what was seen there counts here (sync.ts)
const sawVersion = (ver: string) => { const seen: string = LS.get('seenVersion', ''); if (!seen || !(cmpVer(seen, ver) > 0)) LS.set('seenVersion', ver); };
// Called once the app is on screen (showApp). Settings → About opens it again with force.
function whatsNew(force?: boolean) {
  const ver = appVersion(stamp()), seen: string = LS.get('seenVersion', '');
  if (!force) {
    if (seen && cmpVer(seen, ver) >= 0) return;
    if (window.MONEY_NO_WHATSNEW) return;
    if (window.MONEY_DEMO || !returning()) { sawVersion(ver); return; }
    LS.set('newsFrom', seen);
  }
  // Every release with notes after `since`, newest first. With nothing to go by, only the last one that would pop up.
  const known = Object.keys(NOTES).filter(v => cmpVer(v, ver) <= 0).sort(cmpVer).reverse();
  const from: string = force ? LS.get('newsFrom', '') : seen;
  const since = from && cmpVer(from, ver) < 0 ? from : '';
  const list = since ? known.filter(v => cmpVer(v, since) > 0)
    : force ? known.slice(0, 1) : known.slice(0, known.findIndex(v => !NOTES[v].quiet) + 1);
  if (!force && NOTES[ver] && list.every(v => NOTES[v].quiet)) { sawVersion(ver); return; }
  // Let the page draw first, and don't cover a form or a confirm box that's already open
  setTimeout(() => {
    const d = el<HTMLDialogElement>('whatsNew');
    if (!d || d.open) return;
    const now: string = LS.get('seenVersion', ''); if (!force && now && cmpVer(now, ver) >= 0) return;      // seen on another device, which this one just heard
    if (!force && (el('drawer').classList.contains('open') || el<HTMLDialogElement>('confirm').open || document.hidden)) return;
    const all = list.map(v => [v, NOTES[v]] as const), big = all.find(([, n]) => 'show' in n)?.[1];
    const show = big && 'show' in big ? big.show : null, name = html`What’s new in Money ${ver}`, many = all.length > 1;
    const items = (of: [string, string, string][]) => htmlList(of.map(([ic, t, s]) => html`<li><span class="wn-ic">${svg(ic)}</span><div><strong>${t}</strong><span>${s}</span></div></li>`));
    // Each release under its own version number, when there's more than one
    const rows = htmlList(all.map(([v, n]) => 'items' in n ? html`${many ? html`<li class="wn-ver">Money ${v}</li>` : ''}${items(n.items)}` : ''));
    const only = all[0]?.[1];
    const close = html`<button type="button" class="round wn-x${show ? ' wn-soft' : ''}" aria-label="Close" data-onclick="App.whatsNewClose()"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg></button>`;
    const body = show ? html`<div class="wn-scroll">${hero(show, name, close, currentTheme().startsWith('soft'))}${tiles({ ...show, tiles: show.tiles.map(t => t.pic === 'focus' && focusOn() ? { ...t, act: undefined } : t) })}${many ? html`<ul class="wn-list">${rows}</ul>` : ''}</div>`
      : html`<header><div><div class="eyebrow">What’s new</div><h3 id="wnTitle">Money ${ver}</h3></div>${close}</header>
<p class="wn-lead">${many ? html`Everything new since Money ${since}.` : only && 'lead' in only ? only.lead : 'This update brings fixes and smaller improvements. The release notes have the details.'}</p>
${only ? html`<ul class="wn-list">${rows}</ul>` : ''}`;
    d.classList.toggle('wn-show', !!show);
    d.innerHTML = String(html`${body}
<div class="btns"><a class="btn" href="https://github.com/Muffy0906/firefly-money/releases${many ? '' : `/tag/v${ver}`}" target="_blank" rel="noopener">All the changes</a><button type="button" class="btn${show ? '' : ' primary'} wn-done" data-onclick="App.whatsNewClose()">Got it</button></div>`);
    d.setAttribute('aria-labelledby', 'wnTitle');
    d.onclose = () => sawVersion(ver);
    d.oncancel = e => { e.preventDefault(); whatsNewClose(); };
    d.onclick = e => { if (e.target === d) whatsNewClose(); };   // a tap on the backdrop
    d.showModal();
    d.querySelector<HTMLElement>('.wn-done')!.focus({ preventScroll: true });
    if (show) play(d);
  }, force ? 0 : 900);
}
function whatsNewClose() { buzz(); closeDialog(el<HTMLDialogElement>('whatsNew')); }
// A picture's own button: closes this and does what it shows. The theme opens as a preview, to save or cancel (core/login.ts)
function whatsNewGo(what: string) {
  whatsNewClose();
  if (what === 'soft') App.tryTheme('soft');
  else if (what === 'focus') void App.focusMode(true);
  else location.hash = what === 'filing' ? '#/review' : '#/settings?s=look';
}

const methods = { whatsNew, whatsNewClose, whatsNewGo };
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
