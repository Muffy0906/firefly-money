/* TypeScript Playwright smoke test (next branch, stage d). Replaces dev/smoke_test.py in pieces: this covers sign-in,
   every data-on* handler, every page, every "new …" form, donut centring, and the search palette.
     npm run smoke            (with python3 dev/mock_server.py running; BASE=… to point elsewhere) */
import { chromium, type Page } from 'playwright';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// eslint-disable-next-line
declare const parseHandler: (h: string) => { fn?: string }[], App: Record<string, unknown>;
const BASE = process.env.BASE || 'http://127.0.0.1:8765/';
const PAGES = ['', 'forecast', 'transactions', 'inbox', 'review', 'places', 'accounts', 'account/1', 'account/3?range=all', 'account/102', 'loans', 'budgets', 'categories',
  'bills', 'recurring', 'piggy', 'rules', 'reports', 'reports?preset=last-3&cmp=year', 'recap', 'year', 'year?y=2025', 'scorecard', 'timeline', 'map', 'settings', 'cleanup',
  'forecast?days=365', 'ask', 'ask?q=why%20did%20I%20spend%20more%20this%20month', 'ask?q=which%20bills%20are%20due%20before%20payday', 'ask?q=biggest%20expense%20last%20month'];
const root = join(import.meta.dirname, '..', 'app');
const walk = (d: string): string[] => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : []; });
const src = readFileSync(join(root, 'index.html'), 'utf8') + walk(join(root, 'src')).map(f => readFileSync(f, 'utf8')).join('');
const HANDLERS = [...new Set([...src.matchAll(/data-on[a-z]+="(.*?)"/g)].map(m => m[1]
  .replace(/' \+ .*? \+ '/g, '1').replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, '1').replaceAll("\\'", "'")))].sort();
// the page for the current hash has painted and no animation is running
const PAINTED = `() => { const r = parseHash(); return !S.vtRun && S.pageKey && S.pageKey.startsWith(r.name + '/' + r.id + '?')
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
    try { await page.waitForSelector('#whatsNew[open]', { timeout: 5000 }); await page.click('#whatsNew .btn.primary'); await page.waitForSelector('#whatsNew:not([open])', { state: 'attached' }); }
    catch { errors.push("What's new did not open and close after an update"); }
    await goto(page, '');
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
  for (const route of ['', 'categories', 'reports']) {
    await goto(page, route); await page.waitForTimeout(1200);
    const off = await page.evaluate(`[...document.querySelectorAll('#view .donut, #view .ring')].map(d => { const m = d.querySelector('.mid'); if (!m) return 0;
      const s = d.querySelector('svg').getBoundingClientRect(), r = document.createRange(); r.selectNodeContents(m); const t = r.getBoundingClientRect();
      return Math.max(Math.abs(t.left + t.width / 2 - s.left - s.width / 2), Math.abs(t.top + t.height / 2 - s.top - s.height / 2)); }).reduce((a, b) => Math.max(a, b), 0)`) as number;
    if (off > 1) errors.push(`#${route}: the text in a donut or ring is ${off.toFixed(1)}px off its centre`);
  }
  await goto(page, '');
  if (mobile) await page.click('#searchBtn'); else await page.keyboard.press('Control+k');
  await page.waitForSelector('#palette:not([hidden])');
  await page.locator('#palQ').pressSequentially('acme'); await page.waitForSelector('#palList .pal-item .num', { timeout: 5000 });
  await page.locator('#palList .pal-item:has(.num)').first().click(); await page.waitForSelector('#drawer.open #txForm');
  await page.keyboard.press('Escape'); await page.waitForSelector('#drawer:not(.open)', { state: 'attached' });
  await br.close();
  return errors;
}

const errors = [...await check(false).then(e => e.map(x => 'desktop ' + x)), ...await check(true).then(e => e.map(x => 'phone ' + x))];
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log('smoke (ts): ok');
