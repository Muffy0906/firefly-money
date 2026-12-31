/* Your own colours on top of a theme (Settings → Appearance → Colors and glass). Kept per theme in money.themeCustom,
   e.g. { glass: { bg: '#07060f', glow1: '#ff4fd8', blur: 26 } } (Frosted glass takes the same glass fields, but not motion, which is off unless true), and laid on <html> as CSS variables, which beat the
   theme's own. boot.ts runs applyCustom before the first paint. No imports: boot.js bundles this file too. */
const sysDark = () => { try { return matchMedia('(prefers-color-scheme: dark)').matches; } catch (e) { return false; } };
/* Soft comes light (soft), dark (soft-dark) and as whichever your device is in (soft-auto). All three are data-theme="soft" on <html>;
   data-tone="dark" is on while the dark one shows, data-follow while the device decides. */
// The theme you picked
export const currentTheme = () => {
  const d = document.documentElement, t = d.getAttribute('data-theme') || 'auto';
  return t !== 'soft' ? t : d.hasAttribute('data-follow') ? 'soft-auto' : d.getAttribute('data-tone') === 'dark' ? 'soft-dark' : 'soft';
};
// The theme on screen: Soft light or Soft dark where the device decides. Your own colours are kept per theme shown
export const shownAs = (k: string) => k === 'soft-auto' ? sysDark() ? 'soft-dark' : 'soft' : k;
export const shownTheme = () => { const t = currentTheme(); return t !== 'soft-auto' ? t : document.documentElement.getAttribute('data-tone') === 'dark' ? 'soft-dark' : 'soft'; };
export function wearTheme(k: string) {
  const d = document.documentElement;
  if (k === 'auto') d.removeAttribute('data-theme'); else d.setAttribute('data-theme', k.startsWith('soft') ? 'soft' : k);
  if (shownAs(k) === 'soft-dark') d.setAttribute('data-tone', 'dark'); else d.removeAttribute('data-tone');
  d.toggleAttribute('data-follow', k === 'soft-auto');
}
export type Custom = { bg?: string, accent?: string, glow1?: string, glow2?: string, glow3?: string, tint?: string, frost?: number, blur?: number, motion?: boolean, scene?: string };
// What's behind Frosted glass: a soft-focus scene drawn in CSS, or a photo of yours (kept in
// money.bgPhoto, too big to be saved with the settings: features/photosync.ts)
export const SCENES: [string, string][] = [['room', 'Warm room'], ['dunes', 'Desert dusk'], ['garden', 'Morning garden'], ['coast', 'Coast'], ['blossom', 'Blossom'], ['night', 'Night city']];
export const PHOTO_KEY = 'bgPhoto';
function readPhoto() { try { const v = JSON.parse(localStorage.getItem('money.' + PHOTO_KEY) || 'null'); return typeof v === 'string' && v.startsWith('data:image/') ? v : ''; } catch (e) { return ''; } }
export const KEY = 'themeCustom';
const VARS = ['--text', '--ink', '--muted', '--line', '--faint', '--panel', '--good-t', '--alarm-t', '--warn-t', 'color-scheme', '--bg', '--accent', '--on-accent', '--focus', '--glow1', '--glow2', '--glow3', '--glass-base', '--glass-tint', '--glass-blur', '--glass-motion', '--photo'];
export const isHex = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
export function readCustom(): Record<string, Custom> {
  try { const v = JSON.parse(localStorage.getItem('money.' + KEY) || 'null'); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; }
}
// Relative luminance (WCAG) of a #rrggbb colour
export function lum(hex: string) {
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4));
  return .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
}
// Text on an accent-coloured button: whichever of near-black and white reads better
export const onAccent = (hex: string) => (lum(hex) + .05) / .06 > 1.05 / (lum(hex) + .05) ? '#0b0b0c' : '#ffffff';
// (Interstellar isn't here: its page is the live sky, whatever background you pick.)
// Each theme's own text and muted-text colours (test/themevars.test.ts keeps this in step with money.css). They tell whether a
// background you pick leaves them readable, and whether the theme is a light one or a dark one.
export const THEME_INK: Record<string, [string, string, string]> = {
  light: ['#22221f', '#6a665c', ''], dark: ['#ecebe6', '#8f8d85', ''], midnight: ['#e8ecfa', '#8b97bb', '#6d4cf5'], neon: ['#f6f2ff', '#a79bd6', '#ff2e97'], ocean: ['#e2f5f8', '#7ea5ae', '#14b8a6'],
  sunrise: ['#221a14', '#725d4c', '#d33a22'], forest: ['#e7f0e9', '#8aa596', '#6fcf97'], nord: ['#eceff4', '#a3acbd', '#88c0d0'], rose: ['#2a1b20', '#72525b', '#c93e64'], carbon: ['#f3f3f5', '#9b9ba6', '#39ff9f'],
  glass: ['#f5f3ff', '#c4bee3', '#37f5ff'], frosted: ['#1d1915', '#4b4037', '#c9431d'], spatial: ['#f1f4f9', '#d0d8e3', '#9ac6ff'], matte: ['#eceef1', '#b4bac4', '#ff5f00'], sakura: ['#4A2030', '#7A5565', '#A04B67'],
  mint: ['#1D3F2F', '#4F6F5F', '#2F7A57'], lavender: ['#2E2650', '#675F85', '#6A55B5'], peach: ['#4D2A18', '#7D5A47', '#A44E27'], sky: ['#1B3550', '#4F6A85', '#2F6DA6'], butter: ['#33402B', '#5F6B52', '#4E7044'],
  polar: ['#1c2733', '#4a5a6b', '#e4002b'], neumorph: ['#f5f6f8', '#9aa1b2', '#f4694a'], soft: ['#141c27', '#364253', '#364f6a'], 'soft-dark': ['#f2f5fc', '#bbc8e2', '#7db0ff'],
};
const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const hexOf = (c: number[]) => '#' + c.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
// A red (or red-orange) accent: the ring round a focused field takes the text's colour then, since a red ring reads as an error
export const isRed = (hex: string) => { const [r, g, b] = rgb(hex), span = r - Math.min(g, b); return r >= Math.max(g, b) && span > .4 * r && Math.abs(g - b) < .42 * span; };
export const mixHex = (a: string, b: string, t: number) => { const x = rgb(a), y = rgb(b); return hexOf(x.map((v, i) => v + (y[i] - v) * t)); };
export const ratio = (a: string, b: string) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
// The colour nearest `from` (a theme's own ink, or a status colour) that still reaches `min` contrast on `bg`, moving towards black or white
function reach(from: string, bg: string, toward: string, min: number) {
  for (let t = 0; t <= 1.001; t += .02) { const c = mixHex(from, toward, Math.min(1, t)); if (ratio(c, bg) >= min) return c; }
  return toward;
}
/* Text, lines and cards follow the background you pick, so any shade stays readable (WCAG AA, 4.5:1 or better). When the theme's
   own ink already reads on it nothing changes. Otherwise a light or dark ink is worked out from the background itself; if that
   flips the theme from light to dark (or back) the cards flip with it, and data-ink says which way, for the few places CSS
   draws its own light or dark shapes. Cards stay on the readable side of the background, so text on them reads too. */
