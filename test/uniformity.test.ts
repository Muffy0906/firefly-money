import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('app/assets/money.css', 'utf8');

describe('card inset', () => {
  it('card inset: 24px desktop, 20px phone, 16px on a 320 phone', () => {
    expect(css).toContain(':root { --card-pad: 24px; --card-gap: 20px; }');
    expect(css).toMatch(/@media \(max-width: 900px\) \{ :root \{ --card-pad: 20px; \} \}/);
    expect(css).toMatch(/@media \(max-width: 360px\) \{ :root \{ --card-pad: 16px; \} \}/);
  });
});

describe('edge-to-edge rows inside a card', () => {
  it('keep 16px from the card edge on a phone (12px on a 320 phone), not the old 8px', () => {
    expect(css).toContain('.panel.flush .tbl:not(.feed) :is(th, td):first-child { padding-left: 16px; }');
    expect(css).toContain('.panel.flush .tbl:not(.feed) :is(th, td):is(:last-child, :has(+ .hide-s:last-child)) { padding-right: 16px; }');
    expect(css).toContain('.panel.flush .tbl:not(.feed) :is(th, td):first-child { padding-left: 12px; }');
  });
  it('the bills table keeps Record payment and Edit inside the card at 320px', () => {
    expect(css).toContain('.tbl.bills-tbl td:first-child .chip { white-space: normal; }');
    expect(css).toContain('.tbl.bills-tbl .act .btn { padding-inline: 12px; }');
  });
  it('the swipe hint inside a card is inset like the rows, and the last row adds no bottom padding', () => {
    expect(css).toContain('\n.swipe-hint { margin: 0; padding: 12px 16px; }');
    expect(css).toContain('.panel > .list > .row:last-child { padding-bottom: 0; }');
  });
  it('the activity heatmap card uses a 4px-grid inset', () => {
    expect(css).toContain('.panel.ag-card { padding: 16px; }');
    expect(css).not.toMatch(/\.panel\.ag-card \{ padding: 10px 12px; \}/);
  });
});

describe('small controls', () => {
  it('checkboxes and radios drop the browser margins so they sit on the grid', () => {
    expect(css).toContain(':is(input[type=checkbox], input[type=radio]) { margin: 0; }');
  });
  it('Record payment beside a bill wraps under it in a narrow tile instead of poking past the card padding', () => {
    expect(css).toContain('@container (max-width: 260px) { .bill-end { flex-wrap: wrap; justify-content: flex-start; row-gap: 8px; } }');
    expect(css).toContain('.w[data-w="bills"] .panel-head { margin-bottom: 16px; }');
  });
});

describe('full-screen story', () => {
  it('hides the search button so it cannot sit over the progress bar', () => {
    expect(css).toContain('html.has-story .search-btn { display: none; }');
  });
});
