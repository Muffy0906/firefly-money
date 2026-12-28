import { describe, expect, it } from 'vitest';
import { type Spot, type Tile, TRACKS, flowCols, flowTiles } from '../app/src/features/flow';
import { BENTO_SUB, bentoSpans } from '../app/src/features/dashboard';

// A card as tall at every width, or taller the narrower it is
const card = (h: number, o: Partial<Tile> = {}): Tile => ({ h: Object.fromEntries([2, 3, 4, 6, 8, 12].map(w => [w, h])), ...o });
const rowsOf = (spots: Spot[]) => [...new Set(spots.map(s => s.row))];
// Every spot of the grid between the first and the last row is taken exactly once
function filled(spots: Spot[]) {
  const seen = new Map<string, number>(), rows = Math.max(...spots.map(s => s.row + s.rows));
  spots.forEach(s => { for (let r = s.row; r < s.row + s.rows; r++) for (let x = s.x; x < s.x + s.w; x++) seen.set(r + ':' + x, (seen.get(r + ':' + x) || 0) + 1); });
  return seen.size === rows * TRACKS && [...seen.values()].every(v => v === 1);
}

describe('flowCols', () => {
  it('fits as many columns as the minimum width allows, in a number the tracks divide into', () => {
    expect(flowCols(2400, 360, 20)).toBe(6);
    expect(flowCols(1900, 360, 20)).toBe(4);
    expect(flowCols(788, 380, 20)).toBe(2);
    expect(flowCols(361, 360, 20)).toBe(1);
  });
});

describe('flowTiles', () => {
  it('leaves no gap, whatever the number of cards, their heights and the width', () => {
    const hs = [564, 461, 563, 254, 198, 353, 368, 700, 120];
    for (const n of [2, 3, 4, 6]) for (let m = 1; m <= hs.length; m++) for (const keep of [false, true]) {
      const spots = flowTiles(hs.slice(0, m).map((h, i) => card(h, { wide: !i, strip: i === 7 })), n, 20, keep);
      expect(spots.length).toBe(m); expect(filled(spots), `${m} cards, ${n} a row, keep ${keep}`).toBe(true);
    }
  });
  it('puts two short cards over each other beside tall ones', () => {
    const spots = flowTiles([card(500), card(500), card(240), card(240)], 3, 20);
    expect(rowsOf(spots)).toEqual([0, 1]);
    expect(spots.map(s => s.rows)).toEqual([2, 2, 1, 1]);
    expect(spots[2].x).toBe(spots[3].x);
  });
  it('gives a card that likes it twice the width when that makes the row level', () => {
    const wide: Tile = { h: { 3: 560, 4: 560, 6: 360, 8: 360, 12: 360 }, wide: true };
    expect(flowTiles([wide, card(355), card(360)], 4, 20).map(s => [s.x, s.w])).toEqual([[0, 6], [6, 3], [9, 3]]);
  });
  it('lays a tall card that can go across the page on a row of its own', () => {
    const fees: Tile = { h: { 3: 740, 4: 700, 6: 640, 8: 600, 12: 340 }, strip: true };
    const spots = flowTiles([card(540), card(460), card(460), fees], 4, 20);
    expect(spots[3]).toEqual({ x: 0, w: TRACKS, row: 1, rows: 1 });
    expect(spots.slice(0, 3).map(s => s.w)).toEqual([4, 4, 4]);
  });
  it('keeps your own things in their order, in rows as even as they get', () => {
    const goals = Array.from({ length: 5 }, () => card(290));
    expect(flowTiles(goals, 4, 20, true).map(s => [s.row, s.w])).toEqual([[0, 4], [0, 4], [0, 4], [1, 6], [1, 6]]);
    const mixed = [100, 300, 100, 300].map(h => card(h));
    const at = flowTiles(mixed, 2, 20, true).map(s => s.row * TRACKS + s.x);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });
});

describe('bentoSpans', () => {
  it('leaves full rows alone', () => {
    expect(bentoSpans([['a', 'm'], ['b', 's'], ['c', 's']], 4)).toEqual({});
  });
  it('stretches the tiles of a row with room left over to fill it', () => {
    const s = bentoSpans([['a', 'm'], ['b', 's'], ['c', 'm'], ['d', 'm']], 4);     // a+b leave a unit free, c+d fill theirs
    expect(s).toEqual({ a: 16, b: 8 });
    expect(s.a + s.b).toBe(4 * BENTO_SUB);
  });
  it('gives a lone small tile the whole row', () => {
    expect(bentoSpans([['a', 'l'], ['b', 's']], 6)).toEqual({ b: 36 });
  });
  it('rounds so a row always adds up exactly', () => {
    const s = bentoSpans([['a', 'm'], ['b', 'm'], ['c', 's'], ['d', 'm']], 6);
    expect(s.a + s.b + s.c).toBe(36);
  });
});
