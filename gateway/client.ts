/* Who is asking. Normally the address of the connection. Behind a reverse proxy that is always the proxy, so list the proxy in
   TRUSTED_PROXIES (addresses or ranges, comma-separated) and the visitor's address is read from X-Forwarded-For instead.
   The header is ignored from anyone not listed: a visitor could otherwise make up an address and dodge the sign-in limit. */
import { BlockList, isIP } from 'node:net';

const plain = (a: string) => a.trim().replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, '').replace(/^\[(.*)\]$/, '$1');
export class Clients {
  private list = new BlockList(); readonly invalid: string[] = []; readonly any: boolean;
  constructor(proxies = '') {
    let n = 0;
    for (const p of proxies.split(',').map(x => x.trim()).filter(Boolean)) {
      const [addr, bits] = p.split('/'), v = isIP(addr);
      if (!v || (bits !== undefined && !(/^\d{1,3}$/.test(bits) && +bits <= (v === 4 ? 32 : 128)))) { this.invalid.push(p); continue; }
      const type = v === 4 ? 'ipv4' : 'ipv6'; n++;
      if (bits === undefined) this.list.addAddress(addr, type); else this.list.addSubnet(addr, +bits, type);
    }
    this.any = n > 0;
  }
  trusted(a: string) { const v = isIP(a); return !!v && this.list.check(a, v === 4 ? 'ipv4' : 'ipv6'); }
  // Each proxy adds the address it saw to the end, so read from the end and stop at the first one that isn't a listed proxy
  address(remote: string | undefined, forwarded: string | string[] | undefined): string {
    let at = plain(remote || '');
    if (!this.any || !this.trusted(at)) return at;
    const hops = String(forwarded || '').split(',').map(plain).filter(Boolean);
    while (hops.length && this.trusted(at)) { const h = hops.pop()!; if (!isIP(h)) break; at = h; }
    return at;
  }
}
