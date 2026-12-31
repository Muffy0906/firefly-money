import { LS } from '../core/helpers';
import { PHOTO_KEY } from '../core/themevars';

/* ---------- The background photo, on every device ----------
   Too big for the settings that are saved together (sync.ts), so Money's own server keeps it (gateway/photo.ts) and the settings only
   say which one it is (bgPhotoId). photoGot: the one this device has. photoNew: picked here and not sent yet. */
const AT = '/api/money-photo', head = { 'X-Money': '1' }, wait = () => AbortSignal.timeout(30000);
function bytes(url: string) {
  const s = atob(url.slice(url.indexOf(',') + 1)), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
function asUrl(b: ArrayBuffer) {
  const a = new Uint8Array(b); let s = '';
  for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, i + 8192));
  return 'data:image/jpeg;base64,' + btoa(s);
}

// 'sent': this device's photo went up, so its id has to be saved with the settings. 'got': another device's is here now
export async function movePhoto(): Promise<'sent' | 'got' | ''> {
  const mine: string = LS.get(PHOTO_KEY, '') || '', id: string = LS.get('bgPhotoId', '') || '';
  if (mine && (LS.get('photoNew', false) || !id)) {
    const r = await fetch(AT, { method: 'PUT', headers: { ...head, 'Content-Type': 'image/jpeg' }, body: new Blob([bytes(mine)], { type: 'image/jpeg' }), signal: wait() });
    if (!r.ok) throw new Error('your Money server couldn’t keep the background photo.');
    const now: string = (await r.json()).id;
    if (LS.get(PHOTO_KEY, '') !== mine) return '';      // another one was picked meanwhile: that one goes next
    LS.set('photoNew', false); LS.set('photoGot', now); LS.set('bgPhotoId', now);
    return now === id ? '' : 'sent';
  }
  if (LS.get('photoNew', false)) LS.set('photoNew', false);      // picked and cancelled
  if (!id || id === LS.get('photoGot', '')) return '';
  const r = await fetch(AT, { cache: 'no-store', headers: head, signal: wait() });
  if (!r.ok) return '';      // not there any more: this device stays as it is
  const url = asUrl(await r.arrayBuffer());
  if (LS.get('photoNew', false)) return '';
  LS.set(PHOTO_KEY, url); LS.set('photoNew', false);
  if (LS.get(PHOTO_KEY, '') !== url) throw new Error('there is no room for the background photo on this device.');
  LS.set('photoGot', r.headers.get('x-photo') || id);
  return 'got';
}
// Not synced any more: every device keeps the one it has, the server doesn't
export async function forgetPhoto() {
  LS.set('bgPhotoId', ''); LS.set('photoGot', ''); LS.set('photoNew', false);
  await fetch(AT, { method: 'DELETE', headers: head, signal: wait() }).catch(() => {});
}
