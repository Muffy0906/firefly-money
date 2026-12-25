// What opens, closes and changes places (app/src/core/motion.ts). A test page has no layout and no animations, so both are put
// in by hand: where a block is stands on it (data-at="left top width height"), and an animation is over when the test says so.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeDialog, closeUp, dismiss, dropRows, finish, fold, places, rearrange, resettle, reveal, revealRows } from '../app/src/core/motion';

type Run = { node: HTMLElement, frames: Keyframe[], live: boolean, end: () => Promise<void> };
let runs: Run[] = [];
const last = () => runs[runs.length - 1], of = (n: Element) => runs.filter(r => r.node === n), endAll = async () => { await Promise.all(runs.map(r => r.end())); };
const $ = (id: string) => document.getElementById(id)!, at = (n: Element) => (n.closest<HTMLElement>('[data-at]')?.dataset.at || '0 0 100 20').split(' ').map(Number);
const put = (html: string) => { document.body.innerHTML = '<main id="view"><div class="pg">' + html + '</div></main>'; };
const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get');
beforeEach(() => {
  runs = []; vi.stubGlobal('devicePixelRatio', 2);
  height.mockImplementation(function (this: HTMLElement) { return this.isConnected && !(this.closest('[hidden]:not(.closing)')) && this.style.display !== 'none' ? at(this)[3] : 0; });
  Element.prototype.getBoundingClientRect = function () { const [x, y, w, h] = this.isConnected ? at(this) : [0, 0, 0, 0]; return new DOMRect(x, y, w, h); };
  Element.prototype.animate = function (this: HTMLElement, frames: Keyframe[]) {
    let ok!: () => void, no!: (e: Error) => void; const finished = new Promise<void>((a, b) => { ok = a; no = b; }); finished.catch(() => {});
    const run: Run = { node: this, frames, live: true, end: async () => { if (run.live) { run.live = false; ok(); } await finished.catch(() => {}); await Promise.resolve(); } };
    runs.push(run); return { finished, cancel: () => { if (run.live) { run.live = false; no(new Error('cancelled')); } } } as never;
  } as never;
});
afterEach(() => { finish(); vi.unstubAllGlobals(); });
vi.stubGlobal('DOMRect', class { constructor(public left = 0, public top = 0, public width = 0, public height = 0) {} get right() { return this.left + this.width; } get bottom() { return this.top + this.height; } });
const Rect = DOMRect;
beforeEach(() => vi.stubGlobal('DOMRect', Rect));

describe('a block that opens and closes', () => {
  it('is hidden for keys, code and screen readers at once, and for the eye when it has shut', async () => {
    put('<div id="a" data-at="0 0 300 80">x</div>'); reveal($('a'), false);
    expect($('a').hidden).toBe(true); expect($('a').classList.contains('closing')).toBe(true);
    await last().end(); expect($('a').hidden).toBe(true); expect($('a').classList.contains('closing')).toBe(false); expect($('a').style.display).toBe('');
  });
  it('opened again on its way, it is simply open: the first move is called off', async () => {
    put('<div id="a" data-at="0 0 300 80">x</div>'); reveal($('a'), false); const shutting = last(); reveal($('a'), true);
    expect(shutting.live).toBe(false); expect($('a').hidden).toBe(false); expect($('a').classList.contains('closing')).toBe(false);
    await endAll(); expect($('a').hidden).toBe(false);
  });
  it('shuts before it is taken off for good, or at once when the page is drawn again', async () => {
    put('<div id="a" data-at="0 0 300 80">x</div><div id="b" data-at="0 80 300 80">y</div>'); const done = vi.fn();
    dismiss($('a'), done); expect($('a')).not.toBeNull(); expect(done).not.toHaveBeenCalled(); await last().end(); expect($('a')).toBeNull(); expect(done).toHaveBeenCalledOnce();
    dismiss($('b')); finish(); expect($('b')).toBeNull();
  });
  it('a fold is open or shut from the press on; what is in it stays to be seen until it has shut', async () => {
    put('<details id="d" open data-at="0 0 300 120"><summary>More</summary><p>x</p></details>'); const d = $('d') as HTMLDetailsElement;
    d.getBoundingClientRect = () => new Rect(0, 0, 300, d.open ? 120 : 40);
    fold(d); expect(d.open).toBe(false); expect(d.classList.contains('folding')).toBe(true); expect(of(d)[0].frames.map(f => f.height)).toEqual(['120px', '40px']);
    await endAll(); expect(d.classList.contains('folding')).toBe(false);
    d.querySelector('summary')!.click(); expect(d.open).toBe(true);
  });
  it('a dialog closes at once, so the page is live again; a picture of it fades, without its ids', async () => {
    put('<dialog id="q" open data-at="0 0 300 200"><h3 id="t">Sure?</h3></dialog>'); const q = $('q') as HTMLDialogElement; q.close = () => { q.open = false; };
    closeDialog(q); expect(q.open).toBe(false); const ghost = document.querySelector('.ghost')!;
    expect(ghost.textContent).toBe('Sure?'); expect(ghost.getAttribute('aria-hidden')).toBe('true'); expect(document.querySelectorAll('#q, #t')).toHaveLength(2);
    await endAll(); expect(document.querySelector('.ghost, .ghost-dim')).toBeNull();
  });
});

