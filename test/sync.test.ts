import { describe, expect, it } from 'vitest';
import { SYNCED, SYNC_ITEMS, changedKeys, mergeSettings, syncDecision, ticked } from '../app/src/features/sync';

const draft = (id: string, t = 1) => ({ id, t });
const remote = (t: number, keys: Record<string, unknown> = { dash: 1 }) => ({ t, keys });

describe('settings sync: which side wins', () => {
  it('uses the saved settings when they are newer than this device’s last sync and unsaved change', () => {
    expect(syncDecision(remote(300), 0, 200, true)).toBe('apply');
    expect(syncDecision(remote(300), 250, 200, true)).toBe('apply');
  });
  it('sends this device’s changes when they are newer than the saved ones', () => {
    expect(syncDecision(remote(300), 400, 200, true)).toBe('push');
  });
  it('keeps what this device has when the saved copy is not newer and nothing changed', () => {
    expect(syncDecision(remote(200), 0, 200, true)).toBe('none');
    expect(syncDecision(remote(100), 0, 200, true)).toBe('none');
  });
  it('sends first-time settings when nothing is saved yet, but not an empty set', () => {
    expect(syncDecision(null, 0, 0, true)).toBe('push');
    expect(syncDecision(null, 0, 0, false)).toBe('none');
  });
  it('ignores a saved copy with no settings in it', () => {
    expect(syncDecision({ t: 900 }, 0, 0, false)).toBe('none');
    expect(syncDecision({ t: 900 }, 5, 0, true)).toBe('push');
  });
});

describe('settings sync: what changes', () => {
  const local: Record<string, unknown> = { dash: { v: 3 }, fcDays: 30, logos: true };
  it('lists only the synced settings that differ, treating missing as unset', () => {
    expect(changedKeys(k => local[k], { dash: { v: 3 }, fcDays: 60 })).toEqual(['logos', 'fcDays']);
  });
  it('sees nothing to change when both sides agree', () => {
    expect(changedKeys(k => local[k], { ...local })).toEqual([]);
  });
  it('only looks at settings that follow you between devices', () => {
    expect(changedKeys(k => local[k], { theme: 'glass', secret: 1 })).toEqual(['logos', 'dash', 'fcDays']);
    expect(SYNCED).not.toContain('bgPhoto');
  });
});

describe('settings sync: merging two devices', () => {
  it('takes each setting from the device that changed it', () => {
    const base = { drafts: [], budgetAlert: 85, fcDays: 60 };
    expect(mergeSettings(base, { ...base, budgetAlert: 90 }, { ...base, drafts: [draft('phone')] }, true)).toEqual({ drafts: [draft('phone')], budgetAlert: 90, fcDays: 60 });
  });
  it('keeps the new drafts of both, and the deletions of both', () => {
    const base = { drafts: [draft('a'), draft('b'), draft('c')] };
    const merged = mergeSettings(base, { drafts: [draft('b'), draft('c'), draft('laptop')] }, { drafts: [draft('a'), draft('b'), draft('phone')] }, true);
    expect((merged.drafts as { id: string }[]).map(d => d.id)).toEqual(['b', 'phone', 'laptop']);
  });
  it('keeps a draft changed on one device and deleted on the other', () => {
    expect(mergeSettings({ drafts: [draft('a')] }, { drafts: [draft('a', 2)] }, { drafts: [] }, false)).toEqual({ drafts: [draft('a', 2)] });
    expect(mergeSettings({ drafts: [draft('a')] }, { drafts: [] }, { drafts: [draft('a', 2)] }, true)).toEqual({ drafts: [draft('a', 2)] });
  });
  it('merges groups of settings and lists of marks piece by piece', () => {
    const base = { loanPlan: { extra: 0, pays: { 12: 100 } }, reviewed: ['1', '2'] };
    expect(mergeSettings(base, { loanPlan: { extra: 50, pays: { 12: 100 } }, reviewed: ['2', '3'] }, { loanPlan: { extra: 0, pays: { 12: 100, 13: 20 } }, reviewed: ['1', '2', '4'] }, true))
      .toEqual({ loanPlan: { extra: 50, pays: { 12: 100, 13: 20 } }, reviewed: ['2', '4', '3'] });
  });
  it('lets the later change win when both changed the same setting', () => {
    const merge = (later: boolean) => mergeSettings({ fcDays: 60, tabs: ['', 'bills', 'budgets'] }, { fcDays: 30, tabs: ['', 'bills', 'review'] }, { fcDays: 90, tabs: ['', 'bills', 'reports'] }, later);
    expect(merge(true)).toEqual({ fcDays: 30, tabs: ['', 'bills', 'review'] });
    expect(merge(false)).toEqual({ fcDays: 90, tabs: ['', 'bills', 'reports'] });
  });
  it('never drops a setting that one side doesn’t have', () => {
    expect(mergeSettings({}, { lang: 'es' }, { drafts: [draft('phone')] }, true)).toEqual({ lang: 'es', drafts: [draft('phone')] });
    expect(mergeSettings({ habits: true }, { habits: true }, { fcDays: 30 }, false)).toEqual({ habits: true, fcDays: 30 });
  });
});

describe('settings sync: what is ticked', () => {
  const saved = { syncPick: { theme: true }, moneyTheme: 'nord', compact: true, fcDays: 30 };
  it('has each setting under one tick, and starts with what always synced', () => {
    const items = SYNC_ITEMS.flatMap(([, x]) => x);
    expect(new Set(SYNCED).size).toBe(SYNCED.length); expect(new Set(items.map(x => x.id)).size).toBe(items.length);
    expect(items.filter(x => !x.start).map(x => x.id)).toEqual(['theme', 'photo', 'size', 'focus', 'sky', 'side', 'views', 'fx', 'recent', 'privacy', 'away', 'out', 'touch', 'tips']);
  });
  it('takes over something just ticked elsewhere, and leaves unticked things alone', () => {
    expect(mergeSettings({ fcDays: 60 }, { fcDays: 60 }, saved, false)).toEqual({ syncPick: { theme: true }, moneyTheme: 'nord', fcDays: 30 });
  });
  it('keeps the newest What’s new seen, and ticks what a later version adds after Sync everything', () => {
    for (const [mine, theirs] of [['3.0.2', '3.0.10'], ['3.0.10', '3.0.2']]) expect(mergeSettings({}, { seenVersion: mine }, { seenVersion: theirs }, true).seenVersion).toBe('3.0.10');
    const theme = SYNC_ITEMS[0][1][0]; expect([ticked(theme, {}), ticked(theme, { all: true }), ticked(theme, { all: true, theme: false })]).toEqual([false, true, false]);
  });
  it('takes nothing under a tick that was removed', () => {
    const off = { syncPick: { forecast: false } };
    expect(mergeSettings({ fcDays: 60 }, { fcDays: 60 }, { ...off, fcDays: 30 }, false)).toEqual(off);
  });
  it('keeps the drafts and marks of both when their tick comes back', () => {
    const back = { syncPick: { saved: true, todo: true }, drafts: [draft('laptop')], reviewed: ['1'] }, own = { drafts: [draft('phone')], reviewed: ['2'] };
    const merged = mergeSettings({}, { syncPick: { saved: false, todo: false } }, back, false, own);
    expect(merged).toEqual({ syncPick: { saved: true, todo: true }, drafts: [draft('laptop'), draft('phone')], reviewed: ['1', '2'] });
  });
});
