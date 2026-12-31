/* The background photo for Frosted glass, for someone who ticked it under What syncs: one picture, kept as MONEY_DATA/photo.jpg so every
   signed-in device can show it. Its id is worked out from the picture itself, so a device knows whether it already has this one. */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';

export const MAX_PHOTO = 3 * 2 ** 20;      // the app makes it smaller first: a few hundred KB

export class Photo {
  private dir: string;
  constructor(dir: string) { this.dir = dir.replace(/\/+$/, ''); }
  private get file() { return this.dir + '/photo.jpg'; }
  get(): { id: string, data: Buffer } | null {
    try { const data = readFileSync(this.file); return { id: createHash('sha256').update(data).digest('hex').slice(0, 16), data }; } catch { return null; }
  }
  // Its id; '' when it isn't a JPEG, null when it can't be kept (a read-only folder)
  put(data: Buffer): string | null {
    if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8 || data[2] !== 0xff) return '';
    try {
      mkdirSync(this.dir, { recursive: true });
      writeFileSync(this.file + '.tmp', data, { mode: 0o600 }); renameSync(this.file + '.tmp', this.file);
      return this.get()?.id ?? null;
    } catch { return null; }
  }
  forget(): boolean { try { rmSync(this.file, { force: true }); return true; } catch { return false; } }
}
