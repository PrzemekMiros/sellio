import { staticHandler } from '../backend/static.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const expected = '</docs/>; rel="service-doc"; type="text/html"';
const remote = process.argv[2];

function verifyDocument(html) {
  assert.match(html, /<html\b/i, 'Documentation must be HTML');
  assert.match(html, /\/wp-json\//, 'Expected integration documentation, not a login or fallback page');
}

if (remote) {
  const base = new URL(remote);
  assert(['https:', 'http:'].includes(base.protocol));
  for (const agent of ['Sellnexo-SEO-Check/1.0', 'Googlebot', 'bingbot', 'OAI-SearchBot']) {
    async function get(route) {
      const url = new URL(route, base);
      const response = await fetch(url, {
        redirect: 'manual', headers: { 'User-Agent': agent }, signal: AbortSignal.timeout(20000),
      });
      assert.equal(response.status, 200, `${url} (${agent}): HTTP ${response.status}`);
      assert.match(response.headers.get('content-type') ?? '', /^text\/html(?:;|$)/i);
      return response;
    }
    const home = await get('/');
    // Match our complete link-value while permitting other Link values from the CDN.
    const header = home.headers.get('link') ?? '';
    assert(header.split(/,\s*(?=<)/).some(value => value.trim() === expected),
      `Missing expected homepage Link header (${agent}): ${header || '(absent)'}`);
    await home.body?.cancel();
    const docs = await get('/docs/');
    verifyDocument(await docs.text());
    console.log(`OK ${agent}: homepage Link; /docs/ HTTP 200 text/html, no redirect`);
  }
} else {
  const response = await staticHandler({ root: 'dist', role: 'site', appOrigin: 'https://app.sellnexo.pl', siteOrigin: 'https://sellnexo.pl' })(new Request('https://sellnexo.pl/'));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('link'), expected);
  verifyDocument(await readFile('dist/docs/index.html', 'utf8'));
  console.log('OK: Static server homepage Link and built documentation. HTTP headers require deployment verification.');
}