describe('things that change places', () => {
  it('what is in a card that moves only moves by what is left', () => {
    put('<section id="card" class="panel" data-at="0 0 300 100"><div id="in" data-at="0 10 300 20"></div><div id="stays" data-at="0 40 300 20"></div></section>');
    const was = places(['card', 'in', 'stays'].map($));
    $('card').dataset.at = '0 200 300 100'; $('in').dataset.at = '0 240 300 20'; $('stays').dataset.at = '0 240 300 20'; resettle(was, undefined, { size: false });
    expect(of($('card'))[0].frames[0].translate).toBe('0px -200px'); expect(of($('in'))[0].frames[0].translate).toBe('0px -30px'); expect(of($('stays'))).toEqual([]);
  });
  it('on an ordinary monitor text moves in whole pixels, a step a frame', () => {
    vi.stubGlobal('devicePixelRatio', 1); const frames: FrameRequestCallback[] = []; vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
    put('<p id="a" data-at="0 0 300 20"></p>'); const was = places([$('a')]), t0 = performance.now(), seen: string[] = []; $('a').dataset.at = '0 97 300 20'; resettle(was);
    for (let t = 0; frames.length; t += 16) { seen.push($('a').style.translate); frames.shift()!(t0 + t); }
    expect(runs).toEqual([]); expect(seen[0]).toBe('0px -97px'); expect(seen.length).toBeGreaterThan(15); expect(seen.every(s => /^0px( -?\d+px)?$/.test(s)), seen.join()).toBe(true); expect($('a').style.translate).toBe('');
  });
  it('a card that grows or shrinks keeps the room of its new size from the start, so what is around it moves once', () => {
    put('<section id="a" class="panel" data-at="0 0 300 100"></section><p id="b" data-at="0 100 300 20"></p>');
    rearrange([$('a'), $('b')], () => { $('a').dataset.at = '0 0 300 160'; $('b').dataset.at = '0 160 300 20'; });
    const f = of($('a'))[0].frames; expect(f.map(k => k.height)).toEqual(['100px', '160px']); expect(f.map(k => k.marginBottom)).toEqual(['60px', '0px']);
    expect($('a').classList.contains('sizing')).toBe(true); expect(of($('b'))[0].frames[0].translate).toBe('0px -60px');
  });
  it('a card that is gone fades where it stood, as nothing but a picture', async () => {
    put('<section id="a" class="w" data-w="spent" data-at="10 20 300 100">x</section>'); const n = $('a'); rearrange([n], () => n.remove());
    const ghost = document.querySelector<HTMLElement>('.gone')!; expect(ghost.id + (ghost.dataset.w || '')).toBe(''); expect(ghost.inert).toBe(true); expect(ghost.style.position).toBe('absolute');
    await last().end(); expect(document.querySelector('.gone')).toBeNull();
  });
  it('rows of a table that go fade while the rest closes up; until then they keep their room and take no press', async () => {
    put('<table style="display:table"><tbody id="day" class="day"><tr id="a" style="display:table-row" data-at="0 0 300 40"></tr><tr id="b" style="display:table-row" data-at="0 40 300 40"></tr></tbody></table>');
    const b = $('b'); b.getBoundingClientRect = () => new Rect(0, $('a')?.style.display === 'none' ? 0 : 40, 300, 40);
    dropRows([$('a')]); expect($('a').inert).toBe(true); expect(of(b)[0].frames[1].translate).toBe('0px -40px');
    await endAll(); expect($('a')).toBeNull(); expect(b.inert).toBeFalsy();
  });
  it('a second one that goes while the first is still going: the first is gone at once', async () => {
    put('<p id="a" data-at="0 0 300 40"></p><p id="b" data-at="0 40 300 40"></p><p id="c" data-at="0 80 300 40"></p>');
    closeUp([$('a')], () => $('a').remove()); closeUp([$('b')], () => $('b').remove()); expect($('a')).toBeNull(); expect($('b')).not.toBeNull(); await endAll(); expect($('b')).toBeNull(); expect($('c')).not.toBeNull();
  });
  it('rows shown and hidden in place say so at once', async () => {
    put('<div id="a" hidden data-at="0 0 300 40"></div><div id="b" data-at="0 40 300 40"></div>'); revealRows([$('a')]); expect($('a').hidden).toBe(false); await endAll();
    revealRows([$('a')]); expect($('a').hidden).toBe(true); expect($('a').classList.contains('closing')).toBe(true); await endAll(); expect($('a').classList.contains('closing')).toBe(false);
  });
});

it('with nothing to see it with (a page in the background) everything is simply there', () => {
  const away = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  put('<p id="a"></p><p id="b"></p><p id="c"></p><details id="d"><summary>x</summary></details>'); const done = vi.fn();
  reveal($('a'), false); dismiss($('b'), done); closeUp([$('c')], done); fold($('d') as HTMLDetailsElement); resettle(places([$('a')]));
  expect($('a').hidden).toBe(true); expect($('a').className).toBe(''); expect($('b')).toBeNull(); expect(done).toHaveBeenCalledTimes(2); expect(($('d') as HTMLDetailsElement).open).toBe(true); expect(runs).toEqual([]);
  away.mockRestore();
});
