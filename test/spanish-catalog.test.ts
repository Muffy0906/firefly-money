import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import es from '../app/src/locales/es.json';
import de from '../app/src/locales/de.json';
import it_ from '../app/src/locales/it.json';

const CATALOG = es as Record<string, string>;
const names = (s: string) => [...new Set(s.match(/\{[a-zA-Z][a-zA-Z0-9_]*\}/g) || [])].sort();
const load = async () => { vi.resetModules(); return import('../app/src/core/spanish'); };
beforeEach(() => { localStorage.setItem('money.lang', JSON.stringify('es')); });
afterEach(async () => { (await load()).stopSpanish(); localStorage.removeItem('money.lang'); });

describe('Spanish catalog', () => {
  it('has a Spanish text for every English one, and no placeholder the English lacks', () => {
    const empty = Object.entries(CATALOG).filter(([, v]) => !v.trim()).map(([k]) => k);
    const mismatched = Object.entries(CATALOG).filter(([k, v]) => names(v).some(n => !names(k).includes(n))).map(([k, v]) => k + ' → ' + v);
    expect(empty).toEqual([]);
    expect(mismatched).toEqual([]);
  });
  it('leaves nothing in English that was translated before (strings seen in the demo, every page)', async () => {
    const m = await load();
    const lines = [
      'Budget for Food', 'Pay Rewards Card now', 'Monthly payment for Car loan', 'Zoom in',
      '$102.56 left · 86% used · 86% used with 9 days to go', '$647.44 spent ·', '$131 over with 9 days to go.',
      'Day 3\nNov $117\nUsual $31', 'Sun, Nov 1\n$2,214.47 spent · 4 purchases', 'Fri, Nov 6: nothing spent',
      'Dec 11\nBalance  -$230.72\nChance below zero  72%', 'Dec 1, In  +$2,850.00, Out  -$2,118.00, Balance  $1,174.58, Chance below zero  under 1%',
      'Loading, 71 percent. Fetching transactions (page 2 of 3)', 'Loading, 92 percent. Sending request to Firefly',
      '1 unused · Who paid you, with no transactions', 'Add money to Summer trip', '$11 · 9 days left',
      'Bills due in the next 45 days', 'Spending is 12% higher than last month', 'Firefly III didn’t respond (502). It may be busy or restarting. Try again in a moment.',
      'Couldn’t refresh: timeout', 'Remove all 3 amounts?', 'Ends Mar 1', 'Tap again to open', 'Breakdowns', 'Merchants', 'Choose…',
      '5 unusual · 4 questions · 1 transfer', '1 unusual', 'Pharmacy Plus looks right', '4 charges look right', 'usually $6,732 a month ·', 'usually $6,732 a month, all deposits ·', '$60 under',
      'Each category against last month up to the same day', 'across your accounts · net worth +$1,200', '17 of 54 purchases have a place · $423 ·', 'No purchases with a place', 'Your November report is ready',
    ];
    const missing = lines.filter(l => !m.hasSpanish(l));
    expect(missing).toEqual([]);
  });
  it('does not turn a name into text: "Everyday Checking" is not "Everyday {amount}"', async () => {
    const m = await load();
    expect(m.t('Everyday Checking → Fuel Stop')).toBe('Everyday Checking → Fuel Stop');
    expect(m.t('Income Tax')).toBe('Income Tax');
    expect(m.t('Everyday $2,408')).toBe('Cotidianos $2,408');
  });
  it('picks the most specific phrase, and translates the pieces plugged into it', async () => {
    const m = await load();
    expect(m.t('Budget for Food')).toBe('Presupuesto de Food');
    expect(m.t('Loading, 71 percent. Sending request to Firefly')).toBe('Cargando, 71 por ciento. Enviando solicitud a Firefly');
    expect(m.t('$102.56 left · 86% used')).toBe('Quedan $102.56 · 86% usado');
  });
  it('takes an amount with letters in its currency sign for an amount ("US$5" in Chinese, "5 CA$" in German)', async () => {
    const m = await load();
    expect(m.t('US$420 at a merchant you haven’t used before')).toBe('US$420 en un comercio que no habías usado antes');
    expect(m.t('−US$12 · net worth 5 CA$')).toBe('−US$12 · patrimonio neto 5 CA$');
  });
  it('says one sentence of the month’s report whole, so the number sits where Spanish puts it', async () => {
    const m = await load();
    expect(m.t('{name} was {n} above usual.', { name: 'Health' })).toBe('Health estuvo {n} por encima de lo habitual.');
  });
  it('formats dates in Spanish once Spanish is picked, and not in English', async () => {
    const base = await import('../app/src/core/base');
    expect(base.fmtDate('2026-11-01')).toMatch(/nov/i);
    expect(base.fmtDate('2026-11-01')).not.toBe('Nov 1, 2026');
    expect(base.money(1234.5)).toBe('$1,234.50');
    localStorage.removeItem('money.lang');
    expect(base.fmtDate('2026-11-01')).toBe('Nov 1, 2026');
  });
});

