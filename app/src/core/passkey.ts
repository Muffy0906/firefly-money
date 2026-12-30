/* The browser's side of signing in with the device's own fingerprint, face or PIN (a passkey). The server's is gateway/passkeys.ts.
   Browsers offer it only at a secure address with a name: https://money.example.com or localhost, not http:// or an IP address. */
const SIGN_IN = '/api/money-passkey', HERE = 'money.passkey', STALE = 4 * 60e3;      // (a challenge lasts five minutes)

const b64 = (b: ArrayBuffer | null) => btoa(String.fromCharCode(...new Uint8Array(b || new ArrayBuffer(0)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const text = (s: string) => new TextEncoder().encode(s);

// What the device calls it, as a label for a button
export function passkeyLabel(ua = navigator.userAgent, touch = navigator.maxTouchPoints): string {
  if (/iPhone|iPad/.test(ua) || (/Macintosh/.test(ua) && touch > 1)) return 'Sign in with Face ID or Touch ID';      // (an iPad says it's a Mac)
  return /Macintosh/.test(ua) ? 'Sign in with Touch ID' : /Windows/.test(ua) ? 'Sign in with Windows Hello' : 'Sign in with fingerprint or face';
}
// Why it can't be used here: the address, the device, or '' when it can
export async function passkeyBlocked(): Promise<'' | 'address' | 'device'> {
  if (!isSecureContext || /^[\d.]+$|^\[/.test(location.hostname)) return 'address';
  try { return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable() ? '' : 'device'; } catch (e) { return 'device'; }
}
// The passkey last set up or used in this browser, so the sign-in screen can offer it first and Settings can say which one it is
export function passkeyHere() { try { return localStorage.getItem(HERE) || ''; } catch (e) { return ''; } }
export function setPasskeyHere(id: string) { try { if (id) localStorage.setItem(HERE, id); else localStorage.removeItem(HERE); } catch (e) { /* storage blocked */ } }

// The challenge is fetched ahead: Safari opens the prompt only right after a tap
let ready: { challenge: string, at: number } | null = null;
export async function passkeyOffered(): Promise<boolean> {
  ready = null;
  try {
    if (await passkeyBlocked()) return false;
    const r = await fetch(SIGN_IN + '?at=' + encodeURIComponent(location.origin), { cache: 'no-store' }), c = r.ok ? (await r.json()).challenge : null;
    if (typeof c === 'string') ready = { challenge: c, at: Date.now() };
  } catch (e) { /* can't be reached: the password form says so */ }
  return !!ready;
}
// Opens the prompt and returns what the server needs to let you in
export async function passkeyProof() {
  if (!ready || Date.now() - ready.at > STALE) await passkeyOffered();
  if (!ready) throw new Error('That can’t be used right now. Use the password.');
  let c: PublicKeyCredential | null;
  try { c = await navigator.credentials.get({ publicKey: { challenge: text(ready.challenge), userVerification: 'required', timeout: 120000 } }) as PublicKeyCredential | null; }
  catch (e) { c = null; }
  if (!c) throw new Error('You weren’t signed in. Try again, or use the password.');      // cancelled, or not recognized
  ready = null;
  const a = c.response as AuthenticatorAssertionResponse;
  return { id: b64(c.rawId), clientData: b64(a.clientDataJSON), authData: b64(a.authenticatorData), signature: b64(a.signature) };
}

export type Offer = { challenge: string, user: string, have: string[] };
// Makes a new passkey on this device. The keys it may use: P-256, Ed25519 and RSA (Windows Hello)
export async function passkeyMake(o: Offer) {
  const name = location.port ? 'Money (' + location.host + ')' : 'Money';      // two installs on one server differ only by port
  const c = await navigator.credentials.create({ publicKey: {
    challenge: text(o.challenge), rp: { name: 'Money' }, user: { id: unb64(o.user), name, displayName: name }, timeout: 120000, attestation: 'none',
    pubKeyCredParams: [-7, -8, -257].map(alg => ({ type: 'public-key', alg })), excludeCredentials: o.have.map(id => ({ type: 'public-key', id: unb64(id) })),
    authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
  } }) as PublicKeyCredential;
  const a = c.response as AuthenticatorAttestationResponse;
  return { id: b64(c.rawId), clientData: b64(a.clientDataJSON), authData: b64(a.getAuthenticatorData()), key: b64(a.getPublicKey()) };
}
// Tells the device's password manager that one no longer works, so it stops offering it (newer browsers)
export function passkeyGone(id: string, origin: string) {
  if (passkeyHere() === id) setPasskeyHere('');
  const p = (window.PublicKeyCredential || {}) as { signalUnknownCredential?: (x: { rpId: string, credentialId: string }) => Promise<void> };
  if (origin === location.origin) void p.signalUnknownCredential?.({ rpId: location.hostname, credentialId: id }).catch(() => {});
}
