/* One shape for every upright chart bar: flat on the baseline, both corners of the far end rounded alike (6px on screen,
   less on a bar too small for it). A <rect> can't do that: it rounds all four corners, and its two radii are cut down
   separately, which turns a short bar into an oval. So bars are <path class="bar">, keeping x, y, width and height (which
   a path doesn't draw from) for morph.ts to move and for the shape to be worked out again from. */
import { raw } from './html';

export const BAR_R = 6;
// sx, sy: how much the drawing is magnified across and down (features/chartfit.ts)
export function barD(x: number, y: number, w: number, h: number, down = false, sx = 1, sy = 1) {
  const k = Math.max(0, Math.min(BAR_R, w * sx / 2, h * sy)), rx = +(k / sx).toFixed(2), ry = +(k / sy).toFixed(2);
  const n = (v: number) => +v.toFixed(2), side = n(h - ry), top = n(w - 2 * rx);
  return down ? `M${n(x)} ${n(y)}h${n(w)}v${side}a${rx} ${ry} 0 0 1 ${-rx} ${ry}h${-top}a${rx} ${ry} 0 0 1 ${-rx} ${-ry}z`
    : `M${n(x)} ${n(y + h)}v${-side}a${rx} ${ry} 0 0 1 ${rx} ${-ry}h${top}a${rx} ${ry} 0 0 1 ${rx} ${ry}v${side}z`;
}
// The attributes of one bar (numbers only, so nothing to escape); down: it hangs below the baseline
export const barAttrs = (x: number, y: number, w: number, h: number, down = false) =>
  raw(`x="${+x.toFixed(1)}" y="${+y.toFixed(1)}" width="${+w.toFixed(1)}" height="${+h.toFixed(1)}"${down ? ' data-down=""' : ''} d="${barD(x, y, w, h, down)}"`);
// Draws a bar again from its box, with its corners true at the size the chart shows
export function shapeBar(bar: Element) {
  const svg = (bar as SVGElement).ownerSVGElement, at = (a: string) => +(bar.getAttribute(a) || 0);
  const by = (p: string) => parseFloat(svg?.style.getPropertyValue(p) || '') || 1;
  const d = barD(at('x'), at('y'), at('width'), at('height'), bar.hasAttribute('data-down'), by('--sx'), by('--sy'));
  if (bar.getAttribute('d') !== d) bar.setAttribute('d', d);
}
export const shapeBars = (root: Element) => root.querySelectorAll('path.bar[width]').forEach(shapeBar);