export function inkFor(theme: string, bg: string) {
  const own = THEME_INK[theme]; if (!own) return null;
  const naturalDark = lum(own[0]) < .18;          // a theme with dark text is a light theme
  if (ratio(own[0], bg) >= 4.5 && ratio(own[1], bg) >= 4.5) return null;
  const darkInk = lum(bg) >= .179, E = darkInk ? '#000000' : '#ffffff', flip = darkInk !== naturalDark;
  const text = reach(bg, bg, E, 12), muted = reach(bg, bg, E, 9);
  return {
    flip, darkInk, text, muted, line: mixHex(bg, E, .2), faint: mixHex(bg, E, .08),
    panel: darkInk ? mixHex(bg, '#ffffff', .55) : mixHex(bg, '#000000', .35),
    accent: reach(own[2] || text, bg, E, 4.5),
    good: reach(darkInk ? '#177a4d' : '#4fd49a', bg, E, 7), alarm: reach(darkInk ? '#b3261e' : '#ff8f80', bg, E, 7), warn: reach(darkInk ? '#8a5a00' : '#f0c96b', bg, E, 7),
  };
}
export function applyCustom(theme?: string) {
  const d = document.documentElement, t = theme ? shownAs(theme) : shownTheme();
  VARS.forEach(v => d.style.removeProperty(v));
  d.removeAttribute('data-scene'); d.removeAttribute('data-ink');
  const c = t === 'auto' ? null : readCustom()[t];
  if (!c) return;
  if (t === 'frosted' && c.scene === 'photo') { const ph = readPhoto(); if (ph) { d.setAttribute('data-scene', 'photo'); d.style.setProperty('--photo', 'url("' + ph + '")'); } }
  else if (t === 'frosted' && SCENES.some(x => x[0] === c.scene) && c.scene !== 'room') d.setAttribute('data-scene', c.scene!);
  if (isHex(c.bg)) {
    d.style.setProperty('--bg', c.bg);
    const k = inkFor(t, c.bg), P = (n: string, v: string) => d.style.setProperty(n, v);
    if (k) {
      if (ratio(THEME_INK[t][2] || k.text, c.bg) < 4.5 || !THEME_INK[t][2]) { P('--accent', k.accent); P('--on-accent', onAccent(k.accent)); }
      P('--text', k.text); P('--muted', k.muted); P('--good-t', k.good); P('--alarm-t', k.alarm); P('--warn-t', k.warn);
      if (k.flip) {
        P('--ink', k.text); P('--line', k.line); P('--faint', k.faint); P('--panel', k.panel); P('color-scheme', k.darkInk ? 'light' : 'dark');
        P('--glass-base', isHex(c.tint) ? c.tint : k.panel); d.setAttribute('data-ink', k.darkInk ? 'dark' : 'light');
        const m = k.darkInk ? '#ffffff' : '#000000';       // the lights behind the glass stay on the readable side of the background too
        P('--glow1', mixHex(c.bg, m, k.darkInk ? .5 : .3)); P('--glow2', mixHex(c.bg, m, k.darkInk ? .25 : .12)); P('--glow3', mixHex(c.bg, m, k.darkInk ? .7 : .45));
      }
    }
  }
  if (isHex(c.accent)) { d.style.setProperty('--accent', c.accent); d.style.setProperty('--on-accent', onAccent(c.accent)); d.style.setProperty('--focus', isRed(c.accent) ? 'var(--text)' : 'var(--accent)'); }
  if (t !== 'glass' && t !== 'frosted' && t !== 'spatial' && t !== 'matte' && t !== 'polar') return;
  (['glow1', 'glow2', 'glow3'] as const).forEach(k => { if (isHex(c[k])) d.style.setProperty('--' + k, c[k]); });
  if (isHex(c.tint)) d.style.setProperty('--glass-base', c.tint);
  if (typeof c.frost === 'number') d.style.setProperty('--glass-tint', Math.max(0, Math.min(95, c.frost)) + '%');
  if (typeof c.blur === 'number') d.style.setProperty('--glass-blur', Math.max(0, Math.min(60, c.blur)) + 'px');
  if (t === 'glass' && c.motion === true) d.style.setProperty('--glass-motion', 'running');     // the light stays still unless you turn it on
}

