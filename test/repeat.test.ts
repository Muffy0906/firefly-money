// Three things done from where you are: a piggy bank on a new transfer, a transaction made to repeat, a tag renamed.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { App, S } from '../app/src/core/base';
import { nextMonthly } from '../app/src/features/recurring';
import { $, drawer, fill, freshApp, on, open, startApp, stopApp, text, until, view, writes } from './support/app';

beforeAll(startApp);
beforeEach(freshApp);
afterAll(stopApp);

const last = () => writes().at(-1)!;
const piggySelect = () => drawer().querySelector<HTMLSelectElement>('[data-k=piggy]');

describe('piggy bank on a new transfer', () => {
  it('offers the piggy banks on either account and sends the one picked', async () => {
    await open('transactions'); await App.newTxWith({ type: 'transfer', account: '1' });
    fill({ 'f-dst': '2' }); App.txPiggy(); await until(() => piggySelect(), 'picker');
    // (the summer trip is linked to both, so Firefly would leave it alone)
    expect([...piggySelect()!.options].map(o => o.textContent)).toEqual(['None', 'Emergency fund · adds to it', 'College fund · takes from it']);
    piggySelect()!.value = '1';
    drawer().querySelector<HTMLInputElement>('[data-k=description]')!.value = 'Set aside'; drawer().querySelector<HTMLInputElement>('[data-k=amount]')!.value = '25';
    await App.saveTx($<HTMLFormElement>('txForm')); await until(() => writes('/transactions').length, 'saved');
    expect(last().body.transactions[0]).toMatchObject({ type: 'transfer', piggy_bank_id: '1' });
  });
  it('is not offered for an expense', async () => {
    await open('transactions'); await App.newTx();
    expect(piggySelect()).toBeNull();
  });
});

describe('make this repeat', () => {
  it('counts on by months until the date is ahead', () => {
    expect(nextMonthly('2027-01-31', '2027-01-31')).toBe('2027-02-28');
    expect(nextMonthly('2026-06-05', '2026-10-20')).toBe('2026-11-05');
  });
  it('opens a recurring transaction filled in from the one on screen, with its tags', async () => {
    await open('transactions?type=withdrawal');
    const id = view().querySelector<HTMLElement>('tr[data-gid]')!.dataset.gid!, g = S.txMeta[id].g, s = g.splits[0];
    await App.repeatTx(id);
    expect($('rc-title').value).toBe(s.description);
    expect(Number($('rc-amount').value)).toBe(Math.abs(s.native));
    expect($('rc-main').value).toBe(s.source_id);
    expect($('rc-counter').value).toBe(s.destination_name);
    expect($('rc-first').value > '2026-10-20').toBe(true);
    on('POST /recurrences', () => ({ data: { id: '1' } }));
    await App.saveRecur();
    expect(last()).toMatchObject({ method: 'POST', path: '/recurrences', body: { type: 'withdrawal', title: s.description, transactions: [{ source_id: s.source_id }] } });
  });
});

describe('editing a tag', () => {
  it('renames it and keeps its description', async () => {
    on('GET /tags', () => ({ data: [{ id: '7', type: 'tags', attributes: { tag: 'Trip', description: 'Away' } }], meta: { pagination: { total_pages: 1 } } }));
    on('PUT /tags/7', () => ({ data: { id: '7' } }));
    await open('categories'); await App.tagForm('7');
    expect($('tg-about').value).toBe('Away');
    fill({ 'tg-name': 'Holiday' }); await App.saveTag();
    expect(last()).toMatchObject({ method: 'PUT', path: '/tags/7' }); expect(last().body).toEqual({ tag: 'Holiday' });
  });
  it('leaves the name of a tag the app relies on', async () => {
    await open('categories'); await App.tagForm('Refund');
    expect($('tg-name').readOnly).toBe(true); expect(text(drawer())).toContain('its name stays');
    await App.saveTag(); expect(writes('/tags/Refund')).toEqual([]);
  });
});
