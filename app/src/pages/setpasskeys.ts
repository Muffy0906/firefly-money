import { type Html, html, htmlList } from '../core/html';
import { AuthError } from '../core/api';
import { busy } from '../core/auth';
import { agoText, App, S, el, fmtDay, isoDate } from '../core/base';
import { closeDrawer, confirmBox, openDrawer, toast } from '../core/dom';
import { type Offer, passkeyBlocked, passkeyGone, passkeyHere, passkeyLabel, passkeyMake, setPasskeyHere } from '../core/passkey';
import { route } from '../core/router';

/* Settings → Privacy & devices: signing in with the device's fingerprint, face or PIN instead of the password. Off until it is set
   up on a device. The server keeps the list (gateway/passkeys.ts); an older server has none, and then this doesn't show. */
export type Passkey = { id: string, name: string, origin: string, added: number, used: number };
export type Passkeys = { list: Passkey[], blocked: '' | 'address' | 'device' };
const PASSKEYS = '/api/money-passkeys';
const call = (method: string, body?: unknown) => fetch(PASSKEYS, { method, cache: 'no-store', headers: { 'X-Money': '1', 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
let list: Passkey[] = [];
export async function loadPasskeys(): Promise<Passkeys | null> {
  try {
    const r = await call('GET'), j = r.ok ? await r.json() as { passkeys?: Passkey[] } : {}; if (!Array.isArray(j.passkeys)) return null;
    list = j.passkeys; return { list, blocked: await passkeyBlocked() };
  } catch (e) { return null; }
}
export const passkeysOn = () => list.length > 0;

const set = (label: unknown, hint: unknown, ctl: Html | string) => html`<div class="set-row"><div class="set-label"><div>${label}</div><div class="sub-s">${hint}</div></div>${ctl ? html`<div class="set-ctl">${ctl}</div>` : ''}</div>`;
export function passkeyRows({ list, blocked }: Passkeys) {
  const here = list.find(p => p.id === passkeyHere());
  return html`${set(passkeyLabel(), blocked === 'address' ? 'Needs a secure address with a name, like https://money.example.com. It doesn’t work over http:// or with an IP address.'
      : blocked ? 'This browser or device has no fingerprint, face or PIN to use.' : here ? 'On for this device. The password works too.' : 'Instead of typing the password on this device',
    blocked || here ? '' : html`<button class="btn small" type="button" data-onclick="App.passkeySetUp()">Set up</button>`)}${
    htmlList(list.map(p => set(html`${p.name}${p === here ? html` <span class="chip good">This device</span>` : ''}`,
      html`${p.used ? html`<span>Last used ${agoText(p.used * 1000)}</span>` : html`<span>Not used yet</span>`} · <span>Added ${fmtDay(isoDate(new Date(p.added * 1000)))}</span>${p.origin === location.origin ? '' : html` · <span data-user-content>${p.origin.replace(/^https?:\/\//, '')}</span>`}`,
      html`<button class="btn small" type="button" data-id="${p.id}" data-name="${p.name}" aria-label="Remove ${p.name}" data-onclick="App.passkeyRemove(this.dataset.id, this.dataset.name)">Remove</button>`)))
    }`;
}

const refused = (status: number) => status === 422 ? 'That password isn’t right.' : status === 429 ? 'Too many sign-in attempts. Wait a minute, then try again.'
  : status === 507 ? 'Couldn’t save it: Money’s /data folder can’t be written to.' : 'Couldn’t set it up. Try again.';
async function sent(method: string, body: unknown) {
  const r = await call(method, body);
  if (r.status === 401) throw new AuthError('Please sign in again.');
  if (!r.ok) throw new Error(refused(r.status));
  return r;
}
const methods = {
  passkeySetUp: () => {
    S.form = {};
    openDrawer(passkeyLabel(), html`<form id="pkForm" data-onsubmit="event.preventDefault();App.passkeySave()"><p class="hint">Enter the dashboard password once more. Your device then asks for your fingerprint, face or PIN, which never leaves it.</p><input type="text" name="username" value="money" autocomplete="username" hidden><label>Password<input type="password" id="pk-pw" autocomplete="current-password" required></label><button type="submit" hidden></button></form>`,
      html`<span class="grow"></span><button class="btn" type="button" data-onclick="App.closeDrawer()">Cancel</button><button class="btn primary" type="button" id="pkSave" data-onclick="App.submit('pkForm')">Continue</button>`);
    el('pk-pw').focus();
  },
  passkeySave: () => busy(el<HTMLButtonElement>('pkSave'), async () => {
    const f = S.form as { offer?: Offer, pw?: string }, pw = el<HTMLInputElement>('pk-pw').value;
    // Asked once per password: a second try after closing the prompt opens it right away, as Safari wants
    if (!f.offer || f.pw !== pw) { f.offer = await (await sent('POST', { password: pw })).json() as Offer; f.pw = pw; }
    let made: Awaited<ReturnType<typeof passkeyMake>>;
    try { made = await passkeyMake(f.offer); }
    catch (e) { throw new Error((e as Error).name === 'InvalidStateError' ? 'This device is already set up. Sign out to try it.' : 'Your device didn’t finish setting it up. Try again.'); }
    f.offer = undefined;
    await sent('PUT', made); setPasskeyHere(made.id);
    closeDrawer(); toast('Set up. Use it the next time you sign in.'); void route({ quiet: true });
  }),
  passkeyRemove: async (id: string, name: string) => {
    if (!await confirmBox('Remove this sign-in?', name + ' will need the password the next time it signs in.', 'Remove')) return;
    await busy(null, async () => {
      const p = list.find(x => x.id === id), r = await call('DELETE', { id });
      if (r.status === 401) throw new AuthError('Please sign in again.');
      if (!r.ok && r.status !== 404) throw new Error('Couldn’t remove it. Try again.');
      if (p) passkeyGone(id, p.origin);
      const saved = r.status === 404 || (await r.json()).saved;
      toast(saved ? 'Sign-in removed' : 'Removed, but only until Money restarts: its /data folder can’t be written to.', !saved); void route({ quiet: true });
    });
  },
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