// Look: text size and corner roundness, scaled through --ts and --rs (money.css). Device-only, kept in money.textSize / money.corners.
export const TEXT_SIZES: [string, string, number][] = [['s', 'Small', .93], ['m', 'Default', 1], ['l', 'Large', 1.12], ['xl', 'Larger', 1.25]];
export const CORNERS: [string, string, number][] = [['sharp', 'Square', .35], ['m', 'Default', 1], ['round', 'Round', 1.5]];
function stored(k: string) { try { return JSON.parse(localStorage.getItem('money.' + k) || 'null'); } catch (e) { return null; } }
export function applyLook() {
  const d = document.documentElement.style;
  const ts = TEXT_SIZES.find(x => x[0] === stored('textSize')), rs = CORNERS.find(x => x[0] === stored('corners'));
  if (ts && ts[2] !== 1) d.setProperty('--ts', String(ts[2])); else d.removeProperty('--ts');
  const r = document.documentElement.classList, pos = stored('sidePos');
  SIDE_POS.forEach(x => r.toggle('side-' + x[0], x[0] === pos && pos !== 'left'));
  // A folded sidebar is a column of icons; a top or bottom bar never wears it, and it comes back with a side menu
  const mini = stored('focus') === true ? stored('focusSide') !== false : stored('sideMini') === true;
  r.toggle('side-mini', mini && !menuIsBar());
  if (rs && rs[2] !== 1) d.setProperty('--rs', String(rs[2])); else d.removeProperty('--rs');
}
export const menuIsBar = () => ['side-top', 'side-bottom'].some(c => document.documentElement.classList.contains(c));
export const SIDE_POS: [string, string][] = [['left', 'Left side'], ['right', 'Right side'], ['top', 'Top'], ['bottom', 'Bottom']];
// Switch themes by the time of day: { on, day, night, from: 'HH:MM' night starts, to: 'HH:MM' day starts }. Never touches the theme you saved.
export type AutoTheme = { on?: boolean, day?: string, night?: string, from?: string, to?: string };
export const AUTO_DEFAULT = { day: 'light', night: 'dark', from: '19:00', to: '07:00' };
const mins = (v: unknown, d: string) => { const m = /^(\d{1,2}):(\d{2})$/.exec(typeof v === 'string' ? v : d) || /^(\d{1,2}):(\d{2})$/.exec(d)!; return (+m[1]) * 60 + (+m[2]); };
export function autoThemeNow(d = new Date()): string | null {
  const a = stored('autoTheme') as AutoTheme | null;
  if (!a || a.on !== true) return null;
  const now = d.getHours() * 60 + d.getMinutes(), from = mins(a.from, AUTO_DEFAULT.from), to = mins(a.to, AUTO_DEFAULT.to);
  const night = from === to ? false : from > to ? now >= from || now < to : now >= from && now < to;
  return (night ? a.night : a.day) || (night ? AUTO_DEFAULT.night : AUTO_DEFAULT.day);
}