describe('German catalog', () => {
  const DE = de as Record<string, string>;
  afterEach(async () => { (await load()).stopSpanish(); localStorage.removeItem('money.lang'); });
  it('keeps every placeholder of the English text, none added', () => {
    const mismatched = Object.entries(DE).filter(([k, v]) => names(v).join() !== names(k).join()).map(([k, v]) => k + ' → ' + v);
    expect(mismatched).toEqual([]);
  });
  it('picks the most specific phrase and translates the pieces plugged into it', async () => {
    localStorage.setItem('money.lang', JSON.stringify('de'));
    const m = await load();
    expect(m.t('Everyday Checking → Fuel Stop')).toBe('Everyday Checking → Fuel Stop');
    expect(m.hasSpanish('Budget for Food')).toBe(true);
    expect(m.t('Budget for Food')).not.toBe('Budget for Food');
    expect(m.t('Budget for Food')).toContain('Food');
  });
  it('formats dates the German way once German is picked, and not in English', async () => {
    localStorage.setItem('money.lang', JSON.stringify('de'));
    const base = await import('../app/src/core/base');
    expect(base.fmtDate('2026-11-01')).toMatch(/nov/i);
    expect(base.fmtDate('2026-11-01')).not.toBe('Nov 1, 2026');
    expect(base.money(1234.5)).toMatch(/1\.234,50/);
    localStorage.removeItem('money.lang');
    expect(base.fmtDate('2026-11-01')).toBe('Nov 1, 2026');
  });
});

describe('Italian catalog', () => {
  const IT = it_ as Record<string, string>;
  beforeEach(() => { localStorage.setItem('money.lang', JSON.stringify('it')); });
  it('keeps every placeholder of the English text, except the English plural forms', () => {
    const kept = (s: string) => names(s).filter(n => n !== '{plural}' && n !== '{these}').join();
    const mismatched = Object.entries(IT).filter(([k, v]) => kept(v) !== kept(k)).map(([k, v]) => k + ' → ' + v);
    expect(mismatched).toEqual([]);
  });
  it('has no text that is also an English key with another meaning, which would be translated twice ("Date" → "Data" → "Dati")', () => {
    expect(Object.entries(IT).filter(([, v]) => v in IT && IT[v] !== v).map(([k, v]) => k + ' → ' + v)).toEqual([]);
  });
  it('picks the most specific phrase and translates the pieces plugged into it', async () => {
    const m = await load();
    expect(m.t('Everyday Checking → Fuel Stop')).toBe('Everyday Checking → Fuel Stop');
    expect(m.t('Budget for Food')).toBe('Budget per Food');
    expect(m.t('Loading, 71 percent. Sending request to Firefly')).toBe('Caricamento, 71 percento. Invio della richiesta a Firefly');
  });
  it('formats dates and amounts the Italian way once Italian is picked', async () => {
    const base = await import('../app/src/core/base');
    expect(base.fmtDate('2026-11-01')).toBe('1 nov 2026');
    expect(base.money(12345.5)).toMatch(/12\.345,50/);
  });
});
