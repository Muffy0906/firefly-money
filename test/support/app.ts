// The app on the demo's made-up data, for tests that press its buttons: the real page, the real handlers, and a list of
// every change sent to Firefly. `on` answers a path differently (an error, or something the demo doesn't have).
import { readFileSync } from 'node:fs';
import { vi } from 'vitest';
import { App, S } from '../../app/src/core/base';
import { CACHE, DATA, PAGES } from '../../app/src/core/api';
import { route } from '../../app/src/core/router';
import { createMockApi } from '../../app/src/demo/mockapi';

export type Sent = { method: string, path: string, q: Record<string, string>, body: any };
type Answer = (x: Sent) => unknown;
export const NOW = new Date(2026, 9, 20, 12);
export const sent: Sent[] = [];
let handle: ReturnType<typeof createMockApi>, special: [string | RegExp, Answer][] = [];
export const on = (path: string | RegExp, answer: Answer) => { special.unshift([path, answer]); };
export const fail = (status: number, message = 'Refused') => new Response(JSON.stringify({ message }), { status, headers: { 'Content-Type': 'application/json' } });
// Changes only: what was read isn't interesting. Settings sync by themselves a moment after they change (features/sync.ts)
// and the server counts visits, so neither is listed unless its path is asked for.
const SELF = (p: string) => p === '/preferences/money_settings' || p.startsWith('/api/');
export const writes = (path?: string) => sent.filter(x => x.method !== 'GET' && x.method !== 'HEAD' && (path ? x.path === path : !SELF(x.path) && x.body?.name !== 'money_settings'));
export const $ = <T extends HTMLElement = HTMLInputElement>(id: string) => document.getElementById(id) as T;
export const text = (n: Element | null) => (n?.textContent || '').replace(/\s+/g, ' ').trim();
export const view = () => $('view'), drawer = () => $('drawer'), toastText = () => text($('toast'));
export const until = (ok: () => unknown, what = '') => vi.waitFor(() => { if (!ok()) throw new Error('not yet: ' + what + ' ' + location.hash + ' | ' + toastText() + ' | ' + text(drawer()).slice(0, 300)); }, { timeout: 20000, interval: 10 });
export const fill = (values: Record<string, string | boolean>) => Object.entries(values).forEach(([id, v]) => { const f = $(id); if (!f) throw new Error('no field ' + id); if (typeof v === 'boolean') f.checked = v; else f.value = v; });
export const LSget = (k: string) => JSON.parse(localStorage.getItem('money.' + k) || 'null');

export async function startApp() {
  Element.prototype.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {}; window.scrollTo = () => {};
  Element.prototype.animate = (() => ({ finished: Promise.resolve(), cancel() {}, finish() {}, addEventListener() {} })) as never;
  HTMLCanvasElement.prototype.getContext = (() => ({ font: '', measureText: (s: string) => ({ width: s.length * 7 }) })) as never;
  HTMLDialogElement.prototype.showModal = function () { this.open = true; }; HTMLDialogElement.prototype.close = function () { this.open = false; };
  delete (window as { ontouchstart?: unknown }).ontouchstart;      // a computer, not a phone
  document.body.innerHTML = readFileSync('app/index.html', 'utf8').replace(/^[\s\S]*<body[^>]*>/, '');
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  document.body.querySelectorAll('script').forEach(s => s.remove());
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }));
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const u = new URL(String(input), 'http://x'), at = u.pathname.indexOf('/api/v1/'), path = at < 0 ? u.pathname : u.pathname.slice(at + 7);
    const x: Sent = { method: (init.method || 'GET').toUpperCase(), path, q: Object.fromEntries(u.searchParams), body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body || {} };
    sent.push(x);
    const own = special.find(([p]) => typeof p === 'string' ? p === x.method + ' ' + path : p.test(x.method + ' ' + path));
    try {
      const out = own ? await own[1](x) : path.startsWith('/api/fx/') ? { base: 'USD', rates: { INR: 95.24, EUR: .92 } } : at < 0 ? fail(404) : handle(path, x.q, x.method, x.body);
      return out instanceof Response ? out : out === null ? new Response(null, { status: 204 }) : new Response(JSON.stringify(out), { status: 200, headers: { 'Content-Type': 'application/json' } });
    } catch { return fail(404, 'Not found'); }
  });
  await import('../../app/src/core/login');
  for (const f of ['palette', 'txform', 'focus', 'polish', 'attachments', 'recurring', 'contextmenu', 'phone', 'prefs', 'sync', 'pageopts', 'fxnote', 'started',
      'whatsnew', 'keyboard', 'datepicker', 'gestures', 'ffstatus', 'dashboard', 'networth', 'bulk', 'mostused', 'shell', 'insights', 'a11y'])
    await FEATURES['../../app/src/features/' + f + (f === 'recurring' ? '.tsx' : '.ts')]();
  for (const load of Object.values(import.meta.glob('../../app/src/pages/*.{ts,tsx}'))) await load();
}
const FEATURES = import.meta.glob('../../app/src/features/*.{ts,tsx}');
export function freshApp() {
  vi.setSystemTime(NOW); localStorage.clear(); handle = createMockApi(NOW); special = []; sent.length = 0;
  DATA.rev++; CACHE.clear(); PAGES.clear();
  Object.assign(S, { warmed: true, pageKey: '', pageLive: false, painted: false, listsAt: 0, lists: null, all: false, y: 2026, m: 9, form: null, dashEdit: false, signedIn: true });
  document.documentElement.removeAttribute('data-theme'); $('app').hidden = false; $('login').hidden = true; App.closeDrawer(); view().innerHTML = ''; $('toast').textContent = '';
}
export async function stopApp() { await new Promise(r => setTimeout(r, 300)); vi.useRealTimers(); vi.unstubAllGlobals(); document.documentElement.className = ''; }
// Opens a page and waits until every card has its data
export async function open(hash: string) {
  history.replaceState(null, '', '#/' + hash); S.pageKey = '';
  await route(); await until(() => view().querySelector('.head h1') && !view().querySelector('.sk'), 'page');
}
// Answers the "are you sure?" box
export async function confirm(yes = true) {
  const d = $<HTMLDialogElement>('confirm'); await until(() => d.open, 'confirm');
  const said = text(d); d.querySelector<HTMLButtonElement>('button[value=' + (yes ? 'yes' : 'no') + ']')!.click(); return said;
}
// What the browser does with a click, a change or a key
export const press = (key: string, target: EventTarget = document.body, more: KeyboardEventInit = {}) => target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }));
