import { type Html, html, htmlList } from '../core/html';
import { api, getAll } from '../core/api';
import { busy } from '../core/auth';
import { App, el, type Field, S } from '../core/base';
import { confirmBox, formError, openDrawer, toast } from '../core/dom';
import { invalidate } from '../core/lists';
import { emptyNote } from '../core/ui';
import { route } from '../core/router';
import type { FFLinkType, Row } from '../core/firefly';

/* ================= Groups and link types =================
   Bills and piggy banks are put in a group by typing its name on them; here a group is renamed, moved or deleted.
   Link types are the words that tie two transactions together ("refunds", "pays for"). Both open from Settings. */
type Group = Row<{ title: string, order?: number }>;
const loading = (title: string) => openDrawer(title, html`<p class="sub-s">Loading…</p>`);
const shut = () => html`<span class="grow"></span><button class="btn" data-onclick="App.closeDrawer()">Close</button>`;
const item = (name: string, sub: string, edit: Html | string) => html`<div class="row"><span class="name"><span data-user-content>${name}</span>${sub ? html`<br><span class="sub-s">${sub}</span>` : ''}</span>${edit}</div>`;

let groups: Group[] = [], types: FFLinkType[] = [];
async function manageGroups() {
  loading('Bill and piggy bank groups');
  try { groups = (await getAll<Group>('/object-groups', {}, true)).sort((a, b) => (a.attributes.order || 0) - (b.attributes.order || 0)); }
  catch (e) { return openDrawer('Bill and piggy bank groups', html`<div class="form-err">${(e as Error).message}</div>`, shut()); }
  openDrawer('Bill and piggy bank groups', groups.length
    ? html`<div class="list">${htmlList(groups.map(g => item(g.attributes.title, '', html`<button type="button" class="link" data-onclick="App.editGroup('${g.id}')">Edit</button>`)))}</div><p class="hint">To make a new group, type its name in the Group box of a bill or piggy bank.</p>`
    : html`${emptyNote('No groups yet. Type a name in the Group box of a bill or piggy bank to make one.')}`, shut());
}
function editGroup(id: string) {
  const g = groups.find(x => String(x.id) === id); if (!g) return;
  S.form = { id };
  openDrawer('Edit group', html`<form id="grpForm" data-onsubmit="event.preventDefault();App.saveObjectGroup()"><label>Name<input type="text" id="og-title" value="${
    g.attributes.title}" required></label><label>Position in the list<input type="number" step="1" min="1" id="og-order" value="${g.attributes.order || ''}"></label><button type="submit" hidden></button></form>`,
    html`<button class="btn danger" type="button" data-onclick="App.deleteObjectGroup('${id}')">Delete</button><span class="grow"></span><button class="btn" data-onclick="App.manageGroups()">Back</button><button class="btn primary" id="ogSave" data-onclick="App.submit('grpForm')">Save</button>`);
}
async function saveObjectGroup() {
  const id = S.form.id, title = el<Field>('og-title').value.trim(), order = parseInt(el<Field>('og-order').value, 10);
  if (!title) return formError('Give the group a name.');
  await busy(el('ogSave'), async () => {
    await api('/object-groups/' + id, { method: 'PUT', body: { title, ...(order > 0 ? { order } : {}) } });
    invalidate(); toast('Group saved'); route(); await manageGroups();
  });
}
async function deleteObjectGroup(id: string) {
  if (!await confirmBox('Delete this group?', 'The bills and piggy banks in it stay, without a group.')) return;
  await busy(null, async () => { await api('/object-groups/' + id, { method: 'DELETE' }); invalidate(); toast('Group deleted'); route(); await manageGroups(); });
}

async function manageLinks() {
  loading('Link types');
  try { types = await getAll('/link-types', {}, true); }
  catch (e) { return openDrawer('Link types', html`<div class="form-err">${(e as Error).message}</div>`, shut()); }
  openDrawer('Link types', html`<div class="list">${htmlList(types.map(t => item(t.attributes.name, t.attributes.outward + ' / ' + t.attributes.inward,
    t.attributes.editable ? html`<button type="button" class="link" data-onclick="App.editLinkType('${t.id}')">Edit</button>` : html`<span class="sub-s">Built in</span>`)))}</div><p class="hint">Used under Linked transactions on a saved transaction.</p>`,
    html`<button class="btn" type="button" data-onclick="App.editLinkType('')">+ New link type</button><span class="grow"></span><button class="btn" data-onclick="App.closeDrawer()">Close</button>`);
}
function editLinkType(id: string) {
  const t = types.find(x => String(x.id) === id)?.attributes;
  S.form = { id };
  openDrawer(id ? 'Edit link type' : 'New link type', html`<form id="ltForm" data-onsubmit="event.preventDefault();App.saveLinkType()"><label>Name<input type="text" id="lt-name" value="${
    t ? t.name : ''}" required placeholder="e.g. Reimbursement"></label><label>This transaction…<input type="text" id="lt-outward" value="${
    t ? t.outward : ''}" required placeholder="e.g. pays back"></label><label>The other one…<input type="text" id="lt-inward" value="${
    t ? t.inward : ''}" required placeholder="e.g. is paid back by"></label><button type="submit" hidden></button></form>`,
    html`${id ? html`<button class="btn danger" type="button" data-onclick="App.deleteLinkType('${id}')">Delete</button>` : ''
    }<span class="grow"></span><button class="btn" data-onclick="App.manageLinks()">Back</button><button class="btn primary" id="ltSave" data-onclick="App.submit('ltForm')">${id ? 'Save' : 'Create'}</button>`);
}
async function saveLinkType() {
  const id = S.form.id, v = (x: string) => el<Field>(x).value.trim();
  const body = { name: v('lt-name'), outward: v('lt-outward'), inward: v('lt-inward') };
  if (!body.name || !body.outward || !body.inward) return formError('Fill in all three.');
  if (body.outward.toLowerCase() === body.inward.toLowerCase()) return formError('The two wordings must differ.');
  await busy(el('ltSave'), async () => {
    await api(id ? '/link-types/' + id : '/link-types', { method: id ? 'PUT' : 'POST', body });
    S.linkTypes = null; invalidate(); toast('Link type saved'); await manageLinks();
  });
}
async function deleteLinkType(id: string) {
  if (!await confirmBox('Delete this link type?', 'Links made with it are removed. The transactions stay.')) return;
  await busy(null, async () => { await api('/link-types/' + id, { method: 'DELETE' }); S.linkTypes = null; invalidate(); toast('Link type deleted'); await manageLinks(); });
}

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = { manageGroups, editGroup, saveObjectGroup, deleteObjectGroup, manageLinks, editLinkType, saveLinkType, deleteLinkType };
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
