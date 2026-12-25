import { html, htmlList } from '../core/html';
import { emptyState, ICON_X } from '../core/dom';
import { lists } from '../core/lists';
import { FOCUS_VIEWS } from '../core/router';
import { BY_CAT, catHref, shareRows } from './data';
import { card, cards, head, month, more, none, numbers, rows, short } from './parts';
import { ranking } from './ranking';

/* Categories: what the month went on, the biggest first, each opening its own trend. The ones with nothing in them and the tags are shut until opened. */
FOCUS_VIEWS.categories = async (r, paint) => {
  const L = await lists(true);
  await ranking(r, paint, true, BY_CAT, D => {
  const add = { label: 'New category', click: html`data-onclick="App.categoryForm()"` };
  if (!L.categories.length)
    return paint(html`${head('Categories', month())}<section class="panel">${
      emptyState('categories', 'No categories yet', 'Categories show where your money goes. Create a few, or let rules fill them in as transactions arrive.',
        html`<button class="btn primary" data-onclick="App.categoryForm()">+ New category</button>`)
      }</section>`);
  const list = shareRows(D.on, catHref(null)), used = new Set(D.on.map(x => x.id)), idle = L.categories.filter(c => !used.has(c.id));
  const tags = html`<form class="fm-add" data-onsubmit="event.preventDefault();App.addTag(this.t)"><input type="text" name="t" placeholder="New tag name" aria-label="New tag name" required><button class="btn small">Add tag</button></form>${
    L.tags.length ? html`<div class="tagcloud">${
      htmlList(L.tags.map(t => html`<span class="chip"><a href="#/transactions?tag=${t.id}">${
        t.name}</a><button title="Delete tag" aria-label="Delete tag ${t.name}" data-onclick="App.deleteTag('${t.id}')">${ICON_X}</button></span>`))
      }</div>` : ''
    }`;
  paint(html`${head('Categories', month())}${D.nums.length ? numbers('categories', D.nums) : ''}${
    cards(card('Where it went',
      html`${list.length ? short(list, 8, true) : none(D.none)}${
        idle.length ? more('Nothing spent · ' + idle.length,
          rows(idle.map(c => ({ name: c.name, href: '#/transactions?category=' + c.id })), { two: true })) : ''
        }${
        more('Tags · ' + L.tags.length, tags)}${rows([], { add })}`))
    }`);
  });
};
