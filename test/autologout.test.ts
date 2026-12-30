// @vitest-environment jsdom
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { $, NOW, freshApp, open, sent, startApp, stopApp, text, until, view } from './support/app';
import { checkIdle, noteActive } from '../app/src/core/autologout';
import { App } from '../app/src/core/base';
import { LS } from '../app/src/core/helpers';

const later = (minutes: number) => vi.setSystemTime(+NOW + minutes * 60000);
const signOuts = () => sent.filter(x => x.method === 'DELETE' && x.path === '/api/money-session').length;
const move = () => document.dispatchEvent(new Event('pointerdown', { bubbles: true }));

describe('signing out automatically', () => {
  beforeAll(startApp);
  afterAll(stopApp);
  beforeEach(freshApp);

  it('is off until chosen in Settings', async () => {
    await open('settings?s=devices');
    await until(() => view().querySelector('select[aria-label="Sign out automatically"]'), 'the row');
    const s = view().querySelector<HTMLSelectElement>('select[aria-label="Sign out automatically"]')!;
    expect(s.value).toBe('0');
    later(600); expect(checkIdle()).toBe(false);
    expect(s.getAttribute('data-onchange')).toBe('App.setAutoOut(this.value)');
    App.setAutoOut('15');
    expect(LS.get('autoOut')).toBe(15);
    expect($('app').hidden).toBe(false);      // counting starts now
  });
  it('signs out once the time is up, and input before then restarts it', () => {
    LS.set('autoOut', 15); noteActive();
    later(10); move();
    later(20); expect(checkIdle()).toBe(false);
    later(25);
    expect(checkIdle()).toBe(true);
    expect($('login').hidden).toBe(false);
    expect($('app').hidden).toBe(true);
    expect(text($('loginErr'))).toContain('wasn’t used');
    expect(signOuts()).toBe(1);
  });
  it('does not let the first touch after a long sleep restart the time', () => {
    LS.set('autoOut', 5); noteActive();
    later(60); move();
    expect($('login').hidden).toBe(false);
  });
});
