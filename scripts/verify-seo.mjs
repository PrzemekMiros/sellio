import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { aiAgents, verifyRobots } from './lib/robots-policy.mjs';

const origin = 'https://sellnexo.pl';
const remote = process.argv[2];
const excluded = /^\/(?:admin|demo|logowanie|api|\.netlify)(?:\/|$)/;
// Google-Extended is a robots usage-control token, not a crawler HTTP identity.
const agents = ['Sellnexo-SEO-Check/1.0', 'Googlebot', 'bingbot', ...aiAgents.filter(agent => agent !== 'Google-Extended')];
const decodeXml = value => value.replace(/&(amp|lt|gt|quot|apos);/g, (_, key) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[key]));
const hasNoindex = html => /<meta\b(?=[^>]*\bname=["']robots["'])(?=[^>]*\bcontent=["'][^"']*noindex)[^>]*>/i.test(html);
function verifyCanonical(html, loc) {
  const tag = html.match(/<link\b(?=[^>]*\brel=["']canonical["'])[^>]*>/i)?.[0];
  const href = tag?.match(/\bhref=["']([^"']+)["']/i)?.[1];
  assert.equal(href, loc, `Canonical differs from sitemap: ${loc}`);
}

function verifySitemap(text) {
  assert.match(text, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(text, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.match(text, /<\/urlset>\s*$/);
  const urls = [...text.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => decodeXml(match[1]));
  assert(urls.length > 0 && urls.length <= 50000, 'Invalid sitemap URL count');
  assert.equal(new Set(urls).size, urls.length, 'Duplicate URLs');
  assert.equal((text.match(/<url>/g) ?? []).length, urls.length, 'Each URL entry needs one loc');
  for (const loc of urls) {
    const url = new URL(loc);
    assert.equal(url.origin, origin, 'Use the canonical HTTPS origin');
    assert(!url.search && !url.hash, 'Exclude query strings and fragments');
    assert(!excluded.test(url.pathname), `Non-public URL: ${loc}`);
    assert(url.pathname.endsWith('/'), `Missing canonical trailing slash: ${loc}`);
  }
  assert(urls.includes(`${origin}/`), 'Missing home page');
  assert(urls.includes(`${origin}/poradnik/`), 'Missing guide archive');
  return urls;
}
async function get(url, agent) {
  const response = await fetch(url, { redirect: 'manual', headers: { 'User-Agent': agent }, signal: AbortSignal.timeout(20000) });
  assert.equal(response.status, 200, `${url} (${agent}): HTTP ${response.status}; location=${response.headers.get('location')}`);
  return response;
}
if (remote) {
  const base = new URL(remote);
  assert(['https:', 'http:'].includes(base.protocol));
  let urls;
  for (const agent of agents) {
    const robots = await get(new URL('/robots.txt', base), agent);
    assert.match(robots.headers.get('content-type') ?? '', /^text\/plain(?:;|$)/i);
    verifyRobots(await robots.text());
    const sitemap = await get(new URL('/sitemap.xml', base), agent);
    assert.match(sitemap.headers.get('content-type') ?? '', /^(application|text)\/xml(?:;|$)/i);
    urls = verifySitemap(await sitemap.text());
    console.log(`OK ${agent}: robots.txt 200 text/plain; sitemap.xml 200 XML`);
  }
  for (const loc of urls) {
    const response = await get(new URL(new URL(loc).pathname, base), agents[0]);
    assert.match(response.headers.get('content-type') ?? '', /^text\/html(?:;|$)/i);
    assert(!/noindex/i.test(response.headers.get('x-robots-tag') ?? ''), `Noindex header: ${loc}`);
    const html = await response.text();
    assert(!hasNoindex(html), `Noindex page: ${loc}`);
    verifyCanonical(html, loc);
  }
  console.log(`OK: ${urls.length} public sitemap pages return HTTP 200 without redirects.`);
} else {
  verifyRobots(await readFile('dist/robots.txt', 'utf8'));
  const urls = verifySitemap(await readFile('dist/sitemap.xml', 'utf8'));
  const expected = [];
  async function visit(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) await visit(file);
      else if (entry.name === 'index.html') {
        const relative = path.relative('dist', directory).split(path.sep).join('/');
        const route = relative ? `/${relative}/` : '/';
        const html = await readFile(file, 'utf8');
        if (/^\/(admin|demo|logowanie)(\/|$)/.test(route)) {
          assert(hasNoindex(html), `Private page must have noindex: ${route}`);
        }
        if (!excluded.test(route)) {
          assert(!hasNoindex(html), `Public page must allow indexing: ${route}`);
          const loc = new URL(route, origin).href;
          verifyCanonical(html, loc);
          expected.push(loc);
        }
      }
    }
  }
  await visit('dist');
  assert.deepEqual([...urls].sort(), expected.sort(), 'Sitemap must match all public built pages');
  console.log(`OK: robots.txt and sitemap.xml; ${urls.length} public pages, no private paths.`);
}
