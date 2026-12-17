import { describe, expect, it, vi } from 'vitest';
import { html } from '../app/src/core/html';
import { Raw, render } from '../app/src/core/view';

const data = vi.hoisted(() => ({ u: null as unknown }));
vi.mock('../app/src/features/unusual', async orig => ({ ...(await orig<object>()), loadUnusual: async () => data.u }));

// Same markup, ignoring whitespace between elements
const norm = (s: unknown) => { const d = document.createElement('div'); d.innerHTML = String(s); const w = document.createTreeWalker(d, NodeFilter.SHOW_TEXT);
  const drop: Node[] = []; while (w.nextNode()) if (!w.currentNode.textContent!.trim()) drop.push(w.currentNode); drop.forEach(n => n.parentNode!.removeChild(n)); return d.innerHTML; };

describe('render()', () => {
  it('escapes text and attributes', () => {
    expect(String(render(<a title={'"x"'}>{'<b>&'}</a>))).toBe('<a title="&quot;x&quot;">&lt;b>&amp;</a>');
  });
  it('puts Raw markup in unescaped, without a wrapper', () => {
    expect(String(render(<p>a<Raw html={html`<i>${'<'}</i>`} />b</p>))).toBe('<p>a<i>&lt;</i>b</p>');
  });
  it('Raw of nothing renders nothing', () => { expect(String(render(<p><Raw html={null} /></p>))).toBe('<p></p>'); });
});

describe('Unusual page as components', () => {
  const charge = (id: string, payee: string) => ({ id, date: '2026-10-17', key: payee, payee, payeeId: '', cat: 'Dining', amount: 42.5 });
  const mover = (payee: string, payeeId: string) => ({ payee, payeeId, base: 10, now: 25, delta: 15 });
  const cases = {
    full: { flags: [{ kind: 'spike', why: 'about 4× usual', typical: 10, charge: charge('7', `O'Brien "Pub" <b>`) }, { kind: 'duplicate', why: 'twice today', typical: 5, charge: charge('8', 'Cafe') }],
      risers: [mover('Grocer', '3')], fallers: [mover('Gas & Co', '')], fresh: [mover('Bakery', '9')] },
    empty: { flags: [], risers: [], fallers: [], fresh: [] },
    some: { flags: [], risers: [mover('Grocer', '3')], fallers: [], fresh: [] },
  };
  for (const [name, u] of Object.entries(cases)) it(`matches the old markup: ${name}`, async () => {
    data.u = u;
    const { VIEWS } = await import('../app/src/core/router');
    const { oldView } = await import('./fixtures/unusual-old');
    await import('../app/src/pages/unusual');
    let a = '', b = '';
    await oldView({}, h => { a = String(h); }); await VIEWS.unusual({} as never, h => { b = String(h); });
    expect(norm(b)).toBe(norm(a)); expect(a).not.toBe('');
  });
});
