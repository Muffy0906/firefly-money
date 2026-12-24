import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fromUnits, leftOver, shareTax, toUnits } from '../app/src/features/splitmath';
import { problemRows, problemText, deviceRows, type Problem } from '../app/src/pages/setserver';

describe('split sums', () => {
  it('works in whole cents', () => {
    expect(toUnits('53.02', 2)).toBe(5302); expect(toUnits('', 2)).toBe(0); expect(toUnits('1200', 0)).toBe(1200); expect(fromUnits(2143, 2)).toBe('21.43');
    expect(leftOver('53.02', ['31.59'], 2)).toBe(2143); expect(leftOver('0.3', ['0.1', '0.2'], 2)).toBe(0); expect(leftOver('5', ['6'], 2)).toBe(-100);
  });
  it('shares tax by what was taxed, to the cent', () => {
    expect(shareTax(192, [420, 1985])).toEqual([34, 158]);      // 31.25 of food with 4.20 of it taxed, 19.85 of other things
    expect(shareTax(10, [1, 1, 1])).toEqual([4, 3, 3]); expect(shareTax(5, [0, 100, 0])).toEqual([0, 5, 0]); expect(shareTax(5, [0, 0])).toEqual([0, 0]);
    for (let n = 1; n < 60; n++) expect(shareTax(n, [333, 0, 1234, 77]).reduce((a, b) => a + b, 0)).toBe(n);
  });
});

describe('the split form', () => {
  const inp = (sel: string) => document.querySelector<HTMLInputElement>(sel)!, amt = (i: number) => inp(`.split[data-i="${i}"] [data-k="amount"]`);
  const type = (e: HTMLInputElement, v: string, i = -1) => { e.value = v; App.splitCalc(i); };
  const left = () => document.getElementById('splitLeft')!.textContent;
  let App: any, S: any;
  beforeEach(async () => {
    document.body.innerHTML = '<div id="scrim"></div><aside id="drawer"><h2 id="drawerTitle"></h2><div id="drawerBody"></div><footer id="drawerFoot"></footer></aside><div id="toast"></div><div id="view"></div><div id="app"></div>';
    window.matchMedia ||= (() => ({ matches: false, addEventListener() {} })) as any; Element.prototype.scrollIntoView ||= () => {};
    ({ App, S } = await import('../app/src/core/base') as any);
    S.lists = { own: [{ id: '1', name: 'Card', type: 'asset', currency: 'USD', active: true }], byId: { 1: { id: '1', currency: 'USD' } }, expense: [], revenue: [], budgets: [], bills: [], categories: [], tags: [], currencies: [], foreign: [] };
    const { newTx } = await import('../app/src/features/txform');
    newTx({ account: '1', description: 'Corner Market', amount: '53.02', counter: 'Corner Market' });
    App.addSplit();
  });
  afterEach(() => { S.form = null; S.lists = null; });
  it('keeps the charge as the total and gives the new part what is left', () => {
    expect(inp('#f-total').value).toBe('53.02'); expect(S.form.title).toBe('Corner Market'); expect(S.form.splits[1]).toMatchObject({ description: 'Corner Market', counter: 'Corner Market', amount: '' });
    type(amt(0), '31.59', 0); expect(amt(1).value).toBe('21.43'); expect(left()).toBe('Adds up');
    type(amt(1), '10', 1); expect(left()).toBe('$11.43 left to assign');
    type(amt(0), '47', 0); expect(amt(1).value).toBe('10'); expect(left()).toBe('$3.98 over the total');      // typed by hand: left alone
  });
  it('gives a third part the rest', () => {
    type(amt(0), '20', 0); type(amt(1), '20', 1); App.addSplit(); expect(amt(2).value).toBe('13.02');
    type(amt(1), '22', 1); expect(amt(2).value).toBe('11.02');
  });
  it('adds the tax to the parts it was paid on', () => {
    type(amt(0), '31.25', 0); type(amt(1), '19.85', 1); type(inp('[data-tax="0"]'), '4.20');
    expect(document.getElementById('taxText')!.textContent).toBe('$1.92 tax on $24.05 is 7.98%');
    App.splitTax(); expect([amt(0).value, amt(1).value, left()]).toEqual(['31.59', '21.43', 'Adds up']);
  });
  it('puts the whole charge back when the other part is removed', () => {
    type(amt(0), '31.59', 0); App.removeSplit(1);
    expect(amt(0).value).toBe('53.02'); expect(document.getElementById('f-total')).toBeNull();
  });
});

describe('Settings from the Money server', () => {
  const p = (o: Partial<Problem>): Problem => ({ t: 0, method: 'GET', path: '/api/v1/accounts', status: 502, ms: 4200, why: '', n: 1, ...o });
  it('says what went wrong in plain words', () => {
    expect(problemText(p({ why: 'Firefly: ECONNREFUSED' }))).toBe('Couldn’t connect to Firefly III (ECONNREFUSED)'); expect(problemText(p({ why: 'Firefly: no answer in 60 s' }))).toBe('Firefly III gave no answer in 60 s');
    expect(problemText(p({ status: 500 }))).toBe('Firefly III had an error (500)'); expect(problemText(p({ status: 422 }))).toBe('The request was refused (422)'); expect(problemText(p({ status: 0, why: 'x' }))).toBe('No answer after 4.2 s');
    expect(problemText(p({ status: 401, why: 'wrong password from 1.2.3.4' }))).toBe('Wrong password from 1.2.3.4');
  });
  it('escapes what the server says, and never offers to sign out this device', () => {
    expect(String(problemRows({ since: 0, slow: [], problems: [p({ why: '<img src=x>' })] }))).not.toContain('<img');
    const h = String(deviceRows([{ id: 'a', name: 'Mac', first: 1, seen: 1, current: true }, { id: 'b', name: 'iPhone', first: 1, seen: 1, current: false }]));
    expect(h.match(/deviceOut/g)).toHaveLength(1); expect(h).toContain('data-id="b"');
  });
});
