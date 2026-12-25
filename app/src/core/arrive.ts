/* A page that draws at once and fills in as its data arrives, instead of waiting for the slowest answer.
   A view asks for everything it needs up front and gives the requests here by name. It is drawn with whatever is in by
   then (a name not in yet is undefined: the view puts a placeholder there), and again as the rest lands. */
import { S } from './base';
import { type ApiError, AuthError, sleep } from './api';
import { type Lists, lists } from './lists';
import { type Html, html } from './html';
import type { Paint, RouteInfo } from './router';

// Answers landing this close together are drawn in one go
const TOGETHER = 120;
export type Got<T, K extends keyof T = never> = Partial<T> & Pick<T, K>;
/* must: the ones the page can't be drawn without. draw(got, done, first): done once everything is in.
   wait: how long to hold the first drawing for the rest, so quick answers are drawn once, whole, with no placeholders. */
export async function arrive<T extends object, K extends keyof T = never>(r: RouteInfo, paint: Paint, parts: { [P in keyof T]: T[P] | Promise<T[P]> }, must: K[],
  draw: (got: Got<T, K>, done: boolean, first: boolean) => void, wait = paint.wait ?? 250) {
  const keys = Object.keys(parts) as (keyof T)[], got = {} as Got<T, K>, tok = S.tok, t0 = performance.now();
  let left = keys.length, landed = false, wake = () => {};
  const each = keys.map(k => Promise.resolve(parts[k]).then(v => { (got as Record<keyof T, unknown>)[k] = v === undefined ? null : v; left--; landed = true; wake(); }));
  const all = Promise.all(each);
  all.catch(() => {});
  // Loading a month ahead only needs the data; a redraw nobody sees yet, or of what is already on screen, is drawn whole
  if (r.at) { await all; return; }
  if (!paint.live || wait === Infinity) { await all; draw(got, true, true); return; }
  await Promise.all(must.map(k => each[keys.indexOf(k)]));
  await Promise.race([all, sleep(Math.max(60, wait - (performance.now() - t0)))]);
  for (let first = true; tok === S.tok; first = false) {
    const done = !left;
    landed = false;
    draw(got, done, first);
    if (done) return;
    await Promise.race([all, new Promise<void>(go => { wake = go; if (landed) go(); })]);
    await Promise.race([all, sleep(TOGETHER)]);
    if (S.vtRun) await S.vtRun.finished.catch(() => {});      // (a page still sliding in is drawn over once it has landed)
  }
}
// What stands in for something that isn't in yet: a block, a whole card, or a figure in a line of text
export const waitBox = (h: number): Html => html`<div class="sk" style="height:${h}px" aria-busy="true"></div>`;
export const waitPanel = (h: number, title: unknown = '', style = 'margin-bottom:20px'): Html => html`<section class="panel" style="${style}">${title ? html`<h2>${title}</h2><div style="height:16px"></div>` : ''}${waitBox(h)}</section>`;
export const waitNum = (w = 64): Html => html`<span class="sk sk-in" style="width:${w}px" aria-busy="true"></span>`;

/* ---------- One read that fails takes only what needs it with it ----------
   It becomes GONE, which goes through the page's sums as an empty list; the card that needed it says so (gone(x) → sorry())
   instead of showing a figure without it. The page still fails as a whole when the sign-in has ended or this server can't be
   reached (it then tries again by itself), when nothing at all came through, and when it is only being refreshed in the
   background: what is on screen then stays, unless a card there is missing something already. */
const GONE = Object.freeze([]) as never;
export const gone = (...xs: unknown[]) => xs.includes(GONE);
export const sorry = (): Html => html`<p class="lead sorry">Couldn’t load this. <button type="button" class="link" data-onclick="App.reload()">Try again</button></p>`;
export function apart(paint: Paint) {
  const whole = (!paint.live || paint.wait === Infinity) && !document.querySelector('#view .sorry'), ok: Promise<boolean>[] = [];
  let why: unknown;
  const must = (e: unknown) => whole || e instanceof AuthError || (e as ApiError).network;
  return {
    // The lists every page starts from: with the accounts there, one of the others missing is no reason to stop
    lists: (): Promise<Lists> => lists().catch(e => { if (must(e) || !e.lists) throw e; return e.lists; }),
    read<T>(p: T | Promise<T>): Promise<T> {
      const q = Promise.resolve(p).catch(e => { if (must(e)) throw e; why ||= e; return GONE as T; });
      ok.push(q.then(v => !gone(v), () => false));
      return q;
    },
    async settle() { if (!(await Promise.all(ok)).includes(true) && why) throw why; },
  };
}
