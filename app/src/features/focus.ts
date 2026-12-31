import { PAGES } from '../core/api';
import { App, S } from '../core/base';
import { toast, vt } from '../core/dom';
import { buzz } from '../core/haptics';
import { LS } from '../core/helpers';
import { focusOn, loadFocus, parseHash, route } from '../core/router';
import { foldSide } from './prefs';

/* ---------- Focus mode ----------
   The app pared down to each page's key numbers and trends. One switch at the top of Settings, kept on this device like
   the theme and the density, unless ticked under What syncs (sync.ts). The pared-down pages are in focus/ and their look is under .focus-mode in money.css, drawn
   with the theme's own colours and surfaces, so every theme works with it. It never reads or writes what the usual layout
   saves (the Overview's cards, page options, menus, the folded sidebar), so switching it off brings that back as it was. */
async function focusMode(on = !focusOn()) {
  if (on === focusOn()) return;
  // Its pages come from a file of their own: fetched before anything changes, so a lost connection leaves the app as it is
  if (on) try { await loadFocus(); } catch (e) { drawSwitch(); toast('Couldn’t turn on Focus mode. Check your connection and try again.'); return; }
  LS.set('focus', on); buzz(8);
  // (the browser makes the change a frame later: the page is drawn after it, in the new layout)
  await vt('prefs', () => { document.documentElement.classList.toggle('focus-mode', on); drawSwitch(); foldSide(); })?.updateCallbackDone.catch(() => {});
  // Pages put away earlier are in the other layout: they are drawn again when you open them. Settings looks the same in
  // both, so there it stays as it is, the switch under your finger.
  // (All time is a view of the usual layout only: its button isn't part of this one's month picker)
  PAGES.clear(); if (on) S.all = false;
  if (parseHash().name !== 'settings') { S.pageKey = ''; await route(); }
  toast(on ? 'Focus mode is on: only the key numbers and trends' : 'Focus mode is off');
}
const drawSwitch = () => document.querySelectorAll<HTMLInputElement>('input[data-focus]').forEach(i => { i.checked = focusOn(); });

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  focusMode,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
