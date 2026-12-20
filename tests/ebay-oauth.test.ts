import { test, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';

const records = new Map<string, unknown>();
mock.module('../backend/lib/app-store.ts', { namedExports: { getStore: () => ({
  get: async (key: string) => structuredClone(records.get(key) ?? null),
  getWithMetadata: async (key: string) => records.has(key) ? { data: structuredClone(records.get(key)), etag: 'inspected-version' } : null,
  list: async function* ({ prefix }: { prefix: string }) { yield { blobs: [...records.keys()].filter(key => key.startsWith(prefix)).map(key => ({ key })) }; },
  setJSON: async (key: string, data: unknown) => { records.set(key, structuredClone(data)); },
  delete: async (key: string) => { records.delete(key); },
}) } });

const { EbayOAuth } = await import('../backend/lib/ebay-oauth.ts');
const { default: callbackHandler } = await import('../backend/handlers/ebay-callback.mts');
let requests: { url: string; init?: RequestInit }[] = [];
let response: (url: string, init?: RequestInit) => Promise<Response>;

beforeEach(() => {
  records.clear(); requests = [];
  process.env.EBAY_CLIENT_ID = 'sellio-production-client';
  process.env.EBAY_CLIENT_SECRET = 'server-only-secret';
  delete process.env.EBAY_ENVIRONMENT;
  process.env.EBAY_RUNAME = 'Sellio-SellioProd-PRD-abcdef';
  process.env.EBAY_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString('base64');
  response = async url => url.includes('/identity/v1/oauth2/token')
    ? Response.json({ access_token: 'access-secret', refresh_token: 'refresh-secret', expires_in: 7200 })
    : Response.json({ userId: 'ebay-user-id', username: 'sellio_shop', accountType: 'BUSINESS', registrationMarketplaceId: 'EBAY_PL' });
});

const service = () => new EbayOAuth((async (url: string, init?: RequestInit) => {
  requests.push({ url, init }); return response(url, init);
}) as typeof fetch);

test('deletion identifies all matching encrypted profiles, not another seller, and includes inspected versions', async () => {
  const client=service();
  await client.callback((await begin(client,'owner-1')).request);
  await client.callback((await begin(client,'owner-2')).request);
  response=async url=>url.includes('/token')?Response.json({access_token:'other',refresh_token:'other',expires_in:7200}):Response.json({userId:'different-seller',username:'other'});
  await client.callback((await begin(client,'owner-3')).request);
  assert.deepEqual(await client.deletionTargets('ebay-user-id'),[
    {key:'account:owner-1',version:'inspected-version'}, {key:'account:owner-2',version:'inspected-version'},
  ]);
  assert.deepEqual(await client.deletionTargets('not-connected'),[]);
  assert.match((records.get('account:owner-1') as any).subjectHash,/^[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(records.get('account:owner-1')).includes('ebay-user-id'),false);
});

test('inventory offers require the connected owner and preserve currency and environment', async () => {
  process.env.EBAY_ENVIRONMENT = 'sandbox';
  const client = service();
  await client.callback((await begin(client)).request);
  response = async url => url.includes('/inventory_item?')
    ? Response.json({ total: 1, inventoryItems: [{ sku: 'A/B', product: { title: 'Real item' } }] })
    : Response.json({ offers: [{ offerId: '123', status: 'PUBLISHED', availableQuantity: 2, pricingSummary: { price: { value: '12.30', currency: 'EUR' } } }] });
  const result = await client.inventoryOffers('owner-1');
  assert.equal(result.environment, 'sandbox');
  assert.equal(result.offers[0].currency, 'EUR');
  assert.equal(result.offers[0].status, 'active');
  assert.equal(result.nextOffset, 1);
  assert.ok(requests.some(r => r.url.includes('api.sandbox.ebay.com/sell/inventory/v1/offer?sku=A%2FB')));
  await assert.rejects(client.inventoryOffers('another-owner'), /Połącz/);
});

test('inventory errors do not become an empty successful list', async () => {
  const client = service();
  await client.callback((await begin(client)).request);
  response = async () => Response.json({}, { status: 429 });
  await assert.rejects(client.inventoryOffers('owner-1'), /Limit eBay/);
});

async function begin(client: InstanceType<typeof EbayOAuth>, owner = 'owner-1') {
  const start = await client.start(owner), consent = new URL(start.url);
  const state = consent.searchParams.get('state');
  const request = new Request(`https://sellnexo.pl/api/ebay/callback?state=${state}&code=one-time-code`, { headers: { cookie: start.cookie.split(';')[0] } });
  return { start, consent, request };
}

test('configuration is required before an eBay consent flow can start', async () => {
  delete process.env.EBAY_CLIENT_SECRET;
  const client = service();
  assert.equal((await client.status('owner-1')).configured, false);
  await assert.rejects(client.start('owner-1'));
  assert.equal(records.size, 0);
});

test('consent uses production eBay OAuth, RuName, requested seller scopes and secure state cookie', async () => {
  const flow = await begin(service());
  assert.equal(flow.consent.origin, 'https://auth.ebay.com');
  assert.equal(flow.consent.searchParams.get('client_id'), 'sellio-production-client');
  assert.equal(flow.consent.searchParams.get('redirect_uri'), 'Sellio-SellioProd-PRD-abcdef');
  assert.equal(flow.consent.searchParams.get('response_type'), 'code');
  assert.match(flow.consent.searchParams.get('scope') || '', /sell\.inventory/);
  assert.match(flow.consent.searchParams.get('scope') || '', /sell\.fulfillment/);
  assert.match(flow.start.cookie, /HttpOnly; Secure; SameSite=Lax/);
});

test('sandbox uses separate OAuth and API hosts', async () => {
  process.env.EBAY_ENVIRONMENT = 'sandbox';
  const flow = await begin(service());
  assert.equal(flow.consent.origin, 'https://auth.sandbox.ebay.com');
  assert.equal((await service().status('owner-1')).environment, 'sandbox');
  await service().callback(flow.request);
  assert.ok(requests.some(item => item.url === 'https://api.sandbox.ebay.com/identity/v1/oauth2/token'));
  assert.ok(requests.some(item => item.url === 'https://apiz.sandbox.ebay.com/commerce/identity/v1/user/'));
});

test('callback validates browser state, exchanges the code and stores tokens encrypted per owner', async () => {
  const client = service(), flow = await begin(client);
  await assert.rejects(client.callback(new Request(flow.request.url)));
  await client.callback(flow.request);
  const tokenRequest = requests.find(item => item.url.endsWith('/identity/v1/oauth2/token'))!;
  assert.equal(tokenRequest.url, 'https://api.ebay.com/identity/v1/oauth2/token');
  const profileRequest = requests.find(item => item.url.includes('/commerce/identity/'))!;
  assert.equal(profileRequest.url, 'https://apiz.ebay.com/commerce/identity/v1/user/');
  assert.equal(new Headers(profileRequest.init?.headers).get('Authorization'), 'Bearer access-secret');
  const tokenBody = new URLSearchParams(String(tokenRequest.init?.body));
  assert.equal(tokenBody.get('grant_type'), 'authorization_code');
  assert.equal(tokenBody.get('redirect_uri'), 'Sellio-SellioProd-PRD-abcdef');
  assert.equal(new Headers(tokenRequest.init?.headers).get('Authorization'), `Basic ${Buffer.from('sellio-production-client:server-only-secret').toString('base64')}`);
  assert.equal((await service().status('owner-1')).account?.username, 'sellio_shop');
  assert.equal((await service().status('owner-2')).connected, false);
  const stored = JSON.stringify([...records.values()]);
  assert.ok(!stored.includes('access-secret') && !stored.includes('refresh-secret') && !stored.includes('server-only-secret'));
});

test('expired access token is renewed with the stored refresh token', async () => {
  response = async url => url.includes('/identity/v1/oauth2/token')
    ? Response.json({ access_token: 'old-access', refresh_token: 'old-refresh', expires_in: 1 })
    : Response.json({ userId: 'id', username: 'shop' });
  const client = service(); await client.callback((await begin(client)).request);
  response = async (url, init) => {
    if (url.includes('/identity/v1/oauth2/token')) {
      const body = new URLSearchParams(String(init?.body));
      assert.equal(body.get('grant_type'), 'refresh_token'); assert.equal(body.get('refresh_token'), 'old-refresh');
      return Response.json({ access_token: 'new-access', expires_in: 7200 });
    }
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer new-access');
    return Response.json({ userId: 'id', username: 'shop' });
  };
  await service().check('owner-1');
  assert.equal((await service().status('owner-1')).connected, true);
});

test('disconnect removes the server-side connection without exposing tokens', async () => {
  const client = service(); await client.callback((await begin(client)).request);
  await client.disconnect('owner-1');
  assert.equal((await service().status('owner-1')).connected, false);
  assert.ok(!JSON.stringify(await client.status('owner-1')).includes('secret'));
});

test('public callback never redirects with authorization codes or provider details', async t => {
  const logs: unknown[] = []; t.mock.method(console, 'warn', (...args: unknown[]) => logs.push(args));
  const result = await callbackHandler(new Request('https://sellnexo.pl/api/ebay/callback?state=bad&code=secret-code'));
  assert.equal(result.status, 303); assert.equal(result.headers.get('cache-control'), 'no-store');
  assert.equal(result.headers.get('referrer-policy'), 'no-referrer');
  assert.match(result.headers.get('set-cookie') || '', /Max-Age=0/);
  const output = JSON.stringify({ location: result.headers.get('location'), logs });
  assert.ok(!output.includes('secret-code'));
});
