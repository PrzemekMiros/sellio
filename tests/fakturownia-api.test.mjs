import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakturowniaOrigin, fakturowniaRead } from '../backend/lib/fakturownia.ts';
test('account URL allows only a direct HTTPS Fakturownia tenant', () => {
  assert.equal(fakturowniaOrigin('https://my-company.fakturownia.pl/'), 'https://my-company.fakturownia.pl');
  for (const url of ['http://my-company.fakturownia.pl', 'https://evil.test', 'https://fakturownia.pl.evil.test', 'https://a.b.fakturownia.pl', 'https://user:pass@my-company.fakturownia.pl', 'https://my-company.fakturownia.pl/path', 'https://my-company.fakturownia.pl/?api_token=x']) assert.throws(() => fakturowniaOrigin(url));
});
test('token stays in Authorization; provider redirects cannot forward it', async () => {
  await fakturowniaRead({ site_url: 'https://test.fakturownia.pl', api_token: 'fixture-secret' }, '/invoices.json?page=1', async (url, init) => {
    assert.equal(String(url), 'https://test.fakturownia.pl/invoices.json?page=1');
    assert.equal(init.headers.Authorization, 'Bearer fixture-secret');
    assert.equal(init.redirect, 'error');
    return Response.json([]);
  });
});
test('provider errors never expose provider bodies or credential-bearing URLs', async () => {
  await assert.rejects(() => fakturowniaRead({ site_url: 'https://test.fakturownia.pl', api_token: 'fixture-secret' }, '/invoices.json', async () => new Response('fixture-secret', { status: 401 })), error => !error.message.includes('fixture-secret') && error.status === 502);
  await assert.rejects(() => fakturowniaRead({ site_url: 'https://test.fakturownia.pl', api_token: 'fixture-secret' }, '/invoices.json', async () => { throw new Error('fixture-secret'); }), error => !error.message.includes('fixture-secret') && error.status === 504);
});
test('arbitrary API endpoints are refused before network access', async () => {
  let called = false;
  await assert.rejects(() => fakturowniaRead({ site_url: 'https://test.fakturownia.pl', api_token: 'fixture-secret' }, '/users.json', async () => { called = true; return Response.json([]); }));
  assert.equal(called, false);
});
