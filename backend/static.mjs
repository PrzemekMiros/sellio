import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { httpServer, listen } from './http-adapter.mjs';
import { wantsMarkdown } from './lib/markdown-negotiation.js';

const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif',
  '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.zip': 'application/zip', '.pdf': 'application/pdf', '.csv': 'text/csv; charset=utf-8',
};
const panelPath = path => /^\/(admin|demo|logowanie)(\/|$)/.test(path);
const apiPath = path => /^\/(api|v1)(\/|$)/.test(path);

export function staticHandler({ root, role, appOrigin, siteOrigin, markdown = {} }) {
  root = resolve(root);
  return async request => {
    const url = new URL(request.url);
    let path;
    try { path = decodeURIComponent(url.pathname); } catch { return new Response(null, { status: 400 }); }
    const headers = role === 'panel' ? { 'x-robots-tag': 'noindex, nofollow', 'cache-control': 'no-store' } : {};
    const redirect = target => new Response(null, { status: 308, headers: { ...headers, location: target, 'cache-control': 'no-store' } });
    if (path === '/healthz') return Response.json({ ok: true });
    if (path.includes('\\') || path.includes('\0') || path.split('/').includes('..')) return new Response(null, { status: 400 });
    if (role === 'site' && (panelPath(path) || apiPath(path))) return redirect(`${appOrigin}${url.pathname}${url.search}`);
    if (role === 'panel' && path === '/') return redirect(`${appOrigin}/admin/`);
    if (role === 'panel' && path === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n', { headers: { ...headers, 'content-type': types['.txt'] } });
    if (role === 'panel' && path === '/sitemap.xml') return new Response(null, { status: 404, headers });
    if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405, headers: { ...headers, allow: 'GET, HEAD' } });
    if (apiPath(path)) return new Response(null, { status: 404, headers });
    if (path.split('/').some(part => part.startsWith('.') && part !== '.well-known')) return new Response(null, { status: 404, headers });
    const canonical = path.endsWith('/') ? path : `${path}/`;
    if (role === 'site' && Object.hasOwn(markdown, canonical)) {
      headers.vary = 'Accept'; headers['cache-control'] = 'no-store';
      if (wantsMarkdown(request.headers.get('accept') || '')) {
        return new Response(request.method === 'HEAD' ? null : markdown[canonical], { headers: {
          ...headers, 'content-type': types['.md'], 'content-language': 'pl',
          link: '</docs/>; rel="service-doc"; type="text/html"',
        } });
      }
    }
    const relative = path.replace(/^\/+/, '');
    for (const candidate of [relative, `${relative.replace(/\/$/, '')}/index.html`, `${relative}.html`]) {
      const file = resolve(root, candidate || 'index.html');
      if (!file.startsWith(`${root}${sep}`)) continue;
      try {
        const info = await stat(file);
        if (!info.isFile()) continue;
        // All served files are immutable build artifacts, not user uploads.
        const extension = extname(file).toLowerCase();
        if (role === 'site' && extension === '.html' && !path.endsWith('/') && !path.endsWith('.html')) {
          return redirect(`${siteOrigin}${url.pathname}/${url.search}`);
        }
        return new Response(request.method === 'HEAD' ? null : await readFile(file), { headers: {
          ...headers,
          'cache-control': /^\/_astro\/[^/]+\.[\w-]{8,}\.(?:js|css|woff2?|png|webp|svg)$/.test(path) ? 'public, max-age=31536000, immutable' : headers['cache-control'] || 'no-cache', 'content-type': types[extension] || 'application/octet-stream',
          ...(path === '/' ? { link: '</docs/>; rel="service-doc"; type="text/html"' } : {}),
        } });
      } catch (error) { if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error; }
    }
    // Marketing links in the panel keep working without duplicating public HTML.
    if (role === 'panel' && !panelPath(path) && !extname(path)) return redirect(`${siteOrigin}${url.pathname}${url.search}`);
    return new Response('Nie znaleziono strony', { status: 404, headers });
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const role = process.env.WEB_ROLE;
  if (!['site', 'panel'].includes(role)) throw new Error('WEB_ROLE must be site or panel');
  const root = resolve(process.env.STATIC_ROOT || 'public');
  const appOrigin = process.env.APP_ORIGIN || 'https://app.sellnexo.pl';
  const siteOrigin = process.env.SITE_ORIGIN || 'https://sellnexo.pl';
  const markdown = role === 'site' ? JSON.parse(await readFile(resolve(root, '../markdown.json'), 'utf8')) : {};
  listen(httpServer(staticHandler({ root, role, appOrigin, siteOrigin, markdown }), {
    origin: role === 'site' ? siteOrigin : appOrigin,
  }), Number(process.env.PORT || 8080));
}
