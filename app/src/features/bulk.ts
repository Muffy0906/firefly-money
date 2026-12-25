import { html, htmlList } from '../core/html';
import { AuthError, eachLimited } from '../core/api';
import { showLogin } from '../core/auth';
import { App, S, el, sameName } from '../core/base';
import { doneBar } from './txform';
import { confirmBox, opt, toast } from '../core/dom';
import { invalidate } from '../core/lists';
import { route } from '../core/router';
import { saveParts } from '../core/save';

/* ================= Bulk edit ================= */
export function selChanged() {
  S.sel = new Set([...document.querySelectorAll<HTMLInputElement>('input[data-sel]:checked')].map(i => i.dataset.sel!));
  renderBulk();
}
export function selAll(on: boolean) { document.querySelectorAll<HTMLInputElement>('input[data-sel], .selall input').forEach(i => { i.checked = on; }); selChanged(); }
function renderBulk(progress?: string) {
  const bar = el('bulkbar'); if (!bar) return;
  const n = S.sel ? S.sel.size : 0;
  if (!n) { slideBar(bar, false); return; }
  const L = S.lists!, phone = matchMedia('(max-width: 600px)').matches;     // on a phone the three edits fold under one button so the bar stays short
  const fields = html`<input type="text" id="bk-cat" list="bk-dlcat" placeholder="Category" style="width:170px"><datalist id="bk-dlcat">${
    htmlList(L.categories.map(c => html`<option value="${c.name}">`))
    }</datalist><button class="btn small" data-onclick="App.bulk('category')">Set category</button><select id="bk-bud" style="width:170px">${
    opt('', 'Choose budget…', '')}${opt('0', 'No budget', '')}${
    htmlList(L.budgets.filter(b => b.active).map(b => opt(b.id, b.name, '')))
    }</select><button class="btn small" data-onclick="App.bulk('budget')">Set budget</button><input type="text" id="bk-tag" list="bk-dltag" placeholder="Tag" style="width:130px"><datalist id="bk-dltag">${
    htmlList(L.tags.map(t => html`<option value="${t.name}">`))}</datalist><button class="btn small" data-onclick="App.bulk('tag')">Add tag</button>`;
  bar.innerHTML = String(progress ? html`<strong>${progress}</strong>` :
    html`<strong>${n} selected</strong>${
      phone ? html`<details class="bk-set"><summary class="btn small">Change…</summary><div class="bk-fields">${fields}</div></details>` : fields
      }<button class="btn small danger" data-onclick="App.bulk('delete')">Delete</button><button class="link" data-onclick="App.selAll(false)">Clear</button>`);
  slideBar(bar, true);
}
// The bar sits above the rows, so it opens and closes by its height: the rows glide down and back instead of jumping
function slideBar(bar: HTMLElement, show: boolean) {
  const closing = bar.dataset.closing !== undefined;
  if (show ? !bar.hidden && !closing : bar.hidden || closing) return;
  bar.getAnimations?.().forEach(a => a.cancel());
  delete bar.dataset.closing;
  if (show) bar.hidden = false;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || !bar.animate || !bar.offsetHeight) { bar.hidden = !show; return; }
  const open = { height: bar.offsetHeight + 'px', overflow: 'hidden', opacity: 1 };
  const shut = { height: '0px', overflow: 'hidden', opacity: 0, paddingTop: '0px', paddingBottom: '0px', borderTopWidth: '0px', borderBottomWidth: '0px', marginTop: '0px', marginBottom: '0px' };
  const a = bar.animate(show ? [shut, open] : [open, shut], { duration: 220, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: show ? 'none' : 'forwards' });
  if (show) return;
  bar.dataset.closing = '';
  a.finished.then(() => { delete bar.dataset.closing; bar.hidden = true; a.cancel(); }).catch(() => {});
}
async function bulk(kind: string) {
  const groups = [...(S.sel || [])].map(id => S.txMeta[id] && S.txMeta[id].g).filter(Boolean);
  if (!groups.length) return;
  let val = '';
  if (kind === 'category') { val = el<HTMLInputElement>('bk-cat').value.trim(); if (!val) return toast('Type a category first.'); }
  if (kind === 'budget') { val = el<HTMLSelectElement>('bk-bud').value; if (val === '') return toast('Choose a budget first.'); }
  if (kind === 'tag') { val = el<HTMLInputElement>('bk-tag').value.trim(); if (!val) return toast('Type a tag first.'); }
  if (kind === 'delete') return App.softDeleteTx(groups.map(g => g.id));
  // A name Firefly doesn't have yet may be a typo, and saving would quietly make it a new category
  const n = groups.length, isNew = kind === 'category' && !S.lists!.categories.some(c => sameName(c.name, val)), many = 'Rows you haven’t scrolled to are included. Every selected row gets the same change.';
  if (isNew && !await confirmBox('Create the category “' + val + '”?', 'You don’t have it yet. It will be set on ' + (n === 1 ? 'the selected transaction' : 'the ' + n + ' selected transactions') + '.' + (n > 25 ? ' ' + many : ''), 'Create')) return;
  if (!isNew && n > 25 && !await confirmBox('Change ' + n + ' transactions?', many, 'Change')) return;
  let done = 0, skipped = 0, failed = 0, authErr = null as AuthError | null;
  const was: { id: string, back: Record<string, Record<string, unknown>> }[] = [];      // what each changed part held before, for Undo
  renderBulk('Working… 0 of ' + groups.length);
  await eachLimited(groups, 4, async g => {
    if (authErr) return;
    const shown = new Set(g.splits.map(s => s.jid));      // in a filtered list a row can be one part of a split: change what was selected, not its other parts
    try {
      const saved = await saveParts(g.id, s => {
        if (!shown.has(s.jid) || kind === 'budget' && s.type !== 'withdrawal') return null;
        if (kind === 'category') return { category_name: val };
        if (kind === 'budget') return { budget_id: val };
        return { tags: [...new Set([...s.tags, val])] };
      }, { fire_webhooks: true });
      if (!saved) skipped++;
      else was.push({ id: g.id, back: Object.fromEntries(saved.splits.filter(s => shown.has(s.jid) && (kind !== 'budget' || s.type === 'withdrawal'))
        .map(s => [s.jid, kind === 'category' ? { category_name: s.category } : kind === 'budget' ? { budget_id: s.budget_id || '0' } : { tags: s.tags }])) });
    } catch (e) { if (e instanceof AuthError) authErr = e; else failed++; }
    renderBulk('Working… ' + (++done) + ' of ' + groups.length);
  });
  if (authErr) return showLogin(authErr.message);
  invalidate();
  const said = 'Updated ' + (done - skipped - failed) + ' transaction' + (done - skipped - failed === 1 ? '' : 's') +
    (skipped ? ' · ' + skipped + ' skipped (budgets only apply to expenses)' : '') + (failed ? ' · ' + failed + ' failed' : '');
  const undo = async () => {
    let stuck = 0, signIn = null as AuthError | null;
    await eachLimited(was, 4, async w => { if (signIn) return; try { await saveParts(w.id, s => w.back[s.jid], { fire_webhooks: true }); } catch (e) { if (e instanceof AuthError) signIn = e; else stuck++; } });
    if (signIn) return showLogin((signIn as AuthError).message);
    invalidate(); toast(stuck ? stuck + ' couldn’t be changed back' : 'Change undone'); route();
  };
  if (!was.length || !doneBar(said, undo)) toast(said);
  route();
}

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  selChanged,
  selAll,
  bulk,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
