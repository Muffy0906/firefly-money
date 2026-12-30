// Signing in with a fingerprint or face: setting it up in Settings, the button on the sign-in screen, and what they say when
// it can't be used. The device is a made-up one (support/authenticator.ts).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, S } from '../app/src/core/base';
import { showLogin } from '../app/src/core/auth';
import { passkeyHere, passkeyLabel, setPasskeyHere } from '../app/src/core/passkey';
import { problemText } from '../app/src/pages/setserver';
import { Authenticator } from './support/authenticator';
import { $, confirm, drawer, fail, freshApp, on, open, sent, startApp, stopApp, text, toastText, until, view } from './support/app';

vi.setConfig({ testTimeout: 30000 });
beforeAll(startApp, 30000); afterAll(stopApp);
const ab = (s: string) => new Uint8Array(Buffer.from(s, 'base64url')).buffer, said = (b: BufferSource) => new TextDecoder().decode(b);
let device: Authenticator, asked: any[], refuse = '', known: any[];
beforeEach(() => {
  freshApp(); device = new Authenticator(location.origin); asked = []; refuse = ''; known = [];
  vi.stubGlobal('isSecureContext', true); vi.stubGlobal('PublicKeyCredential', { isUserVerifyingPlatformAuthenticatorAvailable: async () => true, signalUnknownCredential: async (x: unknown) => { asked.push({ gone: x }); } });
  const no = () => { if (refuse) throw Object.assign(new Error('no'), { name: refuse }); };
  Object.defineProperty(navigator, 'credentials', { configurable: true, value: {
    create: async (o: any) => { asked.push(o); no(); const m = device.make(said(o.publicKey.challenge)); return { rawId: ab(m.id), response: { clientDataJSON: ab(m.clientData), getAuthenticatorData: () => ab(m.authData), getPublicKey: () => ab(m.key) } }; },
    get: async (o: any) => { asked.push(o); no(); const m = device.use(said(o.publicKey.challenge)); return { rawId: ab(m.id), response: { clientDataJSON: ab(m.clientData), authenticatorData: ab(m.authData), signature: ab(m.signature) } }; },
  } });
  on('GET /api/money-devices', () => ({ devices: [{ id: 'a', name: 'Safari on iPhone', first: 1, seen: 2, current: true }] })); on('GET /api/money-passkeys', () => ({ passkeys: known })); on('GET /api/money-passkey', () => known.length ? { challenge: 'sign-me-in' } : {});
  on('POST /api/money-passkeys', x => x.body.password === 'demo' ? { challenge: 'keep-me', user: 'AAAAAAAAAAAAAAAAAAAAAA', have: ['BBBB'] } : fail(422));
  on('PUT /api/money-passkeys', x => { known = [{ id: x.body.id, name: 'Safari on Mac', origin: location.origin, added: 1, used: 0 }]; return null; });
  on('DELETE /api/money-passkeys', () => { known = []; return { saved: true }; }); on('POST /api/money-passkey', () => null); on('POST /api/money-session', () => null);
});
afterEach(() => { Reflect.deleteProperty(navigator, 'credentials'); });
const settings = async (shows: string) => { await open('settings?s=devices'); await until(() => text(view()).includes(shows), shows); };
const panel = () => [...view().querySelectorAll('h3')].find(h => text(h) === 'Fingerprint or face')?.nextElementSibling || null;
const tries = (n: number) => until(() => asked.length === n, 'prompt ' + n), err = () => text($('loginErr')), bio = () => $<HTMLButtonElement>('loginBio');
const setUp = async (pw = 'demo') => { App.passkeySetUp(); $('pk-pw').value = pw; await App.passkeySave(); };

