/* Smoke test in a real browser: sign-in, every data-on* handler, every page, every "new …" form, donut centring, the search
   palette, Focus mode, Customize and more. It fails on any JavaScript error.
     npm run smoke            (with npm run demo running; BASE=… to point elsewhere) */
import { chromium, type Page } from 'playwright';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// eslint-disable-next-line
declare const parseHandler: (h: string) => { fn?: string }[], App: Record<string, unknown>;
const BASE = process.env.BASE || 'http://127.0.0.1:8765/';
const PAGES = ['', 'forecast', 'transactions', 'review', 'accounts', 'account/1', 'account/3?range=all', 'account/102', 'loans', 'budgets', 'categories',
  'bills', 'piggy', 'rules', 'reports', 'reports?preset=last-3&cmp=year', 'year', 'year?y=2025', 'scorecard', 'timeline', 'transactions?view=map', 'settings', 'cleanup', 'forecast?days=365'];
// Pages that became part of another one: their old address, and where it lands
const MOVED: [string, string, string][] = [['inbox', '#/review', '.todo'], ['places', '#/review', '.todo'], ['unusual', '#/review', '.todo'], ['recurring', '#/bills', '#recurring'], ['recap', '#/reports', '.report-when'], ['map', '#/transactions?view=map', '.head a[href="#/transactions"]']];
const QUESTIONS = ['why did I spend more this month', 'which bills are due before payday', 'biggest expense last month'];
const root = join(import.meta.dirname, '..', 'app');
const walk = (d: string): string[] => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(p) ? [p] : []; });
const src = readFileSync(join(root, 'index.html'), 'utf8') + walk(join(root, 'src')).map(f => readFileSync(f, 'utf8')).join('');
const HANDLERS = [...new Set([...src.matchAll(/data-on[a-z]+=(?:"(.*?)"|\{`(.*?)`\})/gs)].map(m => (m[1] ?? m[2])
  .replace(/' \+ .*? \+ '/g, '1').replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, '1').replaceAll("\\'", "'")))].sort();
// the page for the current hash has painted, the one before it is gone and no animation is running
const PAINTED = `() => { const r = parseHash(); return !S.vtRun && !document.querySelector('#view > .leaving') && S.pageKey && S.pageKey.startsWith(r.name + '/' + r.id + '?')
  && document.querySelector('#view .head .actions, #view .error, #story'); }`;
const DRAWER_READY = `() => el('drawer').classList.contains('open') && el('drawer').getAttribute('aria-label') !== 'Loading…'`;
const DRAWER_SHUT = `() => !el('drawer').classList.contains('open') && !el('app').inert`;
const fn = (s: string) => new Function('return ' + s)() as () => unknown;      // Playwright evals functions, the page's CSP refuses strings

async function goto(page: Page, route: string) {
  await page.goto(BASE + '#/' + route);
  await page.waitForFunction(fn(PAINTED), null, { timeout: 15000 });
}

