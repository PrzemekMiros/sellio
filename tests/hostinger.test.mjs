import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { httpServer } from '../backend/http-adapter.mjs';
import { staticHandler } from '../backend/static.mjs';

const appOrigin = 'https://app.sellnexo.pl', siteOrigin = 'https://sellnexo.pl';
test('panel negotiates build-time encodings and shares external Ant CSS across views', async () => {
  const panel = staticHandler({ root: 'dist-hostinger/panel/public', role: 'panel', appOrigin, siteOrigin });
  const get = (path, encoding, method = 'GET') => panel(new Request(appOrigin + path, {
    method, headers: { 'accept-encoding': encoding },
  }));
  const sheets = [];
  for (const path of ['/admin/produkty/lista', '/admin/zamowienia/lista/']) {
    const raw = await get(path, 'br;q=0, gzip;q=0');
    assert.equal(raw.headers.get('content-encoding'), null);
    assert.equal(raw.headers.get('cache-control'), 'no-store');
    const html = await raw.text();
    const links = [...html.matchAll(/data-panel-ant href="([^"]+)"/g)].map(match => match[1]);
    assert(links.length >= 2);
    sheets.push(links);
    for (const [encoding, expected, decode] of [['gzip, br', 'br', brotliDecompressSync], ['br;q=0.1, gzip', 'gzip', gunzipSync]]) {
      const body = await get(path, encoding);
      assert.equal(body.headers.get('content-encoding'), expected);
      assert.equal(body.headers.get('vary'), 'Accept-Encoding');
      assert.equal(decode(Buffer.from(await body.arrayBuffer())).toString(), html);
      const head = await get(path, encoding, 'HEAD');
      assert.equal(head.headers.get('content-encoding'), expected);
      assert.equal(head.body, null);
    }
  }
  assert.deepEqual(sheets[0].slice(0, 2), sheets[1].slice(0, 2));
  const shared = await get(sheets[0][0], 'br');
  assert.match(shared.headers.get('cache-control'), /immutable/);
  assert.equal(shared.headers.get('content-encoding'), 'br');
});
async function serve(t, handler, origin = appOrigin, options = {}) {
  const server = httpServer(handler, { origin, ...options });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${server.address().port}`;
}
test('HTTP adapter preserves body, authorization, idempotency and separate cookies; origin is trusted configuration', async t => {
  let observed;
  const base = await serve(t, async request => {
    observed = { url: request.url, body: await request.text(), auth: request.headers.get('authorization'), key: request.headers.get('idempotency-key') };
    const headers = new Headers(); headers.append('set-cookie', 'a=1; HttpOnly'); headers.append('set-cookie', 'b=2; Secure');
    return new Response('OK', { status: 201, headers });
  });
  const response = await fetch(`${base}/api/team?x=1`, { method: 'POST', body: 'żółć', headers: {
    authorization: 'Bearer test', 'idempotency-key': 'one', 'x-forwarded-host': 'evil.invalid', 'x-forwarded-proto': 'http',
  } });
  assert.equal(response.status, 201);
  assert.equal(await response.text(), 'OK');
  assert.deepEqual(observed, { url: `${appOrigin}/api/team?x=1`, body: 'żółć', auth: 'Bearer test', key: 'one' });
  assert.deepEqual(response.headers.getSetCookie(), ['a=1; HttpOnly', 'b=2; Secure']);
  assert.equal(response.headers.get('x-frame-options'), 'DENY');
});
test('HTTP adapter rejects excessive bodies before executing a handler', async t => {
  let calls = 0;
  const base = await serve(t, () => { calls++; return new Response('bad'); }, appOrigin, { maxBodyBytes: 4 });
  assert.equal((await fetch(base, { method: 'POST', body: '12345' })).status, 413);
  assert.equal(calls, 0);
});
test('separate built artifacts enforce public/panel ownership and preserve CSP, Markdown and assets', async t => {
  const root = resolve('dist-hostinger');
  await assert.rejects(access(`${root}/site/public/admin/index.html`));
  await assert.rejects(access(`${root}/panel/public/index.html`));
  const markdown = JSON.parse(await readFile(`${root}/site/markdown.json`, 'utf8'));
  const site = await serve(t, staticHandler({ root: `${root}/site/public`, role: 'site', appOrigin, siteOrigin, markdown }), siteOrigin);
  const panel = await serve(t, staticHandler({ root: `${root}/panel/public`, role: 'panel', appOrigin, siteOrigin }));
  const page = await fetch(site);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Content-Security-Policy/);
  const redirect = await fetch(`${site}/admin/zadania?tab=1`, { redirect: 'manual' });
  assert.equal(redirect.status, 308); assert.equal(redirect.headers.get('location'), `${appOrigin}/admin/zadania?tab=1`);
  const legacyAPI = await fetch(`${site}/v1/connector/events`, { method: 'POST', body: '{}', redirect: 'manual' });
  assert.equal(legacyAPI.status, 308);
  const md = await fetch(site, { headers: { accept: 'text/markdown' } });
  assert.match(md.headers.get('content-type'), /text\/markdown/);
  assert.equal(md.headers.get('vary'), 'Accept');
  assert.match(await md.text(), /^Source:/);
  const html = await fetch(`${panel}/admin/zadania`);
  assert.equal(html.status, 200); assert.equal(html.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.match(html.headers.get('cache-control'), /no-store/);
  const text = await html.text(); assert.match(text, /Centrum zadań/);
  const asset = text.match(/src="([^" ]+\.js)"/);
  assert.ok(asset);
  const assetResponse = await fetch(`${panel}${asset[1]}`);
  assert.equal(assetResponse.status, 200);
  assert.match(assetResponse.headers.get('cache-control'), /immutable/);
  assert.match(await (await fetch(`${panel}/robots.txt`)).text(), /Disallow: \//);
  assert.equal((await fetch(`${panel}/sitemap.xml`)).status, 404);
  assert.equal((await fetch(`${site}/.env`)).status, 404);
  assert.equal((await fetch(`${site}/%2e%2e%2fpackage.json`)).status, 400);
  assert.equal((await fetch(`${panel}/`, { redirect: 'manual' })).headers.get('location'), `${appOrigin}/admin/`);
  assert.equal((await fetch(`${panel}/cennik`, { redirect: 'manual' })).headers.get('location'), `${siteOrigin}/cennik`);
});
test('bundled API starts as a standalone Node server and keeps authentication plus OAuth subdomain redirects', async t => {
  const reserve = httpServer(() => new Response(), { origin: appOrigin }); reserve.listen(0, '127.0.0.1'); await once(reserve, 'listening');
  const port = reserve.address().port; await new Promise(resolve => reserve.close(resolve));
  const child = spawn(process.execPath, ['dist-hostinger/runtime/api.mjs'], { env: {
    ...process.env, PORT: String(port), APP_ORIGIN: appOrigin,
    PUBLIC_SUPABASE_URL: 'https://example.invalid', PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'test',
    SUPABASE_SECRET_KEY: 'test-server-key', SUPABASE_SERVICE_ROLE_KEY: '',
    ALLEGRO_CLIENT_ID: '', ALLEGRO_CLIENT_SECRET: '', EBAY_CLIENT_ID: '', EBAY_CLIENT_SECRET: '',
  }, stdio: 'pipe' });
  let logs = ''; child.stderr.on('data', data => { logs += data; });
  t.after(async () => { if (child.exitCode === null) { child.kill(); await once(child, 'exit'); } });
  const base = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let i = 0; i < 80; i++) {
    if (child.exitCode !== null) assert.fail(logs);
    try { if ((await fetch(`${base}/healthz`)).ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.ok(ready, logs);
  assert.equal((await fetch(`${base}/v1/admin/status`)).status, 401);
  assert.equal((await fetch(`${base}/api/account`)).status, 401);
  assert.equal((await fetch(`${base}/api/team`)).status, 401);
  assert.equal((await fetch(`${base}/v1/connector/connection`)).status, 401);
  assert.equal((await fetch(`${base}/.private/handlers/admin`)).status, 404);
  for (const provider of ['allegro', 'ebay']) {
    const response = await fetch(`${base}/api/${provider}/callback?code=secret`, { redirect: 'manual' });
    assert.equal(response.status, 303);
    assert.ok(response.headers.get('location').startsWith(`${appOrigin}/admin/integracje?`));
    assert.ok(response.headers.get('set-cookie').includes('__Host-'));
  }
  assert.ok(!logs.includes('code=secret'));
});
