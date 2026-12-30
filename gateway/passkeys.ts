/* Signing in with the device's own fingerprint, face or PIN (a passkey, WebAuthn), set up under Settings → Privacy & devices.
   The device keeps a private key and signs a challenge with it; this keeps the public half in MONEY_DATA/passkeys.json, which
   can't sign anyone in. Each one is sealed with the key that signs sessions, so a new DASH_PASSWORD or FIREFLY_TOKEN ends
   them all, and a line added to the file by hand is ignored. */
import { createHash, createPublicKey, randomBytes, verify, type KeyObject } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { deviceName } from '../app/src/core/devicename.ts';
import { type Secrets, mac, same, signingKey } from './session.ts';

type Passkey = { name: string, origin: string, key: string, count: number, added: number, used: number, seal: string };
// How long a prompt may stay open, and how many passkeys are kept
export const CHALLENGE_LIFE = 300, MAX_PASSKEYS = 50;
// Bits of the authenticator data: someone was there, and was recognized (fingerprint, face or PIN); a new passkey is included
const RECOGNIZED = 1 | 4, INCLUDED = 64;

const bytes = (x: unknown) => Buffer.from(typeof x === 'string' ? x : '', 'base64url');
const sha256 = (x: string | Buffer) => createHash('sha256').update(x).digest();
function readKey(spki: string): KeyObject | null {
  try {
    const k = createPublicKey({ key: bytes(spki), format: 'der', type: 'spki' }), d = k.asymmetricKeyDetails;
    const ok = k.asymmetricKeyType === 'ec' ? d?.namedCurve === 'prime256v1' : k.asymmetricKeyType === 'rsa' ? (d?.modulusLength || 0) >= 2048 : k.asymmetricKeyType === 'ed25519';
    return ok ? k : null;
  } catch { return null; }
}

export class Passkeys {
  private list = new Map<string, Passkey>(); private spent = new Map<string, number>();
  // The same for every passkey of this install, so setting it up again on a device replaces the old one there
  private user = randomBytes(16).toString('base64url');
  private dir: string; private secrets: Secrets; private now: () => number;
  constructor(dir: string, secrets: Secrets, now: () => number = () => Math.floor(Date.now() / 1000)) {
    this.dir = dir; this.secrets = secrets; this.now = now;
    try {
      const j = JSON.parse(readFileSync(this.file, 'utf8')) as { user?: unknown, passkeys?: Record<string, Passkey> };
      if (typeof j.user === 'string' && /^[\w-]{22}$/.test(j.user)) this.user = j.user;
      for (const [id, p] of Object.entries(j.passkeys || {}))
        if (p && [p.count, p.added, p.used].every(Number.isFinite) && typeof p.seal === 'string' && same(p.seal, this.seal(id, p.origin, p.key)))
          this.list.set(id, { name: String(p.name).slice(0, 60), origin: p.origin, key: p.key, count: p.count, added: p.added, used: p.used, seal: p.seal });
    } catch { /* none yet */ }
  }
  private get file() { return this.dir.replace(/\/+$/, '') + '/passkeys.json'; }
  private seal(id: string, origin: string, key: string) { return mac(signingKey(this.secrets), ['passkey', id, origin, key].join('\n')); }

  /* The challenge carries its own end and signature, so asking for many uses no memory. `purpose` ties it to signing in, or to
     adding a passkey from one session. */
  challenge(purpose: string): string { return this.signed(purpose, this.now() + CHALLENGE_LIFE, randomBytes(16).toString('base64url')); }
  private signed(purpose: string, exp: number, nonce: string) { return `${exp}.${nonce}.${mac(signingKey(this.secrets), ['passkey-challenge', purpose, exp, nonce].join('\n'))}`; }
  private fresh(purpose: string, challenge: string) {
    const m = /^(\d{1,12})\.([\w-]{22})\.[\w-]{43}$/.exec(challenge);
    return !!m && !!this.secrets.password && +m[1] > this.now() && !this.spent.has(challenge) && same(challenge, this.signed(purpose, +m[1], m[2]));
  }
  // Each challenge works once
  private spend(challenge: string) {
    const t = this.now(); for (const [c, until] of this.spent) if (until <= t) this.spent.delete(c);
    this.spent.set(challenge, t + CHALLENGE_LIFE);
  }

