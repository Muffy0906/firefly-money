// What a browser is called, from its user agent: in Settings → Privacy & devices (gateway/devices.ts) and next to the last sync (features/sync.ts)
export function deviceName(ua: string | undefined): string {
  const u = ua || '';
  const os = /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android' : /CrOS/.test(u) ? 'ChromeOS' : /Windows/.test(u) ? 'Windows' : /Macintosh|Mac OS X/.test(u) ? 'Mac' : /Linux/.test(u) ? 'Linux' : '';
  const br = /Edg(e|A|iOS)?\//.test(u) ? 'Edge' : /OPR\//.test(u) ? 'Opera' : /SamsungBrowser\//.test(u) ? 'Samsung Internet'
    : /Firefox\/|FxiOS\//.test(u) ? 'Firefox' : /Chrome\/|CriOS\//.test(u) ? 'Chrome'
    : /Safari\/|AppleWebKit\//.test(u) ? (/Version\//.test(u) || !/iPhone|iPad/.test(u) ? 'Safari' : 'Home Screen app') : '';
  return br && os ? br + ' on ' + os : br || os || 'Unknown device';
}
