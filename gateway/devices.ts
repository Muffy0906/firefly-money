/* The devices signed in (Settings → Devices), kept in MONEY_DATA/devices.json: a random id, a name like "Safari on iPhone",
   when it signed in and when it was last used. No addresses. Signing a device out puts its id on a list of refused ones until
   any cookie it could hold has expired. The cookie itself stays self-contained, so losing this file signs nobody out. */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { KEEP } from './session.ts';

export type Device = { name: string, first: number, seen: number, exp: number };
// "Seen" times reach the disk at most hourly: the app asks every few seconds while it's open, and a NAS disk should get to sleep
const SAVE_EVERY = 3600, MAX = 200, ID = /^[\w-]{16}$/;

export function deviceName(ua: string | undefined): string {
  const u = ua || '';
  const os = /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android' : /CrOS/.test(u) ? 'ChromeOS' : /Windows/.test(u) ? 'Windows' : /Macintosh|Mac OS X/.test(u) ? 'Mac' : /Linux/.test(u) ? 'Linux' : '';
  const br = /Edg(e|A|iOS)?\//.test(u) ? 'Edge' : /OPR\//.test(u) ? 'Opera' : /SamsungBrowser\//.test(u) ? 'Samsung Internet'
    : /Firefox\/|FxiOS\//.test(u) ? 'Firefox' : /Chrome\/|CriOS\//.test(u) ? 'Chrome'
    : /Safari\/|AppleWebKit\//.test(u) ? (/Version\//.test(u) || !/iPhone|iPad/.test(u) ? 'Safari' : 'Home Screen app') : '';
  return br && os ? br + ' on ' + os : br || os || 'Unknown device';
}

export class Devices {
  private list = new Map<string, Device>(); private gone = new Map<string, number>(); private saved = 0; private dirty = false;
  private dir: string; private now: () => number;
  constructor(dir: string, now: () => number = () => Math.floor(Date.now() / 1000)) {
    this.dir = dir; this.now = now; this.saved = now();
    try {
      const j = JSON.parse(readFileSync(this.file, 'utf8')) as { devices?: Record<string, Device>, out?: Record<string, number> };
      for (const [id, d] of Object.entries(j.devices || {})) if (ID.test(id) && d && [d.first, d.seen, d.exp].every(Number.isFinite)) this.list.set(id, { name: String(d.name).slice(0, 60), first: d.first, seen: d.seen, exp: d.exp });
      for (const [id, until] of Object.entries(j.out || {})) if (ID.test(id) && Number.isFinite(until)) this.gone.set(id, until);
    } catch { /* nothing kept yet */ }
  }
  private get file() { return this.dir.replace(/\/+$/, '') + '/devices.json'; }
  refused(id: string) { return this.gone.has(id); }
  seen(id: string, exp: number, ua: string | undefined) {
    const t = this.now(), d = this.list.get(id);
    if (!d) { this.list.set(id, { name: deviceName(ua), first: t, seen: t, exp }); this.tidy(); this.flush(true); return; }
    d.seen = t; this.dirty = true;
    if (exp > d.exp) { d.exp = exp; this.flush(true); } else this.flush(false);
  }
  signOut(id: string): boolean {
    const known = this.list.delete(id);
    // refused for as long as the longest session lasts: a renewed cookie may be newer than the one last seen
    this.gone.set(id, this.now() + KEEP); return this.flush(true) && known;
  }
  has(id: string) { return this.list.has(id); }
  all(current: string) {
    this.tidy();
    return [...this.list].map(([id, d]) => ({ id, name: d.name, first: d.first, seen: d.seen, current: id === current })).sort((a, b) => +b.current - +a.current || b.seen - a.seen);
  }
  private tidy() {
    const t = this.now();
    for (const [id, d] of this.list) if (d.exp <= t) this.list.delete(id);
    for (const [id, until] of this.gone) if (until <= t) this.gone.delete(id);
    if (this.list.size > MAX) for (const [id] of [...this.list].sort((a, b) => a[1].seen - b[1].seen).slice(0, this.list.size - MAX)) this.list.delete(id);
  }
  /* false when it couldn't be written (a read-only folder): the change then lasts until the next restart */
  flush(force: boolean): boolean {
    if (!force && !(this.dirty && this.now() - this.saved >= SAVE_EVERY)) return true;
    this.saved = this.now(); this.dirty = false;
    try {
      try { mkdirSync(this.dir, { recursive: true }); } catch { /* exists, or not allowed */ }
      writeFileSync(this.file + '.tmp', JSON.stringify({ devices: Object.fromEntries(this.list), out: Object.fromEntries(this.gone) }), { mode: 0o600 }); renameSync(this.file + '.tmp', this.file);
      return true;
    } catch { return false; }
  }
}
