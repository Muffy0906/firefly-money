import { html, htmlList } from '../core/html';
import { AuthError, api, getAll } from '../core/api';
import { arrive, waitBox, waitNum } from '../core/arrive';
import { busy, showLogin, withAuth } from '../core/auth';
import { App, S, rowSum, arr, el, money, money0, monthRange, noneHref, sumDiff, todayIso, type Period, viewPeriod, viewYM, txHref } from '../core/base';
import { closeDrawer, confirmBox, formError, head, ICON_EDIT, monthNav, openDrawer, toast, emptyState } from '../core/dom';
import { daysBetween } from '../core/helpers';
import { catColor, catDot } from '../core/feed';
import { invalidate, lists } from '../core/lists';
import { VIEWS, route } from '../core/router';
import { catColors, renameCat } from '../features/catcolors';
import { ONEOFF_TAG, REFUND_TAG, insight, laterIn } from '../features/refunds';
import { categoryTagBreakdown, changeBars, shareChart } from '../features/charts';
import { customizeButton, pageCard, pageOpt } from '../features/pageopts';
import { emptyNote } from '../core/ui';
import { samePoint } from './overview';
import type { FFInsight, Listed } from '../core/firefly';

/* ================= Categories & tags ================= */
VIEWS.categories = async (r, paint) => {
  const L = await lists(true);
  const [vy, vm] = viewYM(r), cur = viewPeriod(r), all = !!cur.all, prev = monthRange(vy, vm - 1), p = (x: Period) => ({ start: x.start, end: x.end });
  // While this month is under way, it is compared with last month up to the same day
  const t0 = todayIso(), part = !all && cur.start <= t0 && t0 <= cur.end;
  const none = (path: string, x: Period | { start: string, end: string }) => insight(path, { start: x.start, end: x.end }).then(sumDiff), before = part ? samePoint(cur, prev, t0) : p(prev);
  const spNowP = insight('/insight/expense/category', p(cur)), noP = none('/insight/expense/no-category', cur), kind = pageOpt('categories', 'chart'), named = (res: FFInsight[]) => { const v = Object.fromEntries(arr(res).map(x => [String(x.id), rowSum(x)])); return L.categories.map(x => ({ name: x.name, v: v[x.id] || 0 })); };
  const parts = {
    spNow: spNowP, spPrev: (all ? [] : insight('/insight/expense/category', before)) as Promise<FFInsight[]>,
    noNow: noP, noPrev: (all ? 0 : none('/insight/expense/no-category', before)) as Promise<number>, noInc: none('/insight/income/no-category', cur).catch(() => 0),
    ahead: Promise.all([laterIn('/insight/expense/category', cur, part ? t0 : ''), laterIn('/insight/expense/no-category', cur, part ? t0 : '')]),      // (dated after today: not in how it compares)
    inNow: insight('/insight/income/category', p(cur)).catch(() => null), colors: catColors(),
    // (the donut's outer ring: loading a month ahead leaves it out)
    tags: (kind === 'donut' && !r.at ? Promise.all([spNowP, noP]).then(([x, v]) => categoryTagBreakdown(cur.start, cur.end, [...named(x), { name: 'Uncategorized', v }])).catch(() => new Map()) : new Map()) as Promise<Map<string, Map<string, number>>>,
  };
  await arrive(r, paint, parts, ['spNow', 'noNow', 'colors'], ({ spNow, spPrev, ahead = [[], []], inNow, noNow, noPrev = 0, noInc = 0, tags: tagsIn }) => {
  const by = (res: Listed<FFInsight>) => Object.fromEntries(arr(res).map(x => [String(x.id), rowSum(x)]));
  const a = by(spNow), b = by(spPrev), c = by(inNow), later = by(ahead[0]);
  // (what has no category is a row too, so the rows add up to what was spent)
  const loose = noNow || noPrev || noInc ? [{ id: '', name: 'Uncategorized', notes: '', now: noNow, prev: noPrev, inc: noInc, sofar: noNow - sumDiff(ahead[1]) }] : [];
  const cats = [...L.categories.map(x => ({ ...x, now: a[x.id] || 0, prev: b[x.id] || 0, inc: c[x.id] || 0, sofar: (a[x.id] || 0) - (later[x.id] || 0) })), ...loose].sort((x, y) => y.now - x.now || x.name.localeCompare(y.name));
  // Customize: the order, whether empty ones are listed, which columns, and a chart above the table
  const sort = pageOpt('categories', 'sort'), cmp = !all && pageCard('categories', 'cmp'), earned = pageCard('categories', 'earned') && inNow !== null;
  const listed = cats.filter(x => pageOpt('categories', 'empty') || x.now || x.inc);
  if (sort === 'name') listed.sort((x, y) => x.name.localeCompare(y.name));
  if (sort === 'change' && !all && spPrev) listed.sort((x, y) => Math.abs(y.sofar - y.prev) - Math.abs(x.sofar - x.prev) || y.now - x.now);
  const href = (x: { id: string }) => x.id ? '#/transactions?category=' + x.id : noneHref('category', cur);
  const tagTotals = tagsIn || new Map<string, Map<string, number>>();
  const spentAll = cats.reduce((t, x) => t + x.now, 0);
  const pic = kind === 'none' ? '' : kind === 'change' ? (all ? '' : !spPrev ? waitBox(220) : changeBars(cats.map(x => ({ name: x.name, now: x.sofar, prev: x.prev, href: href(x) })), 8, true))
    : shareChart(cats.map(x => ({ name: x.name, v: x.now, color: catColor(x.name), href: href(x), sub: money0(x.now),
        children: [...(tagTotals.get(x.name) || new Map())].map(([name, v]) => ({ name, v })) })),
      html`<span class="eyebrow">Spent</span><strong class="num">${money0(spentAll)}</strong>`, 'Spending by category',
      { limit: 8, ring: kind === 'donut', go: txHref({ type: 'withdrawal' }) });
  const chart = kind === 'none' ? ''
    : html`<section class="panel cat-chart" style="margin-bottom:var(--card-gap)"><h2>${
      kind === 'change' ? 'What changed' : 'Where it went'}</h2><p class="lead">${
      kind === 'change' ? (all ? 'Pick a month to compare it with the one before'
          : 'Each category in ' + cur.short + ' against ' + prev.short + (part ? ' up to the same day' : '') + ', biggest moves first')
        : 'Spending by category ' + (all ? 'of all time' : 'in ' + cur.short)
      }</p>${
      pic || html`${emptyNote(html`${kind === 'change' ? 'Nothing changed.' : 'Nothing spent.'}`)}`}</section>`;
  const rows = htmlList(listed.map(x => {
    const d = x.sofar - x.prev;
    return html`<tr><td>${catDot(x.name)}<a class="desc" href="${href(x)}" style="text-decoration:none">${x.name}</a></td><td class="amt">${
      x.now ? money(x.now) : html`<span class="neutral">—</span>`}</td>${
      !cmp ? '' : html`<td class="r hide-s sub-s">${
        !spPrev ? waitNum(80)
          : x.prev ? html`${Math.abs(d) < 1 ? 'Same' : html`<span class="${d > 0 ? 'ink' : 'down'}">${d > 0 ? '+' : '−'}${money0(Math.abs(d))}</span>`} vs ${
            money0(x.prev)}`
          : ''
        }</td>`
      }${
      earned ? html`<td class="amt hide-s">${
        !inNow ? waitNum() : x.inc ? html`<span class="pos">${money(x.inc)}</span>` : html`<span class="neutral">—</span>`}</td>` : ''
      }<td class="act">${x.id ? html`<button class="btn small" data-onclick="App.categoryForm('${
      x.id}')">Edit</button>` : ''}</td></tr>`;
  }));
  const tags = htmlList(L.tags.map(t => html`<span class="chip"><a href="#/transactions?tag=${t.id}">${t.name}</a><button title="Edit tag" aria-label="Edit tag ${t.name}" data-onclick="App.tagForm('${t.id}')">${ICON_EDIT}</button></span>`));
  paint(html`${
    head('Categories', 'How your spending is grouped',
      html`${monthNav(true, undefined, true)}${
        customizeButton('categories', true)}<button class="btn primary" data-add="New category" data-onclick="App.categoryForm()">+ New category</button>`)
    }${
    chart}<section class="panel flush" style="margin-bottom:var(--card-gap)">${
    rows ? html`<table class="tbl"><thead><tr><th>Category</th><th class="r">Spent ${all ? 'all time' : 'in ' + cur.short}</th>${
      !cmp ? '' : html`<th class="r hide-s">vs ${prev.short}${part ? ' by day ' + (daysBetween(cur.start, t0) + 1) : ''}</th>`}${
      earned ? html`<th class="r hide-s">Earned</th>` : ''}<th></th></tr></thead><tbody>${rows}</tbody></table>`
      : (cats.length ? html`<div class="center-empty">Nothing spent or earned in any category.</div>`
        : emptyState('categories', 'No categories yet',
          'Categories show where your money goes. Create a few, or let rules fill them in as transactions arrive.',
          html`<button class="btn primary" data-onclick="App.categoryForm()">+ New category</button>`))
      }</section>${
      pageCard('categories', 'tags') ? html`<section class="panel"><div class="panel-head"><div><h2>Tags</h2><p class="lead">Pick a tag to see its transactions</p></div></div><form data-onsubmit="event.preventDefault();App.addTag(this.t)" style="display:flex;gap:12px;margin-bottom:20px;max-width:420px"><input type="text" name="t" placeholder="New tag name" style="flex:1" required><button class="btn">Add tag</button></form>${
        tags ? html`<div class="tagcloud">${tags}</div>` : html`${emptyNote('No tags yet.')}`}</section>` : ''
      }`);
  });
};
async function categoryForm(id?: string) {
  const L = await lists(), c = id ? L.categories.find(x => x.id === id) : null;
  S.form = { id };
  openDrawer(id ? 'Edit category' : 'New category',
    html`<form id="catForm" data-onsubmit="event.preventDefault();App.saveCategory()"><label>Name<input type="text" id="c-name" value="${
      c ? c.name : ''}" required></label><label>Notes<textarea id="c-notes" rows="3">${
      c ? c.notes : ''}</textarea></label><button type="submit" hidden></button></form>`,
    html`${
      id ? html`<button class="btn danger" data-onclick="App.deleteThing('categories','${id}','category')">Delete</button>` : ''
      }<span class="grow"></span><button class="btn" data-onclick="App.closeDrawer()">Cancel</button><button class="btn primary" id="catSave" data-onclick="App.submit('catForm')">${
      id ? 'Save' : 'Create category'}</button>`);
}
async function saveCategory() {
  const id = S.form.id, name = el<HTMLInputElement>('c-name').value.trim();
  if (!name) return formError('Give the category a name.');
  await busy(el('catSave'), async () => {
    const body = { name, notes: el<HTMLTextAreaElement>('c-notes').value };
    await api(id ? '/categories/' + id : '/categories', { method: id ? 'PUT' : 'POST', body });
    const was = id && S.lists?.categories.find(x => x.id === id)?.name; if (was) renameCat(was, name);
    invalidate(); closeDrawer(); toast(id ? 'Category saved' : 'Category created'); route();
  });
}
async function addTag(input: HTMLInputElement) {
  const tag = input.value.trim(); if (!tag) return;
  try { await api('/tags', { method: 'POST', body: { tag } }); invalidate(); toast('Tag added'); route(); }
  catch (e) { if (e instanceof AuthError) return showLogin(e.message); toast((e as Error).message); }
}
// Renaming one of these would stop what the app does with it (features/refunds.ts)
const appTag = (name: string) => [REFUND_TAG, ONEOFF_TAG].some(t => t.toLowerCase() === name.trim().toLowerCase());
async function tagForm(id: string) {
  await busy(null, async () => {
    const t = (await getAll('/tags')).find(x => String(x.id) === id); if (!t) { toast('That tag is gone'); return route(); }
    const name = t.attributes.tag, about = t.attributes.description || '', fixed = appTag(name);
    S.form = { id, name, about }; S.drawerHero = null;
    openDrawer('Edit tag',
      html`<form id="tagForm" data-onsubmit="event.preventDefault();App.saveTag()"><label>Name<input type="text" id="tg-name" value="${name}" required${
        fixed ? ' readonly' : ''}></label><p class="sub-s">${fixed ? 'The app uses this tag, so its name stays.'
        : 'Its transactions keep it under the new name. Check any rule that uses the old one.'}</p><label>Description<textarea id="tg-about" rows="3">${
        about}</textarea></label><button type="submit" hidden></button></form>`,
      html`<button class="btn danger" data-onclick="App.deleteTag('${id}')">Delete</button><span class="grow"></span><button class="btn" data-onclick="App.closeDrawer()">Cancel</button><button class="btn primary" id="tagSave" data-onclick="App.submit('tagForm')">Save</button>`);
  });
}
async function saveTag() {
  const { id, name, about } = S.form, tag = el<HTMLInputElement>('tg-name').value.trim(), description = el<HTMLTextAreaElement>('tg-about').value.trim();
  if (!tag) return formError('Give the tag a name.');
  await busy(el('tagSave'), async () => {
    const body = { ...(tag !== name && { tag }), ...(description !== about && { description: description || null }) };
    if (Object.keys(body).length) await api('/tags/' + id, { method: 'PUT', body });
    invalidate(); closeDrawer(); toast('Tag saved'); route();
  });
}
async function deleteTag(id: string) {
  const t = (S.lists!.tags.find(x => x.id === id) || {}).name || 'this tag';
  if (!await confirmBox('Delete tag “' + t + '”?', 'The tag is removed from all transactions. The transactions themselves stay.')) return;
  await withAuth(async () => { await api('/tags/' + id, { method: 'DELETE' }); invalidate(); closeDrawer(); toast('Tag deleted'); route(); });
}
async function deleteThing(path: string, id: string, noun: string) {
  const extra = ({ budget: 'Transactions in this budget are kept but will no longer have a budget.', category: 'The transactions are kept but lose this category.',
    bill: 'Linked transactions are kept.', 'piggy bank': 'The money saved stays in your account; only the goal is removed.' } as Record<string, string>)[noun] || '';
  if (!await confirmBox('Delete this ' + noun + '?', extra)) return;
  await busy(null, async () => { await api('/' + path + '/' + id, { method: 'DELETE' }); invalidate(); closeDrawer(); toast(noun[0].toUpperCase() + noun.slice(1) + ' deleted'); route(); });
}

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  categoryForm,
  saveCategory,
  addTag,
  tagForm,
  saveTag,
  deleteTag,
  deleteThing,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