async function check(mobile: boolean): Promise<string[]> {
  const errors: string[] = [];
  const br = await chromium.launch();
  const ctx = await br.newContext({ viewport: mobile ? { width: 393, height: 852 } : { width: 1280, height: 900 }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1 });
  await ctx.addInitScript('window.MONEY_CHECK_HTML = true');
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(`${page.url()}: ${e}`));
  page.on('console', m => { if (['Content Security Policy', 'Escaped HTML-looking text', 'Html joined with +'].some(k => m.text().includes(k))) errors.push(`${page.url()}: ${m.text()}`); });
  await page.goto(BASE);
  if (mobile) {
    await page.waitForSelector('#login:not([hidden]), #app:not([hidden])');
    if (await page.locator('#login:not([hidden])').count()) {
      await page.fill('#loginPw', 'nope'); await page.click('#loginForm button[type=submit]'); await page.waitForSelector('#loginErr:not([hidden])');
      await page.fill('#loginPw', 'demo'); await page.click('#loginForm button[type=submit]');
    }
  } else { await page.evaluate("localStorage.setItem('moneyKey', 'demo')"); await page.reload(); }
  await page.waitForFunction(fn(PAINTED), null, { timeout: 15000 });
  if (await page.evaluate("localStorage.getItem('moneyKey')")) errors.push('the password saved by an older version was not deleted');
  if (!mobile) {      // someone updating from an older version sees What's new once
    try { await page.waitForSelector('#whatsNew[open]', { timeout: 5000 }); await page.click('#whatsNew .wn-done'); await page.waitForSelector('#whatsNew:not([open])', { state: 'attached' }); }
    catch { errors.push("What's new did not open and close after an update"); }
    await goto(page, '');
    await page.evaluate('Promise.all([loadLazy(), loadFocus()])');      // the rarely used pages and Focus mode's add their handlers to App when they load
    for (const h of HANDLERS) {
      const bad = await page.evaluate((h: string) => {
        try { const miss = parseHandler(h).filter((x: { fn?: string }) => x.fn && typeof App[x.fn] !== 'function'); return miss.length ? 'no App.' + miss[0].fn : ''; } catch (e) { return (e as Error).message; }
      }, h);
      if (bad) errors.push(`handler ${JSON.stringify(h)}: ${bad}`);
    }
  }
  for (const p of PAGES) {
    await goto(page, p); await page.waitForTimeout(300);
    if (await page.locator('#view .error').count()) errors.push(`#${p}: page showed an error: ${await page.innerText('#view .error')}`);
    const buttons = page.locator('#view .head .actions button.btn.primary:visible');
    for (let i = 0, n = await buttons.count(); i < n; i++) {
      await buttons.nth(i).click();
      try { await page.waitForFunction(fn(DRAWER_READY), null, { timeout: 15000 }); } catch { errors.push(`#${p}: button ${i} did not open a form`); }
      await page.keyboard.press('Escape');
      try { await page.waitForFunction(fn(DRAWER_SHUT), null, { timeout: 5000 }); } catch { errors.push(`#${p}: button ${i}: the form did not close on Escape`); await page.evaluate('App.closeDrawer()'); }
    }
  }
  for (const [old, now, shows] of MOVED) {
    await goto(page, old);
    const at = await page.evaluate('location.hash');
    if (at !== now) errors.push(`#${old}: the old address went to ${at} instead of ${now}`);
    try { await page.waitForSelector('#view ' + shows, { state: 'attached', timeout: 8000 }); } catch { errors.push(`#${old}: ${now} does not show ${shows}`); }
  }
  for (const q of QUESTIONS) {      // answered in the search, also from the old address of the Ask page
    await goto(page, 'ask?q=' + encodeURIComponent(q));
    try { await page.waitForSelector('#palAnswer .ask-title', { timeout: 15000 }); } catch { errors.push(`the search did not answer "${q}"`); }
    await page.keyboard.press('Escape'); await page.waitForSelector('#palette', { state: 'hidden' });
  }
  for (const route of ['', 'categories', 'reports']) {
    await goto(page, route); await page.waitForTimeout(1200);
    const off = await page.evaluate(`[...document.querySelectorAll('#view .donut, #view .ring')].map(d => { const m = d.querySelector('.mid'); if (!m) return 0;
      const s = d.querySelector('svg').getBoundingClientRect(), r = document.createRange(); r.selectNodeContents(m); const t = r.getBoundingClientRect();
      return Math.max(Math.abs(t.left + t.width / 2 - s.left - s.width / 2), Math.abs(t.top + t.height / 2 - s.top - s.height / 2)); }).reduce((a, b) => Math.max(a, b), 0)`) as number;
    if (off > 1) errors.push(`#${route}: the text in a donut or ring is ${off.toFixed(1)}px off its centre`);
  }
  // Focus mode: one switch in Settings pares every page down to its key numbers, and brings the usual layout back as it was
  const layout = () => page.evaluate(`['dash', 'pageOpts', 'sideMini', 'navHidden', 'navOrder', 'tabs'].map(k => localStorage.getItem('money.' + k)).join('|')`), was = await layout();
  const flip = async (on: boolean) => {
    await goto(page, 'settings'); await page.waitForTimeout(600); const top = async () => (await page.locator('#view .set-focus input').boundingBox())!.y, at = await top();
    await page.locator('#view .set-focus input').click();
    try { await page.waitForFunction(fn(`() => document.documentElement.classList.contains('focus-mode') === ${on}`), null, { timeout: 15000 }); } catch { errors.push(`the switch did not turn Focus mode ${on ? 'on' : 'off'}`); }
    if (Math.abs(await top() - at) > 1) errors.push('the Focus mode switch moved away from under the finger that pressed it');
  };
  await flip(true);
  for (const p of PAGES) {
    await goto(page, p); await page.waitForTimeout(200);
    if (await page.locator('#view .error').count()) errors.push(`#${p} (Focus mode): page showed an error: ${await page.innerText('#view .error')}`);
    const off = await page.evaluate(`(() => { const all = s => [...document.querySelectorAll('#view ' + s)], out = [];
      if (all('.head h1').length !== 1) out.push(all('.head h1').length + ' titles');
      if (all('.fm-num').length > 3) out.push(all('.fm-num').length + ' numbers at the top');
      if (all('.fm-chart:not([hidden])').length > 1) out.push('more than one chart at a time');
      if (all('svg').some(s => /NaN|Infinity|undefined/.test(s.outerHTML))) out.push('a chart drawn from a broken number');
      if (document.documentElement.scrollWidth > innerWidth + 1) out.push('wider than the screen');
      return out.join(', '); })()`);
    if (off) errors.push(`#${p} (Focus mode): ${off}`);
  }
  await flip(false); await goto(page, '');
  if (!await page.locator('#dash').count() || await layout() !== was) errors.push('turning Focus mode off did not bring the usual layout back');
  await goto(page, '');
  if (mobile) await page.click('#searchBtn'); else await page.keyboard.press('Control+k');
  await page.waitForSelector('#palette:not([hidden])');
  await page.locator('#palQ').pressSequentially('acme'); await page.waitForSelector('#palList .pal-item .num', { timeout: 5000 });
  await page.locator('#palList .pal-item:has(.num)').first().click(); await page.waitForSelector('#drawer.open #txForm');
  await page.keyboard.press('Escape'); await page.waitForSelector('#drawer:not(.open)', { state: 'attached' });
  const ev = <T = unknown>(x: string) => page.evaluate(x) as Promise<T>;
  const painted = () => page.waitForFunction(fn(PAINTED), null, { timeout: 15000 });
  const confirmYes = async () => { await page.waitForSelector('#confirm[open]'); await page.locator('#confirm .btn.primary').click(); await page.waitForTimeout(400); };
  // palette: settings are found too
  await ev('App.openPalette()'); await page.locator('#palQ').pressSequentially('csv backup');
  await page.waitForSelector('#palList .pal-item.on .pal-l:text-is("Export to CSV")');
  await page.keyboard.press('Enter'); await page.waitForSelector('#view details[data-k="export"][open].pal-flash', { timeout: 8000 });
  // a few interactions
  await goto(page, 'transactions'); await page.waitForSelector('tr[data-gid]');
  await page.locator('tr[data-gid]').first().click(); await page.waitForSelector('#drawer.open #txForm');
  await page.keyboard.press('Escape'); await page.waitForTimeout(500);
  await ev('App.quickAdd()'); await page.waitForSelector('#nlq');
  await page.locator('#nlq').pressSequentially('coffee 4.50 yesterday'); await page.waitForTimeout(300);
  if (await ev('S.form.splits[0].amount') !== '4.50') errors.push('quick add did not parse the amount');
  await page.keyboard.press('Escape'); await confirmYes();
  await page.locator('tr[data-gid]').first().click(); await page.waitForFunction(fn('() => S.form && S.form.id && el("txForm")'));
  await ev('App.duplicateTx()'); await page.waitForTimeout(300);
  if (await ev("S.form.id + '|' + S.form.splits.map(s => s.jid).join('')") !== '|') errors.push('duplicate kept the original transaction ids');
  await page.keyboard.press('Escape'); await confirmYes();
  await ev("App.editTx(Object.values(S.txMeta).find(m => m.g.type === 'withdrawal').g.id)"); await page.waitForFunction(fn('() => S.form && S.form.id && el("txForm")'));
  await ev('App.refundTx()'); await page.waitForTimeout(300);
  if (await ev("S.form.type + '|' + S.form.id + '|' + S.form.splits[0].tags + '|' + !!S.form.refundOf") !== 'deposit||Refund|true') errors.push('the refund form is not an income tagged Refund and linked to the purchase');
  await ev('App.duplicateTx()'); await page.waitForTimeout(300);
  await ev('App.saveDraft()'); await goto(page, 'transactions');
  if (!await page.locator('#view .panel.drafts .row').count()) errors.push('a saved draft is not listed on Transactions');
  await ev("App.deleteDraft(JSON.parse(localStorage.getItem('money.drafts'))[0].id)"); await page.waitForTimeout(400);
  await ev("App.setCycleDay('15')"); await goto(page, 'budgets');
  if (!await page.locator('#view .month small.cycle').count()) errors.push('months starting on the 15th do not show their dates');
  await ev("App.setCycleDay('1')"); await goto(page, 'review');
  if (await page.locator('#view .xfer-pair').count() !== 1) errors.push('the transfer imported as an expense and an income is not offered as a match');
  await goto(page, 'transactions'); await page.waitForSelector('tr[data-gid]');
  if (mobile) {      // the phone's bento Overview
    await goto(page, ''); await ev('App.dashReset()'); await painted();
    await page.waitForSelector('#dash.bento [data-w="spent"]');
    const half = await ev<number>("el('dash').querySelector('[data-w=spent]').offsetWidth / el('dash').offsetWidth");
    if (!(half > .3 && half < .6)) errors.push(`the Spent tile is not half the width on a phone: ${half.toFixed(2)}`);
    await ev('App.dashEdit(true)'); await page.waitForSelector('#dash.bento.editing');
    await page.locator('#dash [data-w="spent"] [data-onclick^="App.dashSize"]').click(); await page.waitForTimeout(400);
    if (await ev("JSON.parse(localStorage.getItem('money.dash')).size.spent") !== 'm') errors.push('Full on a phone tile was not kept');
    await painted();     // entering Customize redraws the page when its data is in: a press during that redraw is lost
    await ev("el('dash').querySelector('[data-w=spent]').scrollIntoView({block: 'start'})"); await page.waitForTimeout(200);
    const a = (await page.locator('#dash [data-w="safe"] .grip').boundingBox())!, b = (await page.locator('#dash [data-w="spent"]').boundingBox())!;
    await page.mouse.move(a.x + 4, a.y + 4); await page.mouse.down();
    for (let i = 1; i <= 12; i++) { await page.mouse.move(a.x + 4 + (b.x + 30 - a.x) * i / 12, a.y + 4 + (b.y + 20 - a.y) * i / 12); await page.waitForTimeout(30); }
    await page.mouse.up(); await page.waitForTimeout(500);
    const order = await ev<string[]>("JSON.parse(localStorage.getItem('money.dash')).order");
    if (order.indexOf('safe') > order.indexOf('spent')) errors.push(`dragging a tile earlier on a phone was not kept: ${order}`);
    await ev('App.dashReset()'); await ev('App.dashEdit(false)');
  }
  if (!mobile) {
    // a background refresh must not drop a selection or stack pages
    await ev('App.selAll(false)');
    const boxes = page.locator('input[data-sel]');
    await boxes.nth(0).check(); await boxes.nth(1).check();
    await ev('refreshAll()');
    if (await ev('S.sel.size') !== 2) errors.push('a background refresh cleared the bulk-edit selection');
    await ev('App.selAll(false)');
    for (const p of ['review', 'transactions', 'review', 'transactions']) { await page.evaluate(p => { location.hash = '#/' + p; }, p); await painted(); await page.waitForTimeout(300); }
    if (await page.locator('#view .head h1').count() !== 1) errors.push('pages stacked up: ' + (await page.locator('#view .head h1').allInnerTexts()).join(', '));
    // "All time" applies to every page that has a month selector
    await goto(page, 'transactions');
    await page.locator('#view .month button', { hasText: 'All time' }).click();
    await page.waitForSelector('#view .month span:text-is("All time")', { timeout: 15000 });
    for (const p of ['transactions', '', 'budgets', 'categories', 'bills', 'account/1']) {
      await goto(page, p); await page.waitForTimeout(300);
      if (await page.locator('#view .error').count()) errors.push(`#${p} (all time): page showed an error: ${await page.innerText('#view .error')}`);
      else if (p !== 'account/1' && await page.locator('#view .month span', { hasText: 'All time' }).count() !== 1) errors.push(`#${p}: the month selector did not stay on All time`);
    }
    await painted();
    await page.locator('#view .seg').getByRole('button', { name: 'Month', exact: true }).click(); await painted();
    if (await ev('S.all')) errors.push('picking Month on an account did not leave All time');
    // Customize the Overview
    await goto(page, ''); await ev('App.dashReset()'); await painted();
    await page.waitForSelector('#dash [data-w="spending"] .part', { timeout: 15000 });
    for (const k of ['safe', 'spending', 'budgets', 'cashflow']) if (!await page.locator(`#dash [data-w="${k}"]`).count()) errors.push(`overview card '${k}' is missing`);
    if (await page.locator('#dash [data-w="payees"]').count()) errors.push('a new overview shows every card instead of the starting few');
    await ev('App.dashEdit(true)'); await page.waitForSelector('#dashCols');
    for (const name of ['Top payees', 'Income sources', 'Piggy banks', 'Recent transactions', 'Spending pace', 'Savings rate', 'Category trends', 'Money personality']) {
      await page.locator('.add-card', { hasText: name }).click(); await painted(); await page.waitForSelector('#dashCols');
    }
    for (const k of ['payees', 'income', 'goals', 'recent', 'pace', 'savings', 'trends', 'scorecard']) await page.waitForSelector(`#dash [data-w="${k}"]`, { timeout: 5000 }).catch(() => errors.push(`adding the '${k}' card from Customize did not show it`));
    await page.locator('.add-card', { hasText: 'Top payees' }).waitFor({ state: 'detached', timeout: 5000 })     // the list redraws a moment after the cards
      .catch(() => errors.push('an added card is still offered under Add cards'));
    await page.locator('#dashCols button', { hasText: '2' }).click(); await page.waitForTimeout(600);
    if (await ev("el('dash').dataset.cols + '/' + JSON.parse(localStorage.getItem('money.dash')).cols") !== '2/2') errors.push('picking 2 columns did not apply or save');
    // freeform tiles: drag, resize, never overlap
    await page.locator('#dashCols button', { hasText: '3' }).click(); await painted();
    await page.waitForSelector('#dash.grid.editing'); await page.waitForTimeout(1500);
    await ev("scrollTo(0, scrollY + el('dash').getBoundingClientRect().top - 120)");
    const a = (await page.locator('#dash [data-w="safe"] .wctl strong').boundingBox())!, dw = (await page.locator('#dash').boundingBox())!.width;
    await page.mouse.move(a.x + 5, a.y + 5); await page.mouse.down();
    for (let i = 1; i <= 15; i++) { await page.mouse.move(a.x + 5 + dw * .45 * i / 15, a.y + 5 + 60 * i / 15); await page.waitForTimeout(30); }
    await page.waitForTimeout(250); await page.mouse.up(); await page.waitForTimeout(500);
    const moved = await ev<number[] | null>("JSON.parse(localStorage.getItem('money.dash')).free.safe");
    if (!moved || moved[0] < 8) errors.push(`dragging a tile across did not move it: ${moved}`);
    const c = (await page.locator('#dash [data-w="safe"] .rsz').boundingBox())!;
    await page.mouse.move(c.x + 8, c.y + 8); await page.mouse.down();
    for (let i = 1; i <= 10; i++) { await page.mouse.move(c.x + 8 - dw * .15 * i / 10, c.y + 8); await page.waitForTimeout(30); }
    await page.waitForTimeout(250); await page.mouse.up(); await page.waitForTimeout(500);
    const sized = await ev<number[] | null>("JSON.parse(localStorage.getItem('money.dash')).free.safe");
    if (!sized || !moved || sized[2] >= moved[2]) errors.push(`dragging the corner did not make the tile narrower: ${moved} -> ${sized}`);
    const overlap = await ev<string>(`(() => { const r = [...document.querySelectorAll('#dash > .w')].map(w => [w.dataset.w, w.getBoundingClientRect()]);
      for (const [a, p] of r) for (const [b, q] of r) if (a < b && p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1) return a + '/' + b; return ''; })()`);
    if (overlap) errors.push('overview tiles overlap: ' + overlap);
    await page.locator('#dashCols button', { hasText: '2' }).click(); await painted(); await page.waitForSelector('#dashCols');
    await page.locator('#dash [data-w="networth"] .hbtn').click(); await painted(); await page.waitForSelector('#dashCols');
    if (await page.locator('#dash [data-w="networth"]').count() || await ev("el('dash').dataset.cols") !== '2') errors.push('hiding the net worth tile did not stick');
    await page.locator('.add-card[data-onclick*="networth"]').click(); await painted(); await page.waitForSelector('#dash [data-w="networth"]');
    // Payees show a total for the month
    await goto(page, 'accounts?tab=expense'); await page.waitForSelector('#view .tbl td.amt');
    if (!(await page.locator('#view .tbl tbody tr td.amt').first().innerText()).includes('$') || !await page.locator('#view .month').count()) errors.push('the Payees tab does not show a total for the month');
    // Bills calendar
    await goto(page, 'bills?view=calendar'); await page.waitForSelector('#view .bcal-grid');
    if (await page.locator('#view .bcal .bpill').count() < 3) errors.push('the bills calendar shows fewer than 3 bills');
    // To do: asks once per payee, files what is clear, takes both back, and a background refresh leaves it working
    await page.locator('.nav a[href="#/review"]').click(); await painted();
    if (!await page.locator('.nav a.on[href="#/review"]').count()) errors.push('To do is not highlighted in the sidebar');
    await ev(`(async () => { for (const [payee, amount] of [['Green Grocer', '20.00'], ['Smoke Books', '12.00'], ['Smoke Books', '8.00']]) await fetch('/api/v1/transactions', { method: 'POST', headers: { 'X-Money': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ transactions: [{ type: 'withdrawal', date: new Date().toLocaleDateString('sv'), amount, description: payee, source_id: '3', destination_name: payee }] }) }); })()`);
    await ev('refreshAll()');
    const ask = page.locator('#tdAsks .td-row', { hasText: 'Smoke Books' });
    const sees = async (what: string, ok: () => Promise<boolean>) => { for (let i = 0; i < 50; i++) { if (await ok()) return; await page.waitForTimeout(200); } errors.push('To do: ' + what); };
    await sees('two purchases from one payee are not one question', async () => await ask.count() === 1 && (await ask.innerText()).includes('2 purchases'));
    await page.locator('#tdReady .btn.primary').click();
    await sees('filing did not list what it filed', async () => (await page.locator('#tdFiled .name').allTextContents()).join().includes('Green Grocer'));
    await ask.scrollIntoViewIfNeeded(); await page.waitForTimeout(400);      // the picker closes when the page scrolls
    await ask.getByRole('button', { name: 'Other…' }).click(); await page.fill('#pkq', 'Books'); await page.keyboard.press('Enter');
    await sees('an answered question stayed', async () => await ask.count() === 0);
    await page.locator('#undo button', { hasText: 'Undo' }).click();
    await sees('Undo did not bring the question back', async () => await ask.count() === 1);
    await page.locator('#tdNew > summary').click(); await page.locator('#tdNew .btn', { hasText: 'Looks right' }).click();
    await sees('the new ones stayed after Looks right', async () => await page.locator('#tdNew').count() === 0);
    // Clean up
    await goto(page, 'cleanup'); await page.waitForSelector('#view .cleanup');
    const names = await page.locator('#view .cleanup .name').allInnerTexts();
    for (const n of ['Old Gym Membership', 'Garage sale', 'Hobbies', 'Fun']) if (!names.includes(n)) errors.push(`Clean up did not find the unused '${n}'`);
    if (names.includes('Green Grocer')) errors.push('Clean up offered a payee that has transactions');
    await page.locator('#view .cleanup label', { hasText: 'Old Gym Membership' }).click();
    await page.locator('#view .cleanup form[data-kind="payees"] > .btn').click(); await page.locator('#confirm .btn.primary').click();
    await painted(); await page.waitForTimeout(600);
    if (await page.locator('#view .cleanup .name', { hasText: 'Old Gym Membership' }).count()) errors.push('a payee deleted in Clean up is still listed');
    // Forecast what-if
    await goto(page, 'forecast');
    const stored = fn(`() => (JSON.parse(localStorage.getItem('money.fcWhatIf') || '[]')).some(w => w.label === 'Smoke test laptop')`);
    for (let i = 0; i < 4; i++) {
      await page.waitForSelector('form.whatif'); await painted();
      await page.fill('form.whatif input[name=label]', 'Smoke test laptop'); await page.fill('form.whatif input[name=amount]', '900');
      await page.locator('form.whatif button').click();
      try { await page.waitForFunction(stored, null, { timeout: 3000 }); break; } catch { /* the page redrew under the form: retry */ }
    }
    try { await page.locator('#view .tbl .desc', { hasText: 'Smoke test laptop' }).first().waitFor({ timeout: 10000 }); }
    catch { errors.push('a forecast what-if did not show up'); }
    // A tile's own settings
    await goto(page, ''); await page.waitForSelector('#dash [data-w="payees"] .part', { timeout: 15000 });
    await ev('App.dashEdit(true)'); await page.waitForSelector('#dashCols');
    await page.locator('#dash [data-w="recent"] .obtn').click(); await page.waitForSelector('#dash [data-w="recent"] .wopts:not([hidden]) select');
    await page.locator('#dash [data-w="recent"] .wopts select').selectOption('5'); await painted();
    await page.waitForFunction(fn(`() => document.querySelectorAll('#dash [data-w="recent"] tr.click').length === 5`), null, { timeout: 10000 }).catch(() => {});
    const rows = await page.locator('#dash [data-w="recent"] tr.click').count();
    if (rows !== 5) errors.push(`the recent transactions setting showed ${rows} rows instead of 5`);
    await ev('App.dashReset()'); await painted();
    if (!await page.locator('#dash [data-w="networth"]').count()) errors.push('Reset did not bring the net worth tile back');
    await ev('App.dashEdit(false)');
    // Signing out ends the session
    if (!BASE.includes('/demo/')) {
      await ev('App.signOut()'); await page.waitForSelector('#login:not([hidden])');
      const st = await ev(`(async () => { for (let i = 0; i < 20; i++) { const s = (await fetch('/api/v1/about', { headers: { 'X-Money': '1' } })).status;
        if (s !== 502 && s !== 200) return s; await new Promise(r => setTimeout(r, 200)); } return 'still signed in'; })()`);
      if (st !== 401) errors.push(`the session still worked after signing out: ${st}`);
    }
  }
  await br.close();
  return errors;
}

const errors = [...await check(false).then(e => e.map(x => 'desktop ' + x)), ...await check(true).then(e => e.map(x => 'phone ' + x))];
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log('smoke (ts): ok');
