// A made-up fingerprint reader: makes passkeys and signs with them the way a real one does, for the server's tests and the app's
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto';

const b64 = (x: Buffer | string) => Buffer.from(x).toString('base64url'), sha = (x: string | Buffer) => createHash('sha256').update(x).digest();
type Kind = 'ec' | 'rsa' | 'ed25519';
export type Twist = { origin?: string, host?: string, flags?: number, type?: string, count?: number, crossOrigin?: boolean };
export class Authenticator {
  id = randomBytes(20); count = 0; private key: { publicKey: KeyObject, privateKey: KeyObject }; private kind: Kind; private origin: string;
  constructor(origin: string, kind: Kind = 'ec') {
    this.origin = origin; this.kind = kind;
    this.key = kind === 'ec' ? generateKeyPairSync('ec', { namedCurve: 'prime256v1' }) : kind === 'rsa' ? generateKeyPairSync('rsa', { modulusLength: 2048 }) : generateKeyPairSync('ed25519');
  }
  private said(type: string, challenge: string, t: Twist) { return Buffer.from(JSON.stringify({ type: t.type || type, challenge: b64(challenge), origin: t.origin || this.origin, crossOrigin: !!t.crossOrigin })); }
  private data(flags: number, t: Twist) { const n = Buffer.alloc(5); n[0] = t.flags ?? flags; n.writeUInt32BE(t.count ?? this.count, 1); return Buffer.concat([sha(t.host || new URL(t.origin || this.origin).hostname), n]); }
  make(challenge: string, t: Twist = {}) {
    const size = Buffer.alloc(2); size.writeUInt16BE(this.id.length);
    return { id: b64(this.id), clientData: b64(this.said('webauthn.create', challenge, t)), authData: b64(Buffer.concat([this.data(1 | 4 | 64, t), Buffer.alloc(16), size, this.id, Buffer.from('key')])),
      key: b64(this.key.publicKey.export({ type: 'spki', format: 'der' })) };
  }
  use(challenge: string, t: Twist = {}) {
    const said = this.said('webauthn.get', challenge, t), data = this.data(1 | 4, t);
    return { id: b64(this.id), clientData: b64(said), authData: b64(data), signature: b64(sign(this.kind === 'ed25519' ? null : 'sha256', Buffer.concat([data, sha(said)]), this.key.privateKey)) };
  }
}
