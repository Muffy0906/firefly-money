// Bundles app/src into app/assets/js: boot.js (runs in <head> before first paint), app.js (the app; an ES module whose rarely used pages are split into a chunk, see pages/lazy.ts) and
// leaflet.js + leaflet.css (the map library, loaded when the map on Transactions opens).
// npm run build, or npm run watch to rebuild on every save while npm run demo is running.
// npm run build:demo builds the online demo into site/ instead: the same app plus demo.js, which answers
// the API calls in the browser with made-up data, as plain files for GitHub Pages (or any static host).
// GOATCOUNTER=<site code> adds GoatCounter visitor stats (cookie-free) to the demo; the Docker image never has them.
import * as esbuild from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const demo = process.argv.includes('--demo');
const options = {
  entryPoints: { boot: 'app/src/boot.ts', leaflet: 'app/src/vendor/leaflet.ts', es: 'app/src/locales/es.ts', de: 'app/src/locales/de.ts', it: 'app/src/locales/it.ts', fr: 'app/src/locales/fr.ts', 'zh-cn': 'app/src/locales/zh-cn.ts', 'zh-tw': 'app/src/locales/zh-tw.ts', ...(demo ? { demo: 'app/src/demo/demo.ts' } : {}) },
  outdir: demo ? 'site/assets/js' : 'app/assets/js',
  bundle: true,
  jsx: 'automatic', jsxImportSource: 'preact',      // .tsx components render to HTML strings (core/view.ts)
  minify: true,
  sourcemap: 'linked',
  format: 'iife',
  target: 'es2020',
  loader: { '.png': 'dataurl' },   // the few pictures leaflet.css uses
  logLevel: 'info',
};

// app.js is an ES module with the rarely visited pages split into chunks (router.ts LAZY); the rest stay plain scripts
const appOptions = { ...options, entryPoints: { app: 'app/src/main.ts' }, format: 'esm', splitting: true, chunkNames: 'chunk-[hash]' };
const build = async () => { await esbuild.build(options); await esbuild.build(appOptions); };

