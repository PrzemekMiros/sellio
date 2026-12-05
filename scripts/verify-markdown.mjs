import assert from 'node:assert/strict';

const base = new URL(process.argv[2] || 'https://sellnexo.pl');
assert(['http:', 'https:'].includes(base.protocol));
const agents = ['Sellnexo-SEO-Check/1.0', 'Googlebot', 'bingbot', 'OAI-SearchBot'];
async function get(route, accept, agent) {
  const response = await fetch(new URL(route, base), {
    redirect: 'manual', headers: { Accept: accept, 'User-Agent': agent }, signal: AbortSignal.timeout(20000),
  });
  assert.equal(response.status, 200, `${route} (${accept}, ${agent}): HTTP ${response.status}`);
  return response;
}
// Test the homepage first so missing Markdown is reported even before sitemap deployment.
async function verify(route, agent) {
  for (const accept of ['text/markdown', 'text/html', 'text/markdown', '*/*', 'text/markdown;q=0, text/html']) {
    const response = await get(route, accept, agent);
    const markdown = accept === 'text/markdown';
    assert.match(response.headers.get('content-type') ?? '', markdown ? /^text\/markdown(?:;|$)/i : /^text\/html(?:;|$)/i,
      `${route}: wrong representation for ${accept}`);
    assert(response.headers.get('vary')?.split(',').some(value => value.trim().toLowerCase() === 'accept'), `${route}: missing Vary: Accept`);
    const body = await response.text();
    if (markdown) {
      assert.match(body, /^# .+/m);
      assert.match(body, /^Source: https:\/\/sellnexo\.pl\//);
      assert(!/<!doctype|<html\b|<script\b/i.test(body), `${route}: HTML fallback or challenge`);
      const tokens = response.headers.get('x-markdown-tokens');
      if (tokens !== null) assert.match(tokens, /^\d+$/, 'Invalid optional token count');
    } else {
      assert.match(body, /<html\b/i);
    }
  }
  console.log(`OK ${agent}: ${route} Markdown/HTML negotiation, HTTP 200, MIME and Vary`);
}
for (const agent of agents) await verify('/', agent);
const sitemap = await get('/sitemap.xml', 'application/xml', agents[0]);
assert.match(sitemap.headers.get('content-type') ?? '', /^(application|text)\/xml(?:;|$)/i);
const routes = [...(await sitemap.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, loc]) => new URL(loc).pathname);
assert(routes.length > 0);
for (const route of routes.filter(route => route !== '/')) await verify(route, agents[0]);
console.log('OK: public Markdown negotiation. Re-run the original AEO audit to confirm its score.');
