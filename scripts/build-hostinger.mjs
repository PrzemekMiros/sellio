import { cp, mkdir, readFile, readdir, writeFile, rm } from 'node:fs/promises';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { resolve, relative, sep } from 'node:path';
import { build } from 'esbuild';
import pages from '../backend/generated/markdown.js';

// Dedicated disposable output only; never modify the original Astro output.
const output = resolve('dist-hostinger');
await rm(output, { recursive: true, force: true });
const source = resolve('dist');
for (const role of ['site', 'panel']) {
  const destination = resolve(output, role, 'public');
  await mkdir(destination, { recursive: true });
  await cp(source, destination, { recursive: true, filter: path => {
    const name = relative(source, path).split(sep).join('/');
    if (!name) return true;
    if (['site', 'panel'].includes(name)) return false;
    const privatePage = /^(admin|demo|logowanie)(\/|\.|$)/.test(name);
    if (role === 'site') return !privatePage;
    if (name.endsWith('.html')) return privatePage;
    return !['sitemap.xml', 'robots.txt', 'auth.md', '.well-known'].includes(name);
  } });
}
await writeFile(resolve(output, 'site/markdown.json'), JSON.stringify(pages));
// Build once, never compress on the request path. Keep variants outside public/.
const panel = resolve(output, 'panel/public');
const variants = resolve(output, 'panel/encoded');
// Only static, content-hashed entry points. Never prefetch documents or API data.
const navigation = {};
for (const route of ['produkty/lista', 'zamowienia/lista', 'allegro/oferty', 'ebay/oferty', 'integracje']) {
  const html = await readFile(resolve(panel, 'admin', route, 'index.html'), 'utf8');
  const css = [...html.matchAll(/data-panel-ant href="([^"]+)"/g)].map(match => match[1]);
  const scripts = [...html.matchAll(/<astro-island\b[^>]+>/g)]
    .filter(([tag]) => / client="(?:load|only)"/.test(tag))
    .map(([tag]) => tag.match(/component-url="([^"]+)"/)?.[1]);
  navigation[route] = [...css, ...scripts].filter(url => url && /^\/_astro\/[\w.-]+\.[\w-]{8,}\.(css|js)$/.test(url));
}
for (const name of await readdir(panel, { recursive: true })) {
  if (!/\.(?:html|css|m?js|svg)$/i.test(name)) continue;
  const file = resolve(panel, name);
  let raw = await readFile(file);
  if (name.endsWith('.html') && raw.includes('class="auth-pending admin-panel"')) {
    raw = Buffer.from(raw.toString().replace('<body ', '<body data-panel-assets=\'' + JSON.stringify(navigation) + '\' '));
    await writeFile(file, raw);
  }
  if (raw.length < 1024) continue;
  const destination = resolve(variants, name);
  await mkdir(resolve(destination, '..'), { recursive: true });
  await writeFile(destination + '.gz', gzipSync(raw));
  await writeFile(destination + '.br', brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }));
}
await build({ entryPoints: ['backend/api.ts', 'backend/worker.ts', 'backend/maintenance.ts'],
  outdir: resolve(output, 'runtime'), bundle: true, packages: 'external', platform: 'node',
  format: 'esm', target: 'node24', outExtension: { '.js': '.mjs' },
});
await cp('backend/public-search.mjs', resolve(output, 'public-search.mjs'));
await cp('backend/static.mjs', resolve(output, 'static.mjs'));
await cp('backend/http-adapter.mjs', resolve(output, 'http-adapter.mjs'));
// Keep the distributed static server self-contained.
const staticSource = await readFile(resolve(output, 'static.mjs'), 'utf8');
await writeFile(resolve(output, 'static.mjs'), staticSource.replace('./lib/markdown-negotiation.js', './markdown-negotiation.mjs'));
await cp('backend/lib/markdown-negotiation.js', resolve(output, 'markdown-negotiation.mjs'));
console.log('Hostinger: separate site, panel, API, worker and maintenance artifacts built.');