if (demo) {
  rmSync('site', { recursive: true, force: true });
  await build();
  cpSync('app/assets/money.css', 'site/assets/money.css');
  cpSync('docs/icon.svg', 'site/icon.svg');
  cpSync('app/assets/icons', 'site/assets/icons', { recursive: true });
  cpSync('app/assets/fonts', 'site/assets/fonts', { recursive: true });
  // Search and sharing: the demo is public, so it gets a description for results, a share picture and a sitemap
  const home = 'https://muffy0906.github.io/firefly-money/';
  const blurb = 'Live demo of Money, a fast, private dashboard for Firefly III, with made-up data. Try the budgets, forecasts and two dozen themes.';
  writeFileSync('site/robots.txt', `User-agent: *\nAllow: /\nSitemap: ${home}sitemap.xml\n`);
  writeFileSync('site/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n<url><loc>${home}</loc></url>\n<url><loc>${home}privacy.html</loc></url>\n</urlset>\n`);
  writeFileSync('site/404.html', readFileSync('app/404.html', 'utf8').replace('href="/icon.svg"', 'href="/firefly-money/icon.svg"').replace('<a href="/">', '<a href="/firefly-money/">'));
  writeFileSync('site/privacy.html', readFileSync('app/privacy.html', 'utf8').replace('href="/icon.svg"', 'href="icon.svg"').replace('href="/"', 'href="./"')
    .replace('<!--DEMO-->', '<p>This demo runs entirely in your browser with made-up data. For today\'s exchange rates your browser asks Frankfurter, sending only currency codes. Nothing you do here is sent anywhere' + (process.env.GOATCOUNTER ? ', apart from a cookie-free page-view count (GoatCounter: no personal data, no cookies).' : '.') + '</p>'));
  // The server's Content-Security-Policy, so the demo runs under the same rules
  // (frame-ancestors only works as a header, so it's left out of the <meta> version)
  let csp = (await import('./gateway/csp.ts')).CSP.split('; ').filter(d => !d.startsWith('frame-ancestors')).join('; ');
  // The demo has no server to relay exchange rates, so the browser asks Frankfurter itself (app/src/demo/demo.ts)
  csp = csp.replace("connect-src 'self'", "connect-src 'self' https://api.frankfurter.dev");
  // Visitor stats: the script comes from gc.zgo.at and reports to <code>.goatcounter.com (by beacon, or an image if that fails)
  const gc = (process.env.GOATCOUNTER || '').trim().toLowerCase();
  if (gc && !/^[a-z0-9-]+$/.test(gc)) throw new Error(`GOATCOUNTER should be a site code like "my-site", not "${gc}"`);
  const gcHost = `https://${gc}.goatcounter.com`;
  if (gc) csp = csp.replace("script-src 'self'", "script-src 'self' https://gc.zgo.at")
    .replace("connect-src 'self'", `connect-src 'self' ${gcHost}`).replace("img-src 'self'", `img-src 'self' ${gcHost}`);
  const version = 'demo · ' + new Date().toISOString().slice(0, 10);
  const page = readFileSync('app/index.html', 'utf8')
    .replaceAll('${MONEY_VERSION}', version)
    .replace('<meta name="robots" content="noindex">', `<meta name="robots" content="index,follow">
<link rel="canonical" href="${home}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Money"><meta property="og:title" content="Money: a dashboard for Firefly III">
<meta property="og:description" content="${blurb}"><meta property="og:url" content="${home}"><meta property="og:image" content="${home}assets/icons/og-image.png">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Money's Overview page in the Frosted glass theme">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${home}assets/icons/og-image.png">`)
    .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${blurb}">`)
    .replace(/<link rel="manifest"[^>]*>\n/, '')                    // no install-as-app in the demo
    .replaceAll('href="/', 'href="').replaceAll('src="/', 'src="')  // GitHub Pages serves the site from /<repo>/
    .replace('<script src="assets/js/boot.js', `<meta http-equiv="Content-Security-Policy" content="${csp}">
<style>.demo-badge { position: fixed; left: 50%; transform: translateX(-50%); bottom: 12px; white-space: nowrap; z-index: 50; padding: 6px 12px; border-radius: 999px; font: 600 12px/1.4 system-ui, sans-serif;
  background: #1c1c1e; color: #fff; border: 1px solid rgba(255,255,255,.22); text-decoration: none; box-shadow: 0 4px 14px rgba(0,0,0,.3); }
  @media (max-width: 900px) { .demo-badge { left: 50%; transform: translateX(-50%); bottom: calc(96px + env(safe-area-inset-bottom)); } }
  #undo:not([hidden]) ~ .demo-badge, #toast.show ~ .demo-badge { visibility: hidden; }
  .phone-try { position: fixed; right: 96px; bottom: 28px; z-index: 50; padding: 8px 16px; border-radius: 999px; font: 600 13px/1.4 system-ui, sans-serif; cursor: pointer;
    background: #1c1c1e; color: #fff; border: 1px solid rgba(255,255,255,.22); box-shadow: 0 4px 14px rgba(0,0,0,.3); }
  html dialog.phone-demo[open] { display: flex; flex-direction: column; align-items: center; gap: 12px; max-width: none; max-height: none; padding: 0; border: 0 !important; background: none !important; box-shadow: none !important; backdrop-filter: none !important; -webkit-backdrop-filter: none !important; overflow: visible; }
  .phone-demo::backdrop { background: rgba(10,10,12,.72); }
  .phone-demo button { order: 1; padding: 8px 16px; border-radius: 999px; font: 600 13px/1.4 system-ui, sans-serif; cursor: pointer; background: #fff; color: #1c1c1e; border: 0; }
  .phone-demo iframe { box-sizing: content-box; width: 390px; height: min(844px, calc(100vh - 128px)); height: min(844px, calc(100dvh - 128px)); border: 10px solid #1c1c1e; border-radius: 44px; background: #1c1c1e; box-shadow: 0 0 0 1px rgba(255,255,255,.22), 0 24px 60px rgba(0,0,0,.5); }
  .phone-framed, .phone-framed * { scrollbar-width: none; }
  .phone-framed ::-webkit-scrollbar { display: none; }           /* no bar takes room in the frame, as on a phone */
  @media (max-width: 900px) { .phone-try { display: none; } }
  @media print { .phone-try { display: none; } }
  #undo:not([hidden]) ~ .phone-try, #toast.show ~ .phone-try { visibility: hidden; }
  body .ld.ld { bottom: calc(68px + env(safe-area-inset-bottom, 0px)); }
  @media (max-width: 900px) { body .ld.ld { bottom: calc(132px + env(safe-area-inset-bottom, 0px)); } }</style>
<script src="assets/js/demo.js"></script>
${gc ? `<script data-goatcounter="${gcHost}/count" async src="https://gc.zgo.at/count.js"></script>\n` : ''}<script src="assets/js/boot.js`);
  mkdirSync('site', { recursive: true });
  writeFileSync('site/index.html', page);
  writeFileSync('site/.nojekyll', '');
} else if (process.argv.includes('--watch')) { await (await esbuild.context(options)).watch(); await (await esbuild.context(appOptions)).watch(); }
else { rmSync('app/assets/js', { recursive: true, force: true }); await build(); }
