import { cp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { resolve, relative, sep } from 'node:path';
import { build } from 'esbuild';
import pages from '../netlify/generated/markdown.js';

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
await build({ entryPoints: ['backend/api.ts', 'backend/worker.ts', 'backend/maintenance.ts'],
  outdir: resolve(output, 'runtime'), bundle: true, packages: 'external', platform: 'node',
  format: 'esm', target: 'node24', outExtension: { '.js': '.mjs' },
});
await cp('backend/static.mjs', resolve(output, 'static.mjs'));
await cp('backend/http-adapter.mjs', resolve(output, 'http-adapter.mjs'));
// Keep the runtime independent of the legacy source-directory name.
const staticSource = await readFile(resolve(output, 'static.mjs'), 'utf8');
await writeFile(resolve(output, 'static.mjs'), staticSource.replace('../netlify/lib/markdown-negotiation.js', './markdown-negotiation.mjs'));
await cp('netlify/lib/markdown-negotiation.js', resolve(output, 'markdown-negotiation.mjs'));
console.log('Hostinger: separate site, panel, API, worker and maintenance artifacts built.');
