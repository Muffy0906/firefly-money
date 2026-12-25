import { describe, expect, it } from 'vitest';
import { html, htmlList } from '../app/src/core/html';
import { type DashBarProps, dashBar } from '../app/src/features/dashbar';

// The bar as it was written with html`` before it became a component, kept here to prove the markup is unchanged
const old = (p: DashBarProps) => html`${p.adds.length ? '' : ''}<div class="dash-bar"><span>${p.grid ? 'Drag a tile anywhere and drag its corner to resize; tiles snap to the grid and push others down.' :
  'Drag a tile to move it (on a touch screen, by its ⠿ handle). ' + (p.units === 2 ? 'Half and Full set how wide it is.' : 'Size sets how wide it is: small, medium or the whole row.')}</span><span class="grow"></span>${p.grid ? html`<button class="link" data-onclick="App.dashTidy()" title="Close the gaps by moving tiles up">Tidy up</button>` : ''}<button class="link" data-onclick="App.dashReset()">Reset</button><button class="btn small" data-onclick="App.dashCancel()">Cancel</button><button class="btn small primary" data-onclick="App.dashEdit(false)">Done</button>${p.wideScreen ? html`<div class="dash-opts"><span>Arrange as</span><div class="seg mini" id="dashCols">${htmlList(p.colChoices.map(c => html`<button type="button" class="${p.cols === String(c) ? 'on' : ''}" data-onclick="App.dashCols('${c}')">${c ? c + ' col' + (c === 1 ? '' : 's') : 'Bento'}</button>`))}</div></div>` : ''}${p.adds.length ? html`<div class="dash-add"><div class="eyebrow">Add cards</div><div class="add-list">${htmlList(p.adds.map(a => html`<button type="button" class="add-card" data-id="${a.key}" data-onclick="App.dashHide('${a.key}')"><span class="plus-i" aria-hidden="true">+</span><span><strong>${a.name}</strong><span class="sub-s">${a.about}</span></span><span class="pv">${a.preview}</span></button>`))}</div></div>` : ''}</div>`;
const norm = (s: unknown) => { const d = document.createElement('div'); d.innerHTML = String(s); return d.innerHTML; };
const adds = [{ key: 'payees', name: 'Top <payees>', about: 'Who got most & more', preview: html`<i class="pv-x">1</i>` }, { key: 'goals', name: 'Piggy banks', about: '', preview: '' }];
describe('Customize bar', () => {
  for (const grid of [false, true]) for (const units of [2, 4]) for (const wideScreen of [false, true]) for (const cols of ['', '2', '3']) for (const a of [[], adds]) {
    it(`matches the old markup: grid=${grid} units=${units} wide=${wideScreen} cols=${cols || 'bento'} adds=${a.length}`, () => {
      const p: DashBarProps = { grid, units, wideScreen, cols, colChoices: [0, 1, 2, 3], adds: a };
      expect(norm(dashBar(p))).toBe(norm(old(p)));
    });
  }
});