describe('in Settings', () => {
  it('is off until set up, asks for the password first, and can be removed', async () => {
    await settings('Instead of typing the password on this device'); expect(text(panel())).toContain('Set up'); expect(text(view())).not.toContain('remove its fingerprint');
    await setUp('nope'); await until(() => text(drawer()).includes('That password isn’t right.')); expect(asked).toEqual([]);
    await setUp(); await until(() => toastText().includes('Set up. Use it the next time you sign in.'));
    const o = asked[0].publicKey; expect(o.authenticatorSelection).toMatchObject({ authenticatorAttachment: 'platform', residentKey: 'required', userVerification: 'required' });
    expect(o.excludeCredentials).toHaveLength(1); expect(o.user.id).toHaveLength(16); expect(sent.find(x => x.method === 'PUT' && x.path.endsWith('passkeys'))!.body.id).toBe(passkeyHere());
    await until(() => text(panel()).includes('Safari on Mac This device')); expect(text(panel())).toContain('Not used yet'); expect(text(panel())).not.toMatch(/Set up$|Set up /); expect(text(view())).toContain('remove its fingerprint or face sign-in above');
    const { id, name } = known[0], gone = App.passkeyRemove(id, name); expect(await confirm()).toContain('Safari on Mac will need the password'); await gone;
    expect(passkeyHere()).toBe(''); expect(asked.at(-1)).toEqual({ gone: { rpId: location.hostname, credentialId: id } }); await until(() => text(panel()).includes('Set up'));
  });
  it('opens the prompt again without asking the server twice, and says when the device has one already', async () => {
    refuse = 'NotAllowedError'; await setUp(); await until(() => text(drawer()).includes('didn’t finish')); refuse = 'InvalidStateError';
    await App.passkeySave(); await until(() => text(drawer()).includes('already set up'));
    expect(asked).toHaveLength(2); expect(sent.filter(x => x.method === 'POST' && x.path === '/api/money-passkeys')).toHaveLength(1); expect(known).toEqual([]); App.closeDrawer();
  });
  it('says why it can’t be used here, and doesn’t show on a server without it', async () => {
    vi.stubGlobal('isSecureContext', false); await settings('Needs a secure address'); expect(panel()!.querySelector('button')).toBeNull();
    vi.stubGlobal('isSecureContext', true); vi.stubGlobal('PublicKeyCredential', undefined); await settings('has no fingerprint, face or PIN to use');
    on('GET /api/money-passkeys', () => fail(404)); await open('settings?s=devices'); await until(() => !view().querySelector('.sk')); expect(panel()).toBeNull();
  });
  it('doesn’t promise that signing a device out also ends its fingerprint sign-in', async () => {
    known = [{ id: 'x', name: 'Safari on iPhone', origin: 'https://other.example.com', added: 1, used: 2 }]; await settings('other.example.com');
    const p = App.deviceOut('a', 'Safari on iPhone'); expect(await confirm(false)).toContain('works until you remove it'); await p;
    expect(problemText({ why: 'passkey not accepted from 10.0.0.9' } as never)).toBe('Fingerprint or face sign-in refused from 10.0.0.9');
  });
  it('is found by the words people use for it', async () => {
    await App.openPalette(); for (const q of ['touch id', 'face id', 'biometric', 'windows hello', 'passkey']) { $('palQ').value = q; App.palFilter(); expect(text($('palette')), q).toContain('Fingerprint or face sign-in'); } App.closePalette();
  });
});

describe('on the sign-in screen', () => {
  it('shows only once it was set up', async () => {
    showLogin(); await until(() => sent.some(x => x.path === '/api/money-passkey')); await new Promise(r => setTimeout(r, 20)); expect(bio().hidden).toBe(true); expect(document.activeElement).toBe($('loginPw'));
    known = [1]; showLogin(); await until(() => !bio().hidden); expect(document.activeElement).toBe($('loginPw')); expect(sent.find(x => x.path === '/api/money-passkey')!.q.at).toBe(location.origin);
  });
  it('signs in, for as long as the tick box says, and is ready the next time', async () => {
    known = [1]; showLogin(); await until(() => !bio().hidden); $('loginRemember').checked = true; S.signedIn = false; bio().click(); await until(() => !$('app').hidden, 'in');
    expect(sent.find(x => x.method === 'POST' && x.path === '/api/money-passkey')!.body).toMatchObject({ id: device.make('').id, remember: true }); expect(S.signedIn).toBe(true); expect(S.remember).toBe(true);
    showLogin(); expect(bio().hidden).toBe(false); expect(document.activeElement).toBe(bio());      // at once, before the server answers
  });
  it('a closed prompt or a refusal leaves the password to use', async () => {
    known = [1]; refuse = 'NotAllowedError'; showLogin(); await until(() => !bio().hidden); bio().click(); await tries(1); await until(() => err().includes('You weren’t signed in')); expect(bio().disabled).toBe(false);
    refuse = ''; setPasskeyHere('old'); on('POST /api/money-passkey', () => fail(401)); bio().click(); await until(() => err().includes('no longer works here')); expect(passkeyHere()).toBe(''); expect($('app').hidden).toBe(true);
  });
  it('takes itself back when the server has none left', async () => { setPasskeyHere('old'); showLogin(); expect(bio().hidden).toBe(false); await until(() => bio().hidden); expect(document.activeElement).toBe($('loginPw')); });
  it('is called what the device calls it', () => {
    expect(passkeyLabel('iPhone', 5)).toBe('Sign in with Face ID or Touch ID'); expect(passkeyLabel('Macintosh', 5)).toBe('Sign in with Face ID or Touch ID'); expect(passkeyLabel('Macintosh', 0)).toBe('Sign in with Touch ID');
    expect(passkeyLabel('Windows NT', 0)).toBe('Sign in with Windows Hello'); expect(passkeyLabel('Android', 5)).toBe('Sign in with fingerprint or face');
  });
});
