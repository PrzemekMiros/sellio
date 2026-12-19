import { staticHandler } from '../backend/static.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

function verify(text) {
  assert.match(text, /^# Sellnexo/m);
  assert.match(text, /^Status: manual-owner-setup$/m);
  assert.match(text, /https:\/\/sellnexo\.pl\/docs\//);
  assert.match(text, /X-Sellio-Store-Id: <STORE_ID>/);
  assert(!/<!doctype|<html\b/i.test(text), 'auth.md must not be an HTML fallback');
}
const remote = process.argv[2];
if (remote) {
  const base = new URL(remote);
  assert(['https:', 'http:'].includes(base.protocol));
  for (const agent of ['Sellnexo-SEO-Check/1.0', 'OAI-SearchBot', 'Claude-SearchBot']) {
    const response = await fetch(new URL('/auth.md', base), {
      redirect: 'manual', headers: { Accept: 'text/markdown', 'User-Agent': agent }, signal: AbortSignal.timeout(20000),
    });
    assert.equal(response.status, 200, `auth.md (${agent}): HTTP ${response.status}`);
    assert.match(response.headers.get('content-type') ?? '', /^text\/markdown(?:;|$)/i);
    verify(await response.text());
    console.log(`OK ${agent}: auth.md HTTP 200 text/markdown without redirect`);
  }
} else {
  const source = await readFile('public/auth.md', 'utf8');
  const built = await readFile('dist/auth.md', 'utf8');
  assert.equal(built, source);
  verify(built);
  const response = await staticHandler({ root: 'dist', role: 'site', appOrigin: 'https://app.sellnexo.pl', siteOrigin: 'https://sellnexo.pl' })(new Request('https://sellnexo.pl/auth.md'));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'text/markdown; charset=utf-8');
  console.log('OK: auth.md artifact and MIME configuration');
}
console.log('Scope: manual integration documentation only; agent registration/OAuth protocol is not implemented.');
