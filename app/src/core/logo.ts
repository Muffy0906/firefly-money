import { brandSite } from './brands';
import { html } from './html';
import { LS } from './helpers';

/* ---------- Logos ----------
   A payee's or account's logo is the icon of its website. Money knows the websites of well-known shops, banks and services
   (core/brands.ts); any other payee has one only when its website is typed in (LS logoSites, by lower-case name; '' = no logo),
   so what a payee is called is never sent anywhere. The browser only ever asks this server (/api/logo/<domain>), which fetches
   the icon and caches it, so the page's security policy stays 'self' and no other site sees who you pay. A logo that doesn't
   exist falls back to the monogram underneath it. */
// What a card reader or payment service puts before the name ("SQ *BEAN THERE COFFEE")
const NOISE = /^(sq|tst|pos|ach|dd|pp|paypal|aplpay|sp|py|ic|in|web|pmt)\s*\*\s*|^(sq|tst)\s+/i;
const failed = new Set<string>();
document.addEventListener('error', e => {
  const t = e.target as HTMLElement;
  if (t instanceof HTMLImageElement && t.classList.contains('logo')) { failed.add(t.dataset.d || ''); t.remove(); }
}, true);
// Shown only once it has loaded, so a slow or missing logo never hides the monogram behind a blank square
document.addEventListener('load', e => { const t = e.target as HTMLElement; if (t instanceof HTMLImageElement && t.classList.contains('logo')) t.classList.add('ok'); }, true);

export const logosOn = () => LS.get('logos', true) !== false;
const key = (name: string) => String(name).trim().toLowerCase();
export function logoDomain(name: string): string {
  const set = LS.get('logoSites', {})[key(name)];
  return set !== undefined ? set : knownSite(name);
}
// Remembers the website set in the account form (only when it isn't the one Money knows), under its new name
export function setLogoSite(name: string, site: string, oldName = '') {
  const m = { ...LS.get('logoSites', {}) };
  delete m[key(oldName)]; delete m[key(name)];
  if (site !== knownSite(name)) m[key(name)] = site;
  failed.delete(site);
  LS.set('logoSites', m);
}
const knownSite = (name: string) => brandSite(String(name).trim().replace(NOISE, ''));
// The <img> to put over a monogram, or nothing
export function logoImg(name: string) {
  if (!logosOn()) return '';
  const d = logoDomain(name);
  return d && !failed.has(d) ? html`<img class="logo" src="api/logo/${d}" data-d="${d}" alt="" loading="lazy" decoding="async">` : '';
}
