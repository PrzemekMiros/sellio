import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { secureHtml } from '../scripts/build-security.mjs';
import { httpServer } from '../backend/http-adapter.mjs';

test('HTTP protection covers API errors and preserves OAuth no-referrer and no-store', async t => {
  const server = httpServer(() => Response.json({ error: 'Denied' }, {status:401,headers:{'Referrer-Policy':'no-referrer','Cache-Control':'no-store'}}), {origin:'https://app.sellnexo.pl'});
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(() => {server.closeAllConnections();server.close();});
  const response = await fetch('http://127.0.0.1:'+server.address().port+'/api/test');
  assert.equal(response.headers.get('strict-transport-security'),'max-age=31536000');
  assert.equal(response.headers.get('permissions-policy'),'camera=(), microphone=(), geolocation=()');
  assert.equal(response.status, 401);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('x-frame-options'), 'DENY');
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.deepEqual(await response.json(), { error: 'Denied' });
});

test('build CSP permits exact build-owned inline scripts, never arbitrary handlers or eval', () => {
  const script = '\nwindow.fixture = "Żółć";\n';
  const html = `<html><head><script>${script}</script><script src="/assets/app.js"></script></head><body></body></html>`;
  const output = secureHtml(html);
  const hash = createHash('sha256').update(script).digest('base64');
  assert.match(output, /<head><meta http-equiv="Content-Security-Policy"/);
  assert.ok(output.includes(`script-src 'self' 'sha256-${hash}'`));
  assert.ok(output.includes(`script-src-attr 'none'`));
  assert.ok(output.includes(`<script>${script}</script>`));
  assert.doesNotMatch(output.match(/script-src [^;]+/)[0], /unsafe-inline|unsafe-eval|https:/);
});
