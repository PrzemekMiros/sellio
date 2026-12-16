import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { secureHtml } from '../scripts/build-security.mjs';
import security from '../netlify/edge-functions/security.js';

test('edge protection covers API errors and preserves OAuth no-referrer and no-store', async () => {
  const response = await security(new Request('https://sellnexo.pl/api/test'), { next: async () => Response.json({ error: 'Denied' }, { status: 401, headers: { 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' } }) });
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
test('hosting policy enforces anti-framing, MIME and referrer protection', async () => {
  const config = await readFile(new URL('../netlify.toml', import.meta.url), 'utf8');
  assert.match(config, /for = "\/\*"/);
  for (const header of ['X-Content-Type-Options = "nosniff"', 'X-Frame-Options = "DENY"', "frame-ancestors 'none'", 'Referrer-Policy', 'Permissions-Policy', 'Strict-Transport-Security']) assert.ok(config.includes(header));
});
