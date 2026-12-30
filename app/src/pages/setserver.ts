import { html, htmlList } from '../core/html';
import { showLogin } from '../core/auth';
import { agoText, App, S, fmtD, fmtDay, isoDate } from '../core/base';
import { confirmBox, toast } from '../core/dom';
import { PAGES } from '../core/api';
import { route } from '../core/router';
import { passkeysOn } from './setpasskeys';

/* Settings → Privacy & devices, and "Recent problems" and "Slowest Firefly calls" in About & feedback. Both come from the Money server itself
   (gateway/devices.ts and gateway/log.ts), not from Firefly. On a server without them (an older one) they don't show. */
export type Device = { id: string, name: string, first: number, seen: number, current: boolean };
export type Problem = { t: number, method: string, path: string, status: number, ms: number, why: string, n: number };
export type Report = { since: number, problems: Problem[], slow: { t: number, method: string, path: string, ms: number }[] };
const DEVICES = '/api/money-devices', head = { 'X-Money': '1' };

async function ask<T>(path: string, ok: (j: unknown) => T | null): Promise<T | null> {
  try { const r = await fetch(path, { cache: 'no-store', headers: head }); return r.ok ? ok(await r.json()) : null; } catch (e) { return null; }
}
export const loadDevices = () => ask(DEVICES, j => { const d = (j as { devices?: Device[] }).devices; return Array.isArray(d) ? d : null; });
let shownReport: Report | null = null;
export const loadReport = async () => shownReport = await ask('/api/money-problems', j => Array.isArray((j as Report).problems) && Array.isArray((j as Report).slow) ? j as Report : null);

const when = (ms: number) => fmtD(new Date(ms), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
export const deviceRows = (list: Device[]) => html`${
  htmlList(list.map(d => html`<div class="set-row"><div class="set-label"><div>${
    d.name}${d.current ? html` <span class="chip good">This device</span>` : ''}</div><div class="sub-s">${
    d.current ? '' : 'Last used ' + agoText(d.seen * 1000) + ' · '}Signed in ${fmtDay(isoDate(new Date(d.first * 1000)))}</div></div>${
    d.current ? '' : html`<div class="set-ctl"><button class="btn small" type="button" data-id="${d.id}" data-name="${d.name}" aria-label="Sign out ${
      d.name}" data-onclick="App.deviceOut(this.dataset.id, this.dataset.name)">Sign out</button></div>`
    }</div>`))
  }${
  list.length > 2 ? html`<div class="set-row"><div class="set-label"><div>All other devices</div><div class="sub-s">Everything but this one</div></div><div class="set-ctl"><button class="btn small danger" type="button" data-onclick="App.devicesOut()">Sign out all</button></div></div>` : ''
  }`;

export function problemText(p: Problem): string {
  if (p.why.startsWith('wrong password')) return 'Wrong password' + p.why.slice('wrong password'.length);
  if (p.why.startsWith('passkey not accepted')) return 'Fingerprint or face sign-in refused' + p.why.slice('passkey not accepted'.length);
  if (p.why.startsWith('too many')) return 'Too' + p.why.slice(3);
  if (p.status === 0) return 'No answer after ' + (p.ms / 1000).toFixed(1) + ' s';
  if (p.status === 413) return 'The file was too big (over 50 MB)';
  if (p.why.startsWith('Firefly: ')) { const code = p.why.slice(9); return /^E[A-Z_]+$/.test(code) ? 'Couldn’t connect to Firefly III (' + code + ')' : 'Firefly III gave ' + code; }
  if (p.why) return p.why;
  return (p.status >= 500 ? 'Firefly III had an error (' : 'The request was refused (') + p.status + ')';
}
const short = (path: string) => path.replace(/^\/api\/(v1\/)?/, '/');
export const problemRows = (r: Report) => r.problems.length ? html`<div class="list">${
    htmlList(r.problems.map(p => html`<div class="row"><span class="name prob"><span>${problemText(p)}</span><span class="sub-s"><code>${
      p.method} ${short(p.path)}</code></span><span class="sub-s">${when(p.t)}${p.n > 1 ? ' · ' + p.n + ' times' : ''}</span></span></div>`))
    }</div>`
  : html`<p class="sub-s">No problems in the last day, or since Money last restarted.</p>`;
export const slowRows = (r: Report) => r.slow.length ? html`<p class="sub-s">The longest Firefly III took to answer each request in the last day. If most take seconds, the wait is Firefly III or its database.</p><div class="list">${
    htmlList(r.slow.map(x => html`<div class="row"><span class="name prob"><code>${x.method} ${short(x.path)}</code><span class="sub-s">${
      when(x.t)}</span></span><span class="num">${x.ms < 1000 ? Math.round(x.ms) + ' ms' : (x.ms / 1000).toFixed(1) + ' s'}</span></div>`))
    }</div>`
  : html`<p class="sub-s">Nothing measured yet.</p>`;

async function signOutDevices(body: { id: string } | { others: true }, done: string) {
  try {
    const r = await fetch(DEVICES, { method: 'DELETE', cache: 'no-store', headers: { ...head, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (r.status === 401) return showLogin('Please sign in again.');
    if (!r.ok && r.status !== 404) throw new Error();      // 404: that session has already ended
    const saved = r.status === 404 || (await r.json()).saved;
    toast(saved ? done : 'Signed out, but only until Money restarts: its /data folder can’t be written to.', !saved);
    PAGES.clear(); if (S.signedIn) route({ quiet: true });
  } catch (e) { toast('Couldn’t sign it out. Try again.', true); }
}
// The report as text, to paste into a message or a bug report
export function reportText(r: Report, build: string): string {
  const line = (x: { t: number, method: string, path: string, ms: number }, rest: string) => new Date(x.t).toISOString().slice(0, 19) + 'Z ' + x.method + ' ' + x.path + ' ' + rest;
  return ['Money ' + (build || 'unknown build'), '', 'Recent problems:', ...(r.problems.length ? r.problems.map(p => line(p, p.status + ' ' + p.ms + 'ms' + (p.n > 1 ? ' x' + p.n : '') + (p.why ? ' ' + p.why : ''))) : ['none']),
    '', 'Slowest Firefly III calls:', ...(r.slow.length ? r.slow.map(s => line(s, Math.round(s.ms) + 'ms')) : ['none'])].join('\n');
}
const methods = {
  copyReport: () => { if (shownReport) void App.copyText(reportText(shownReport, document.querySelector<HTMLMetaElement>('meta[name="money-version"]')?.content || ''), 'Details copied'); },
  deviceOut: async (id: string, name: string) => { if (await confirmBox('Sign out this device?', name + (passkeysOn() ? ' will need to sign in again. A fingerprint or face sign-in set up on it works until you remove it.' : ' will need the password to get back in.'), 'Sign out')) await signOutDevices({ id }, 'Device signed out'); },
  devicesOut: async () => { if (await confirmBox('Sign out all other devices?', passkeysOn() ? 'They will need to sign in again. Fingerprint or face sign-ins work until you remove them. This device stays signed in.' : 'They will need the password to get back in. This device stays signed in.', 'Sign out all')) await signOutDevices({ others: true }, 'Other devices signed out'); },
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
