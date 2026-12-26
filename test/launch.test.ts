import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const index = readFileSync('app/index.html', 'utf8');
const manifest = JSON.parse(readFileSync('gateway/static/manifest.webmanifest', 'utf8'));
const docker = readFileSync('Dockerfile', 'utf8');
const dockerignore = readFileSync('.dockerignore', 'utf8');
const build = readFileSync('build.mjs', 'utf8');
const imgs = [...(readFileSync('app/src/core/logo.ts', 'utf8') + readFileSync('app/src/core/dom.ts', 'utf8')).matchAll(/<img\b[^>]*>/g)].map(m => m[0]).filter(t => t.includes('src='));

describe('launch checklist', () => {
  it('page has description, noindex (private app), icon set and a privacy link', () => {
    expect(index).toMatch(/<meta name="description" content="[^"]{40,}"/);
    expect(index).toContain('<meta name="robots" content="noindex">');
    for (const f of ['favicon-32', 'apple-touch-icon']) expect(index).toContain(`/assets/icons/${f}.png`);
    expect(index).toContain('href="/privacy.html"');
  });
  it('manifest lists PNG icons', () => {
    const icons = manifest.icons.map((i: { src: string }) => i.src);
    for (const size of [192, 512]) expect(icons).toContain(`/assets/icons/icon-${size}.png`);
  });
  it('the image ships the page, its 404 and the privacy page (the server gives them out: gateway/gateway.test.ts)', () => {
    for (const f of ['index.html', '404.html', 'privacy.html']) {
      expect(docker).toContain(`app/${f}`);
      expect(dockerignore).toContain(`!app/${f}`);
    }
  });
  it('demo build adds social tags, robots.txt, sitemap and a 404', () => {
    for (const k of ['og:image', 'twitter:card', 'sitemap.xml', 'site/404.html', 'index,follow']) expect(build).toContain(k);
  });
  it('every <img> has alt text', () => {
    expect(imgs.length).toBeGreaterThan(0);
    for (const i of imgs) expect(i).toContain('alt=');
  });
});
