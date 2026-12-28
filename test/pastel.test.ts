import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { THEMES, GROUPS } from '../app/src/core/themepick';
import { activityDays, activityPanel } from '../app/src/features/charts';

const css = readFileSync('app/assets/money.css', 'utf8');
const lum = (h: string) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  return .2126 * r + .7152 * g + .0722 * b;
};
const ratio = (a: string, b: string) => (Math.max(lum(a), lum(b)) + .05) / (Math.min(lum(a), lum(b)) + .05);
const PASTEL = ['sakura', 'mint', 'lavender', 'peach', 'sky', 'butter'];
const block = (k: string) => { const at = css.indexOf('html[data-theme="' + k + '"] { --bg: #'); return css.slice(at, css.indexOf('}', at)); };
const v = (b: string, name: string) => new RegExp('--' + name + ': (#[0-9a-f]{6})', 'i').exec(b)![1].toLowerCase();

const groupOf = (name: string) => GROUPS.find(g => g[0] === name)![1];

describe('Pastel themes', () => {
  it('has 24 themes plus Auto, and Soft’s dark and Auto, each in one group of the switcher', () => {
    expect(THEMES).toHaveLength(27);
    const all = GROUPS.flatMap(g => g[1]);
    expect(all).toHaveLength(THEMES.length);
    expect(new Set(all)).toEqual(new Set(THEMES.map(t => t[0])));
    expect(groupOf('Pastel')).toEqual(expect.arrayContaining(PASTEL));
  });
  it('uses the agreed page, card and accent colours', () => {
    const want: Record<string, string[]> = { sakura: ['#fff5f7', '#a04b67'], mint: ['#f2fbf6', '#2f7a57'], lavender: ['#f6f3fd', '#6a55b5'], peach: ['#fff6ef', '#a44e27'], sky: ['#f1f7fd', '#2f6da6'], butter: ['#fbfaee', '#4e7044'] };
    for (const k of PASTEL) {
      const b = block(k);
      expect(v(b, 'bg')).toBe(want[k][0]);
      expect(v(b, 'panel')).toBe('#ffffff');
      expect(v(b, 'accent')).toBe(want[k][1]);
    }
  });
  it('keeps text, buttons and amounts at 4.5:1 on the page, the cards and the tinted rows', () => {
    for (const k of PASTEL) {
      const b = block(k), bg = v(b, 'bg'), faint = v(b, 'faint');
      for (const surface of [bg, '#ffffff', faint]) {
        for (const c of ['text', 'muted', 'accent', 'good-t', 'alarm-t', 'warn-t']) expect(ratio(v(b, c), surface), k + ' ' + c + ' on ' + surface).toBeGreaterThanOrEqual(4.5);
      }
      expect(ratio(v(b, 'on-accent'), v(b, 'accent')), k + ' button label').toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('Spatial glass theme', () => {
  const b = block('spatial');
  it('is in the Glass group with a swatch', () => {
    expect(groupOf('Glass')).toContain('spatial');
    expect(THEMES.find(t => t[0] === 'spatial')![2]).toContain('#9ac6ff');
  });
  it('keeps text, muted text and the accent at 4.5:1 on the page and on the brightest card glass', () => {
    for (const surface of [v(b, 'bg'), '#444e5c']) {
      for (const c of ['text', 'muted', 'accent', 'good-t', 'alarm-t', 'warn-t']) expect(ratio(v(b, c), surface), c + ' on ' + surface).toBeGreaterThanOrEqual(4.5);
    }
    expect(ratio(v(b, 'on-accent'), v(b, 'accent'))).toBeGreaterThanOrEqual(4.5);
  });
  it('uses 30px corners, glass cards, a floating tab bar and a backdrop drawn in CSS only', () => {
    expect(b).toContain('--radius: calc(20px * var(--rs))');
    expect(css).toMatch(/html\[data-theme="spatial"\] body::after \{[^}]*radial-gradient/);
    expect(css).not.toMatch(/html\[data-theme="spatial"\][^{]*\{[^}]*url\(/);
    expect(css).toMatch(/html\[data-theme="spatial"\] \.tabbar \{[^}]*background/);
    expect(css).toMatch(/html\[data-theme="spatial"\] :is\(\.panel[^{]*\{[^}]*border-radius: calc\(20px \* var\(--rs\)\)/);
  });
});

describe('Matte glass theme', () => {
  const b = block('matte');
  it('is in the Glass group with a Storm Grey, Matte Black and Safety Orange swatch', () => {
    expect(groupOf('Glass')).toContain('matte');
    const sw = THEMES.find(t => t[0] === 'matte')![2];
    for (const c of ['#3a3f47', '#14151a', '#ff5f00']) expect(sw).toContain(c);
    expect(v(b, 'accent')).toBe('#ff5f00');
  });
  it('keeps text, muted text and the orange accent at 4.5:1 on the page and on the card glass', () => {
    const card = (bg: string) => { const a = .62, base = [14, 15, 17], px = [1, 3, 5].map(i => parseInt(bg.slice(i, i + 2), 16)); return '#' + px.map((x, i) => Math.round(base[i] * a + x * (1 - a)).toString(16).padStart(2, '0')).join(''); };
    for (const surface of [v(b, 'bg'), '#2a2d33', card('#2a2d33')]) {
      for (const c of ['text', 'muted', 'accent', 'good', 'alarm', 'warn']) expect(ratio(v(b, c), surface), c + ' on ' + surface).toBeGreaterThanOrEqual(4.5);
    }
    expect(ratio(v(b, 'on-accent'), v(b, 'accent'))).toBeGreaterThanOrEqual(4.5);
  });
  it('is matte: glass-lift cards, modest blur, CSS-only backdrop, no blur under cards', () => {
    expect(css).toMatch(/html\[data-theme="matte"\] :is\(\.panel[^{]*\{[^}]*var\(--glass-lift\)/);
    expect(css).toMatch(/html\[data-theme="matte"\] body::after \{[^}]*radial-gradient/);
    expect(css).not.toMatch(/html\[data-theme="matte"\][^{]*\{[^}]*url\(/);
    expect(css).toMatch(/html\[data-theme="matte"\] \.tabbar \{[^}]*background/);
    expect(css).toMatch(/\[data-theme="matte"\]\) :is\(\.panel[^{]*\{ -webkit-backdrop-filter: none/);
  });
});

describe('Polar glass theme', () => {
  const b = block('polar');
  it('is in the Glass group with a Polar White, Glacier Blue and Racing Red swatch', () => {
    expect(groupOf('Glass')).toContain('polar');
    const sw = THEMES.find(t => t[0] === 'polar')![2];
    for (const c of ['#f5f8fb', '#b3d3e8', '#e4002b']) expect(sw).toContain(c);
    expect(v(b, 'accent')).toBe('#e4002b');
  });
  it('keeps text, amounts and the red accent at 4.5:1 on the page and the cards', () => {
    for (const surface of [v(b, 'bg'), '#ffffff']) {
      for (const c of ['text', 'muted', 'accent', 'good-t', 'alarm-t', 'warn-t']) expect(ratio(v(b, c), surface), c + ' on ' + surface).toBeGreaterThanOrEqual(4.5);
    }
    expect(ratio(v(b, 'text'), v(b, 'faint'))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(v(b, 'on-accent'), v(b, 'accent'))).toBeGreaterThanOrEqual(4.5);
  });
  it('has frosted blue cards, a CSS-only backdrop, and no blur under cards', () => {
    expect(css).toMatch(/html\[data-theme="polar"\] body::after \{[^}]*radial-gradient/);
    expect(css).not.toMatch(/html\[data-theme="polar"\][^{]*\{[^}]*url\(/);
    expect(css).toMatch(/html\[data-theme="polar"\] \.tabbar \{[^}]*background/);
    expect(css).toMatch(/html\[data-theme="polar"\] :is\(\.panel[^{]*\{ -webkit-backdrop-filter: none/);
  });
});

describe('Activity grid', () => {
  const buys = [['2026-11-01', 5], ['2026-11-02', 10], ['2026-11-03', 20], ['2026-11-04', 40], ['2026-11-04', 40], ['2026-11-06', 400]].map(([date, amount]) => ({ date: date as string, amount: amount as number }));
  it('adds up each day and ranks the days with spending in four levels', () => {
    const days = activityDays(buys, '2026-11-01', '2026-11-30', '2026-11-07');
    expect(days).toHaveLength(7);
    expect(days.map(d => d.level)).toEqual([1, 2, 3, 4, 0, 4, 0].map((l, i) => i === 3 ? 4 : l).map((l, i) => days[i].v ? Math.max(l, 1) : 0));
    expect(days[3]).toMatchObject({ v: 80, n: 2 });
    expect(days[4].level).toBe(0);
    expect(Math.max(...days.map(d => d.level))).toBe(4);
  });
  it('stops at today and at 53 weeks', () => {
    const days = activityDays([], '2024-01-01', '2026-12-31', '2026-11-07');
    expect(days).toHaveLength(53 * 7);
    expect(days[days.length - 1].iso).toBe('2026-11-07');
    expect(activityDays(buys, '2027-01-01', '2027-02-01', '2026-11-07')).toEqual([]);
  });
  it('draws weeks as columns with a table and a summary for screen readers, and nothing without data', () => {
    expect(String(activityPanel([], '2026-11-01', '2026-11-30'))).toBe('');
    const h = String(activityPanel(buys, '2026-11-01', '2026-11-30'));
    expect(h).toContain('role="img"');
    expect(h).toContain('class="sr-only"');
    expect(h).toContain('data-tip="');
    expect(css).toMatch(/\.ag-grid \{[^}]*grid-auto-flow: column[^}]*repeat\(7, auto\)/);
    expect(css).toMatch(/\.ag-grid \{[^}]*grid-auto-columns: var\(--agm\)/);
    expect(css).toMatch(/\.ag-wrap \{[^}]*margin-right: auto/);
    expect(css).toMatch(/\.ag-scroll \{[^}]*display: flex; flex-direction: row-reverse; overflow-x: auto/);
  });
  it('shows levels in every theme from the theme’s own colours', () => {
    for (const l of ['l1', 'l2', 'l3', 'l4']) expect(css).toContain('.ag-c.' + l);
    expect(css).toContain('html { --ag: var(--accent); }');
    for (const k of PASTEL) expect(block(k)).toContain('--ag:');
  });
});

describe('Neumorphic coral theme', () => {
  const b = block('neumorph');
  it('is a dark accent with raised and pressed surfaces and a coral gradient', () => {
    expect(groupOf('Bold')).toContain('neumorph');
    expect(v(b, 'accent')).toBe('#f4694a');
    expect(css).toMatch(/html\[data-theme="neumorph"\] \.track \{[^}]*--n-in/);
  });
  it('keeps text, muted text and coral at 4.5:1 on the page and cards', () => {
    for (const surface of [v(b, 'bg'), v(b, 'panel')]) for (const c of ['text', 'muted', 'accent', 'good-t', 'alarm-t', 'warn-t']) expect(ratio(v(b, c), surface), c).toBeGreaterThanOrEqual(4.5);
    expect(ratio(v(b, 'on-accent'), v(b, 'accent'))).toBeGreaterThanOrEqual(4.5);
  });
});