  // What the browser and the device say about a prompt: the right kind, our challenge, one address, and somebody recognized
  private read(b: Record<string, unknown>, type: string, purpose: string) {
    const raw = bytes(b.clientData), auth = bytes(b.authData);
    let c: { type?: unknown, challenge?: unknown, origin?: unknown, crossOrigin?: unknown }, host = '';
    try { c = Object(JSON.parse(raw.toString())); host = new URL(String(c.origin)).hostname; } catch { return null; }
    const challenge = bytes(c.challenge).toString();
    if (c.type !== type || c.crossOrigin === true || !host || !this.fresh(purpose, challenge)) return null;
    if (auth.length < 37 || !sha256(host).equals(auth.subarray(0, 32)) || (auth[32] & RECOGNIZED) !== RECOGNIZED) return null;
    return { origin: String(c.origin), challenge, raw, auth };
  }

  has(id: unknown): id is string { return typeof id === 'string' && this.list.has(id); }
  at(origin: string | null) { return [...this.list.values()].some(p => p.origin === origin); }
  all() { return [...this.list].map(([id, p]) => ({ id, name: p.name, origin: p.origin, added: p.added, used: p.used })).sort((a, b) => b.added - a.added); }
  // What the browser needs to make one: a challenge, whose it is, and the ones there are, so a device isn't set up twice
  offer(session: string) { return { challenge: this.challenge('add\n' + session), user: this.user, have: [...this.list.keys()] }; }

  /* Keeps a new one: 'saved', 'refused', or 'unsaved' when the folder can't be written to (it isn't kept then) */
  add(session: string, b: Record<string, unknown>, ua: string | undefined): 'saved' | 'refused' | 'unsaved' {
    const x = this.read(b, 'webauthn.create', 'add\n' + session), key = typeof b.key === 'string' ? b.key : '';
    if (!x || !(x.auth[32] & INCLUDED) || x.auth.length < 55 || !readKey(key) || this.list.size >= MAX_PASSKEYS) return 'refused';
    const raw = x.auth.subarray(55, 55 + x.auth.readUInt16BE(53)), id = raw.toString('base64url');
    if (raw.length < 16 || id !== b.id) return 'refused';
    this.spend(x.challenge);
    const t = this.now(); this.list.set(id, { name: deviceName(ua), origin: x.origin, key, count: x.auth.readUInt32BE(33), added: t, used: 0, seal: this.seal(id, x.origin, key) });
    if (this.flush()) return 'saved';
    this.list.delete(id); return 'unsaved';
  }

  signIn(b: Record<string, unknown>): boolean {
    const p = this.has(b.id) ? this.list.get(b.id) : null, x = p && this.read(b, 'webauthn.get', 'sign-in'), key = p && readKey(p.key);
    if (!p || !x || !key || x.origin !== p.origin) return false;
    try { if (!verify(key.asymmetricKeyType === 'ed25519' ? null : 'sha256', Buffer.concat([x.auth, sha256(x.raw)]), key, bytes(b.signature))) return false; } catch { return false; }
    // A device that counts its uses never goes back; one that does is a copy. (Passkeys synced between devices always say 0.)
    const count = x.auth.readUInt32BE(33); if ((count || p.count) && count <= p.count) return false;
    this.spend(x.challenge); p.count = count; p.used = this.now(); this.flush();
    return true;
  }

  /* false when it couldn't be written: it would be back after a restart */
  remove(id: string): boolean { this.list.delete(id); return this.flush(); }

  flush(): boolean {
    try {
      try { mkdirSync(this.dir, { recursive: true }); } catch { /* exists, or not allowed */ }
      writeFileSync(this.file + '.tmp', JSON.stringify({ user: this.user, passkeys: Object.fromEntries(this.list) }), { mode: 0o600 }); renameSync(this.file + '.tmp', this.file);
      return true;
    } catch { return false; }
  }
}
