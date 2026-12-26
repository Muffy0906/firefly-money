import { describe, expect, it } from 'vitest';
import { githubUrl, setupText, type Setup } from '../app/src/features/feedback';

const s: Setup = { version: 'v1.0.0 (abc1234 · 2030-01-01)', firefly: '6.0.0', api: '2.0.0', theme: 'Calm light', language: 'en', format: 'en-US', currency: 'USD',
  screen: '400×800 @3x', window: '400×700', touch: true, installed: false, browser: 'TestBrowser/1.0', errors: 0 };

describe('feedback', () => {
  const details = setupText(s);
  it('lists the setup without any address', () => {
    expect(details).toContain('Money: v1.0.0');
    expect(details).toContain('Theme: Calm light');
    expect(details).not.toMatch(/https?:|localhost/);
  });
  it('fills the bug form by its field ids', () => {
    const u = new URL(githubUrl('bug', 'It broke\nsecond line', details));
    expect(u.pathname).toBe('/Muffy0906/firefly-money/issues/new');
    expect(u.searchParams.get('template')).toBe('bug_report.yml');
    expect(u.searchParams.get('title')).toBe('Problem: It broke');
    expect(u.searchParams.get('what')).toContain('second line\n\nMoney: ');
    expect([...u.searchParams.keys()]).toEqual(['template', 'title', 'what']);
  });
  it('fills the idea form, and sends the edited details', () => {
    const u = new URL(githubUrl('idea', 'A thing', 'edited'));
    expect(u.searchParams.get('template')).toBe('feature_request.yml');
    expect(u.searchParams.get('problem')).toBe('A thing');
    expect(u.searchParams.get('extra')).toBe('edited');
  });
});
