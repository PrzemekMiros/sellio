import { staticHandler } from '../backend/static.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const route = '/.well-known/poppy.json';
const normalize = hostname => hostname.toLowerCase().replace(/^www\./, '');
function verify(text, hostname = 'sellnexo.pl') {
  const data = JSON.parse(text);
  assert.equal(data.protocol_version, '0.1', 'Version pinned to the supplied AEO check');
  assert.equal(data.organization?.name, 'Sellnexo');
  assert.equal(data.organization?.domain, 'sellnexo.pl');
  assert.equal(normalize(data.organization.domain), normalize(hostname), 'Organization domain must match the requested hostname');
  assert.deepEqual(data.web, {}, 'Only public website discovery is currently supported');
  assert.deepEqual(Object.keys(data).sort(), ['organization', 'protocol_version', 'web'], 'Review implementation before advertising API, agent or authentication support');
}
const remote = process.argv[2];
if (remote) {
  const base = new URL(remote);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
  assert(base.protocol === 'https:' || (local && base.protocol === 'http:'), 'Public discovery must use HTTPS');
  for (const agent of ['Sellnexo-SEO-Check/1.0', 'OAI-SearchBot', 'Claude-SearchBot']) {
    const response = await fetch(new URL(route, base), {
      redirect: 'manual', headers: { Accept: 'application/json', 'User-Agent': agent }, signal: AbortSignal.timeout(20000),
    });
    // Stricter than the audit: require the canonical resource directly, with no redirects.
    assert.equal(response.status, 200, `${route} (${agent}): HTTP ${response.status}; location=${response.headers.get('location')}`);
    assert.match(response.headers.get('content-type') ?? '', /^application\/json(?:;|$)/i);
    verify(await response.text(), local ? 'sellnexo.pl' : base.hostname);
    console.log(`OK ${agent}: poppy.json HTTP 200 JSON; website-only 0.1; domain binding${local ? ' (canonical domain checked locally)' : ''}`);
  }
} else {
  const source = await readFile(`public${route}`, 'utf8');
  const built = await readFile(`dist${route}`, 'utf8');
  assert.equal(built, source, 'Poppy discovery must be included in the deployed artifact');
  verify(built);
  const response = await staticHandler({ root: 'dist', role: 'site', appOrigin: 'https://app.sellnexo.pl', siteOrigin: 'https://sellnexo.pl' })(new Request('https://sellnexo.pl/.well-known/poppy.json'));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
  console.log('OK: Poppy website-only 0.1 discovery, canonical domain and server MIME configuration');
}
