/* ---------- Color picker in the theme's colours ----------
   A color box would open the system's own window. With a mouse this pop-up opens instead: a field of shades, a hue
   slider and the hex code. The box keeps its value and fires input and change as before. A phone keeps its own picker. */
let shown: { input: HTMLInputElement, box: HTMLElement, was: string } | null = null;

type Hsv = [number, number, number];
export function hexToHsv(hex: string): Hsv {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, max ? d / max : 0, max];
}
export function hsvToHex([h, s, v]: Hsv) {
  return '#' + [5, 3, 1].map(n => { const k = (n + h / 60) % 6; return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))).toString(16).padStart(2, '0'); }).join('');
}

function close() {
  if (!shown) return;
  const { input, box, was } = shown; shown = null;
  box.remove();
  if (input.value !== was) input.dispatchEvent(new Event('change', { bubbles: true }));
}
function show(input: HTMLInputElement) {
  close();
  let hsv = hexToHsv(input.value);
  const box = document.createElement('div');
  box.className = 'colorpop'; box.popover = 'manual';
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', input.getAttribute('aria-label') || 'Color');
  const field = document.createElement('div'), dot = document.createElement('i'), hue = document.createElement('input'), hex = document.createElement('input');
  field.className = 'cp-field'; field.tabIndex = 0; field.setAttribute('aria-label', 'Shade'); field.append(dot);
  hue.type = 'range'; hue.className = 'cp-hue'; hue.max = '359'; hue.setAttribute('aria-label', 'Hue');
  hex.type = 'text'; hex.maxLength = 7; hex.spellcheck = false; hex.setAttribute('aria-label', 'Hex code');
  box.append(field, hue, hex);
  const draw = () => {
    field.style.setProperty('--hue', hsvToHex([hsv[0], 1, 1]));
    dot.style.left = hsv[1] * 100 + '%'; dot.style.top = (1 - hsv[2]) * 100 + '%'; dot.style.background = hsvToHex(hsv);
    hue.value = String(Math.round(hsv[0]));
    if (document.activeElement !== hex) hex.value = input.value;
  };
  const set = (next: Hsv, value = hsvToHex(next)) => { hsv = next; input.value = value; draw(); input.dispatchEvent(new Event('input', { bubbles: true })); };
  const at = (e: PointerEvent) => {
    const r = field.getBoundingClientRect(), to = (n: number) => Math.max(0, Math.min(1, n));
    set([hsv[0], to((e.clientX - r.left) / r.width), 1 - to((e.clientY - r.top) / r.height)]);
  };
  field.addEventListener('pointerdown', e => { field.setPointerCapture?.(e.pointerId); at(e); });
  field.addEventListener('pointermove', e => { if (e.buttons) at(e); });
  field.addEventListener('keydown', e => {
    const [dx, dy] = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, number[]>)[e.key] ?? [0, 0];
    if (!dx && !dy) return;
    e.preventDefault();
    set([hsv[0], Math.max(0, Math.min(1, hsv[1] + dx * .02)), Math.max(0, Math.min(1, hsv[2] + dy * .02))]);
  });
  hue.addEventListener('input', e => { e.stopPropagation(); set([Number(hue.value), hsv[1], hsv[2]]); });
  hex.addEventListener('input', e => {
    e.stopPropagation();
    const value = '#' + hex.value.replace('#', '').toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(value)) set(hexToHsv(value), value);
  });
  (input.closest('dialog') || document.body).append(box);
  shown = { input, box, was: input.value };
  draw();
  box.showPopover?.();
  const r = input.getBoundingClientRect(), h = box.offsetHeight;
  box.style.left = Math.max(8, Math.min(innerWidth - box.offsetWidth - 8, r.left)) + 'px';
  box.style.top = Math.max(8, r.bottom + 6 + h > innerHeight ? r.top - h - 6 : r.bottom + 6) + 'px';
}

document.addEventListener('click', e => {
  const t = e.target as HTMLElement;
  if (t instanceof HTMLInputElement && t.type === 'color' && !('ontouchstart' in window)) {
    e.preventDefault();
    if (shown?.input === t) close(); else show(t);
  } else if (shown && !shown.box.contains(t)) close();
}, true);
// Before anything else hears it: Esc closes the picker and not what it opened from
window.addEventListener('keydown', e => { if (e.key === 'Escape' && shown) { e.preventDefault(); e.stopImmediatePropagation(); close(); } }, true);
window.addEventListener('scroll', e => { if (shown && !shown.box.contains(e.target as Node)) close(); }, true);
window.addEventListener('hashchange', close);
