import { html } from '../core/html';
import { App, S } from '../core/base';
import { PROBLEMS } from '../core/errors';
import { LS } from '../core/helpers';
import { THEMES } from '../core/themepick';
import { currentTheme } from '../core/themevars';
import { langPref } from '../core/spanish';

/* Settings → Feedback: a bug report or an idea, sent from the person's own GitHub account or mail app with setup details
   filled in. Money sends nothing itself. The details are shown first and can be edited. They never hold addresses, keys
   or anything from Firefly's records. */
const REPO = 'https://github.com/Muffy0906/firefly-money';
export const FEEDBACK_EMAIL = 'feedback@example.com';   // placeholder until an address is chosen
export type Kind = 'bug' | 'idea';
export type Setup = { version: string, firefly: string, api: string, theme: string, language: string, format: string, currency: string,
  screen: string, window: string, touch: boolean, installed: boolean, browser: string, errors: number };

export function setupText(s: Setup): string {
  return ['Money: ' + s.version, 'Firefly III: ' + s.firefly + ' (API ' + s.api + ')', 'Theme: ' + s.theme,
    'Language: ' + s.language + ', number format ' + s.format + ', currency ' + s.currency,
    'Screen: ' + s.screen + ', window ' + s.window + (s.touch ? ', touch' : ''),
    'Opened as: ' + (s.installed ? 'installed app' : 'browser tab'), 'Browser: ' + s.browser,
    'Unexpected errors since opening: ' + s.errors].join('\n');
}
const title = (kind: Kind, message: string) => (kind === 'bug' ? 'Problem' : 'Idea') + (message.trim() ? ': ' + message.trim().split('\n')[0].slice(0, 60) : '');

// The repository takes issues through its forms only, so each value goes into one of the form's fields (by its id)
export function githubUrl(kind: Kind, message: string, details: string, s: Setup): string {
  const msg = message.trim();
  const q: Record<string, string> = kind === 'bug'
    ? { template: 'bug_report.yml', title: title(kind, msg), what: (msg ? msg + '\n\n' : '') + details, version: s.version,
      device: 'Screen ' + s.screen + ', window ' + s.window, browser: s.browser, currency: s.currency + ', ' + s.language }
    : { template: 'feature_request.yml', title: title(kind, msg), problem: msg, extra: details };
  return REPO + '/issues/new?' + Object.entries(q).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
}
export function mailUrl(kind: Kind, message: string, details: string): string {
  const body = (message.trim() || (kind === 'bug' ? 'What happened:' : 'My idea:')) + '\n\n\nSetup\n' + details;
  return 'mailto:' + FEEDBACK_EMAIL + '?subject=' + encodeURIComponent('Money ' + title(kind, message)) + '&body=' + encodeURIComponent(body.replace(/\r?\n/g, '\r\n'));
}

function setup(about: { version?: string, api_version?: string }): Setup {
  const stamp = document.querySelector<HTMLMetaElement>('meta[name="money-version"]')?.content.trim() || '';
  const theme = THEMES.find(t => t[0] === currentTheme());
  return {
    version: stamp && !stamp.startsWith('$') ? stamp : 'local build', firefly: about.version || 'unknown', api: about.api_version || 'unknown',
    theme: theme ? theme[1] : currentTheme(), language: langPref(), format: LS.get('locale', '') || navigator.language, currency: S.currency || 'unknown',
    screen: screen.width + '×' + screen.height + ' @' + (devicePixelRatio || 1) + 'x', window: innerWidth + '×' + innerHeight,
    touch: navigator.maxTouchPoints > 0, installed: !!window.matchMedia?.('(display-mode: standalone)').matches,
    browser: navigator.userAgent, errors: PROBLEMS.length,
  };
}

// What's been typed stays while you move around the app
const draft: { kind: Kind, message: string, details: string | null } = { kind: 'bug', message: '', details: null };
let now: Setup;

export function feedbackBody(about: { version?: string, api_version?: string }) {
  now = setup(about);
  return html`<div class="set-body" style="padding-top:16px" data-user-content>
    <label>Kind<select data-onchange="App.feedbackSet('kind', this.value)"><option value="bug"${draft.kind === 'bug' ? ' selected' : ''}>Problem</option><option value="idea"${draft.kind === 'idea' ? ' selected' : ''}>Idea</option></select></label>
    <label>Your message<textarea rows="4" maxlength="2000" data-oninput="App.feedbackSet('message', this.value)">${draft.message}</textarea></label>
    <label>Setup details sent with it<textarea rows="9" data-oninput="App.feedbackSet('details', this.value)">${draft.details ?? setupText(now)}</textarea></label>
    <div style="display:flex;flex-wrap:wrap;gap:8px"><button class="btn primary" type="button" data-onclick="App.feedbackSend('github')">Open on GitHub</button><button class="btn" type="button" data-onclick="App.feedbackSend('email')">Write an email</button></div></div>`;
}

const methods = {
  feedbackSet: (k: 'kind' | 'message' | 'details', v: string) => { if (k === 'kind') draft.kind = v === 'idea' ? 'idea' : 'bug'; else draft[k] = v; },
  feedbackSend: (to: 'github' | 'email') => {
    const details = draft.details ?? setupText(now);
    if (to === 'github') window.open(githubUrl(draft.kind, draft.message, details, now), '_blank', 'noopener');
    else location.href = mailUrl(draft.kind, draft.message, details);
  },
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
