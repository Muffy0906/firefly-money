import type { Html } from '../core/html';
import { Raw, render } from '../core/view';

/* The bar shown while Customize is open on the Overview: what to do, Tidy up / Reset / Cancel / Done, how many columns, and the
   cards that are switched off (Add cards). A component over plain props, so it can be drawn and tested without the page. */
export type AddCard = { key: string, name: string, about: string, preview: Html | string };
export type DashBarProps = { grid: boolean, units: number, wideScreen: boolean, cols: string, colChoices: (number | string)[], adds: AddCard[] };

const Cols = ({ cols, choices }: { cols: string, choices: (number | string)[] }) => (
  <div class="dash-opts"><span>Arrange as</span><div class="seg mini" id="dashCols">
    {choices.map(c => <button type="button" class={cols === String(c) ? 'on' : ''} data-onclick={`App.dashCols('${c}')`}>{c ? c + ' col' + (c === 1 ? '' : 's') : 'Bento'}</button>)}
  </div></div>
);
const Adds = ({ adds }: { adds: AddCard[] }) => (
  <div class="dash-add"><div class="eyebrow">Add cards</div><div class="add-list">
    {adds.map(a => <button type="button" class="add-card" data-id={a.key} data-onclick={`App.dashHide('${a.key}')`}><span class="plus-i" aria-hidden="true">+</span><span><strong>{a.name}</strong><span class="sub-s">{a.about}</span></span><span class="pv"><Raw html={a.preview} /></span></button>)}
  </div></div>
);
export const DashBar = (p: DashBarProps) => (
  <div class="dash-bar"><span>{p.grid ? 'Drag a tile anywhere and drag its corner to resize; tiles snap to the grid and push others down.'
    : 'Drag a tile to move it (on a touch screen, by its ⠿ handle). ' + (p.units === 2 ? 'Half and Full set how wide it is.' : 'Size sets how wide it is: small, medium or the whole row.')}</span>
  <span class="grow"></span>
  {p.grid ? <button class="link" data-onclick="App.dashTidy()" title="Close the gaps by moving tiles up">Tidy up</button> : null}
  <button class="link" data-onclick="App.dashReset()">Reset</button><button class="btn small" data-onclick="App.dashCancel()">Cancel</button><button class="btn small primary" data-onclick="App.dashEdit(false)">Done</button>
  {p.wideScreen ? <Cols cols={p.cols} choices={p.colChoices} /> : null}
  {p.adds.length ? <Adds adds={p.adds} /> : null}</div>
);
export const dashBar = (p: DashBarProps): Html => render(<DashBar {...p} />);
