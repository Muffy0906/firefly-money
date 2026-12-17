/* Components (stage b). Pages can be written as Preact components (.tsx) and handed to the existing renderer as HTML:
   render(<Page/>) returns an Html like html`` does, so paint(), morphing, data-onclick handlers and the escape-by-default
   rule all keep working, and a page moves over on its own. Text is escaped by Preact; Raw() puts in markup that is
   already safe (an html`` result from a helper not yet ported). */
import { type ComponentChild, type VNode, h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { Html, raw } from './html';

const RAW = new Map<number, string>();
let rawN = 0;
export function Raw({ html }: { html: Html | string | null | false | undefined }): VNode | null {
  if (html == null || html === false || html === '') return null;
  const i = ++rawN; RAW.set(i, String(html));
  return h('x-raw', { 'data-i': i }) as unknown as VNode;
}
export function render(v: ComponentChild): Html {
  const out = renderToString(v as VNode).replace(/<x-raw data-i="(\d+)"><\/x-raw>/g, (_, i) => { const s = RAW.get(+i) ?? ''; RAW.delete(+i); return s; });
  return raw(out);
}
