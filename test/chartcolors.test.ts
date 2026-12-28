// Things drawn side by side in one chart have colours that can be told apart, in every theme, also with red-green colour blindness.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SERIES } from '../app/src/core/feed';
import { CREEP_COLORS } from '../app/src/features/trends';

type C = [number, number, number];
const css = readFileSync('app/assets/money.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
// Every rule outside @media, with what it sets (only the custom properties)
const rules: { sel: string, vars: Record<string, string> }[] = [];
for (let i = 0, depth = 0, start = 0, sel = '', skip = 0; i < css.length; i++) {
  if (css[i] === '{') {
    const head = css.slice(start, i).trim(); depth++; start = i + 1;
    if (head.startsWith('@')) { if (!head.startsWith('@supports (color: light-dark')) skip ||= depth; } else sel = head;
  } else if (css[i] === '}') {
    const body = css.slice(start, i);
    if (!skip && sel) rules.push({ sel, vars: Object.fromEntries([...body.matchAll(/(--[\w-]+|color-scheme)\s*:\s*([^;]+)/g)].map(m => [m[1], m[2].trim()])) });
    if (skip === depth) skip = 0;
    depth--; start = i + 1; sel = '';
  }
}
const THEMES = ['light', 'dark', 'midnight', 'neon', 'ocean', 'sunrise', 'forest', 'nord', 'rose', 'neumorph', 'carbon', 'glass', 'frosted', 'frosted night', 'spatial', 'matte',
  'sakura', 'mint', 'lavender', 'peach', 'sky', 'butter', 'polar', 'interstellar', 'soft', 'soft dark'];
function theme(name: string) {
  const [t, more] = name.split(' '), on = [':root', 'html[data-theme="' + t + '"]'];
  if (more) on.push(more === 'dark' ? 'html[data-theme="' + t + '"][data-tone="dark"]' : 'html[data-theme="' + t + '"][data-scene="' + more + '"]');
  const vars: Record<string, string> = {};
  on.forEach(want => rules.filter(r => r.sel.split(/,\s*/).includes(want)).forEach(r => Object.assign(vars, r.vars)));
  const get = (k: string): string => {
    const raw = vars[k] ?? ''; expect(raw, name + ' ' + k).not.toBe('');
    const ref = /^var\((--[\w-]+)\)$/.exec(raw); if (ref) return get(ref[1]);
    const two = /^light-dark\((#\w+), (#\w+)\)$/.exec(raw); return two ? two[vars['color-scheme'] === 'dark' ? 2 : 1] : raw;
  };
  return (k: string): C => {
    const v = get(k.replace(/^var\(|\)$/g, '')), hex = /^#(\w{6})$/.exec(v); if (hex) return [0, 2, 4].map(i => parseInt(hex[1].slice(i, i + 2), 16)) as C;
    const n = v.match(/[\d.]+/g)!.map(Number), under = n[3] == null || n[3] === 1 ? null : get('--bg').slice(1).match(/../g)!.map(h => parseInt(h, 16));      // see-through glass over its page
    return [0, 1, 2].map(i => under ? n[i] * n[3] + under[i] * (1 - n[3]) : n[i]) as C;
  };
}
const lin = (c: C) => c.map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }) as C;
const mul = (m: C[], c: C) => m.map(r => r[0] * c[0] + r[1] * c[1] + r[2] * c[2]) as C;
const oklab = (c: C) => {
  const [l, m, s] = mul([[.4122214708, .5363325363, .0514459929], [.2119034982, .6806995451, .1073969566], [.0883024619, .2817188376, .6299787005]], c).map(Math.cbrt);
  return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s];
};
const gap = (a: C, b: C) => { const x = oklab(a), y = oklab(b); return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };
// Red-green colour blindness, both kinds (Machado 2009)
const BLIND: C[][] = [[[.152286, 1.052583, -.204868], [.114503, .786281, .099216], [-.003882, -.048116, 1.051998]], [[.367322, .860646, -.227968], [.280085, .672501, .047413], [-.01182, .04294, .968881]]];
const seen = (c: C, m: C[]) => mul(m, lin(c)).map(v => Math.max(0, Math.min(1, v))) as C;
// How far apart two colours are: to most people, and to someone who is colour blind
const apart = (a: C, b: C): [number, number] => [gap(lin(a), lin(b)), Math.min(...BLIND.map(m => gap(seen(a, m), seen(b, m))))];
const over = (a: C, b: C, part: number) => a.map((v, i) => v * part + b[i] * (1 - part)) as C;

describe.each(THEMES)('chart colours in %s', name => {
  const c = theme(name), far = (what: string, a: C, b: C, all: number, blind: number) => {
    const [n, k] = apart(a, b); expect(n, what).toBeGreaterThanOrEqual(all); expect(k, what + ', colour blind').toBeGreaterThanOrEqual(blind);
  };
  it('tells earned, fixed bills and everyday spending apart', () => {
    const [income, fixed, everyday] = CREEP_COLORS.map(c);
    far('earned and spent', income, everyday, 17.5, 8.5); far('fixed and earned', fixed, income, 14, 4.5); far('fixed and everyday', fixed, everyday, 14, 5);
  });
  it('tells good, near and over apart', () => {
    far('good and near', c('--good'), c('--warn'), 15, 4.5); far('near and over', c('--warn'), c('--alarm'), 14.5, 8); far('good and over', c('--good'), c('--alarm'), 20, 4);
  });
  it('tells this month and last month, a budget and its spending apart', () => {
    far('this month and last', c('--accent'), over(c('--muted'), c('--panel'), .5), 15, 8);
    far('budgeted and spent', over(c('--muted'), c('--panel'), .3), c('--spend'), 15, 8);
  });
});
it.each(['light', 'dark'])('24 colours for categories, the first eight the most different (%s)', name => {
  const c = theme(name), all = SERIES.map(c);
  all.forEach((a, i) => all.slice(i + 1).forEach((b, k) => {
    const j = i + 1 + k, [n, blind] = apart(a, b), what = SERIES[i] + ' and ' + SERIES[j];
    if (j < 8) { expect(n, what).toBeGreaterThanOrEqual(14); expect(blind, what).toBeGreaterThanOrEqual(8); } else expect(n, what).toBeGreaterThanOrEqual(7);
  }));
});
