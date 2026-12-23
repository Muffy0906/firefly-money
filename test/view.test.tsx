import { describe, expect, it } from 'vitest';
import { html } from '../app/src/core/html';
import { Raw, render } from '../app/src/core/view';

describe('render()', () => {
  it('escapes text and attributes', () => {
    expect(String(render(<a title={'"x"'}>{'<b>&'}</a>))).toBe('<a title="&quot;x&quot;">&lt;b>&amp;</a>');
  });
  it('puts Raw markup in unescaped, without a wrapper', () => {
    expect(String(render(<p>a<Raw html={html`<i>${'<'}</i>`} />b</p>))).toBe('<p>a<i>&lt;</i>b</p>');
  });
  it('Raw of nothing renders nothing', () => { expect(String(render(<p><Raw html={null} /></p>))).toBe('<p></p>'); });
});
