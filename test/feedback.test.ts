import { describe, expect, it } from 'vitest';
import { githubUrl, mailUrl, setupText, type Setup } from '../app/src/features/feedback';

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
    const u = new URL(githubUrl('bug', 'It broke\nsecond line', details, s));
    expect(u.pathname).toBe('/Muffy0906/firefly-money/issues/new');
    expect(u.searchParams.get('template')).toBe('bug_report.yml');
    expect(u.searchParams.get('title')).toBe('Problem: It broke');
    expect(u.searchParams.get('what')).toContain('second line\n\nMoney: ');
    expect(u.searchParams.get('version')).toBe(s.version);
  });
  it('fills the idea form, and sends the edited details', () => {
    const u = new URL(githubUrl('idea', 'A thing', 'edited', s));
    expect(u.searchParams.get('template')).toBe('feature_request.yml');
    expect(u.searchParams.get('problem')).toBe('A thing');
    expect(u.searchParams.get('extra')).toBe('edited');
  });
  it('drafts an email with the message and the details', () => {
    const m = mailUrl('bug', '', details);
    expect(m.startsWith('mailto:')).toBe(true);
    expect(decodeURIComponent(m)).toContain('What happened:\r\n\r\n\r\nSetup\r\nMoney: ');
  });
});
