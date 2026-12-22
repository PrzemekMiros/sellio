import { test, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createCipheriv, randomBytes } from 'node:crypto';

let syncEnabled = true;
mock.module('../backend/lib/product-sync.ts', { namedExports: { productSyncEnabled: async () => syncEnabled, productSyncMessage: 'Synchronizacja produktów jest wyłączona.' } });
const records = new Map<string, unknown>();
mock.module('../backend/lib/app-store.ts', { namedExports: { getStore: () => ({
  get: async (key: string) => structuredClone(records.get(key) ?? null),
  getWithMetadata: async (key: string) => records.has(key) ? { data: structuredClone(records.get(key)), etag: 'inspected-version' } : null,
  list: async function* ({ prefix }: { prefix: string }) { yield { blobs: [...records.keys()].filter(key => key.startsWith(prefix)).map(key => ({ key })) }; },
  setJSON: async (key: string, data: unknown) => { records.set(key, structuredClone(data)); },
  delete: async (key: string) => { records.delete(key); },
}) } });

const { EbayOAuth } = await import('../backend/lib/ebay-oauth.ts');
const { ebayMessagePage } = await import('../backend/lib/ebay-message-page.ts');
const { default: callbackHandler } = await import('../backend/handlers/ebay-callback.mts');
let requests: { url: string; init?: RequestInit }[] = [];
let response: (url: string, init?: RequestInit) => Promise<Response>;

beforeEach(() => {
  syncEnabled = true;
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

test('message attachments upload to eBay before sending and stop on upload failure', async () => {
  const client = service();
  await client.callback((await begin(client)).request);
  requests = [];
  const photo = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'photo.png', { type: 'image/png' });
  response = async (url, init) => {
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer access-secret');
    if (url.endsWith('/image/create_image_from_file')) {
      assert.equal(url, 'https://apim.ebay.com/commerce/media/v1_beta/image/create_image_from_file');
      assert.equal((init?.body as FormData).get('image') instanceof File, true);
      assert.equal(((init?.body as FormData).get('image') as File).name, 'photo.png');
      return Response.json({ imageUrl: 'https://i.ebayimg.com/photo.png' }, { status: 201 });
    }
    assert.equal(url, 'https://api.ebay.com/commerce/message/v1/send_message');
    assert.deepEqual(JSON.parse(String(init?.body)).messageMedia, [{ mediaName: 'photo.png', mediaType: 'IMAGE', mediaUrl: 'https://i.ebayimg.com/photo.png' }]);
    return Response.json({ messageId: 'sent-image', messageBody: 'Zdjęcie' }, { status: 201 });
  };
  assert.deepEqual(await client.reply('owner-1', { conversationId: 'c1', text: 'Zdjęcie' }, [photo]), { messageId: 'sent-image' });
  assert.equal(requests.length, 2);
  requests = [];
  response = async () => Response.json({}, { status: 403 });
  await assert.rejects(client.reply('owner-1', { conversationId: 'c1', text: 'Zdjęcie' }, [photo]), /nie została wysłana/);
  assert.equal(requests.length, 1);
  assert.ok(requests[0].url.endsWith('/image/create_image_from_file'));
});

test('JPG uploads use the Media API host in each environment and preserve bytes', async () => {
  const { readMessageInput } = await import('../backend/lib/message-attachments.ts');
  const { messageRequest } = await import('../src/lib/message-attachments.ts');
  for (const environment of ['production', 'sandbox']) {
    process.env.EBAY_ENVIRONMENT = environment;
    const client = service();
    response = async url => url.includes('/identity/v1/oauth2/token')
      ? Response.json({ access_token: 'access-secret', refresh_token: 'refresh-secret', expires_in: 7200 })
      : Response.json({ userId: 'ebay-user-id', username: 'sellio_shop' });
    await client.callback((await begin(client)).request);
    const photo = new File([new Uint8Array([255, 216, 255, 224])], 'photo.JPG', { type: 'image/jpg' });
    const input = await readMessageInput(new Request('https://panel.example/messages', messageRequest({ conversationId: 'c1', text: 'Zdjęcie' }, [photo])));
    const suffix = environment === 'sandbox' ? '.sandbox' : '';
    requests = [];
    response = async (url, init) => {
      if (url === `https://apim${suffix}.ebay.com/commerce/media/v1_beta/image/create_image_from_file`) {
        const uploaded = (init!.body as FormData).get('image') as File;
        assert.equal(uploaded.type, 'image/jpeg');
        assert.deepEqual(await uploaded.arrayBuffer(), await photo.arrayBuffer());
        assert.equal(new Headers(init!.headers).has('Content-Type'), false);
        return Response.json({ imageUrl: 'https://i.ebayimg.com/photo.jpg' }, { status: 201 });
      }
      assert.equal(url, `https://api${suffix}.ebay.com/commerce/message/v1/send_message`);
      assert.deepEqual(JSON.parse(String(init!.body)).messageMedia, [{ mediaName: 'photo.JPG', mediaType: 'IMAGE', mediaUrl: 'https://i.ebayimg.com/photo.jpg' }]);
      return Response.json({ messageId: 'sent-image', messageBody: 'Zdjęcie' }, { status: 201 });
    };
    await client.reply('owner-1', input, input.files);
    assert.equal(requests.length, 2);
    for (const [status, expected, message] of [[401, 409, /Zgoda/], [403, 403, /Media API/], [429, 429, /Limit/], [400, 422, /wymiary/], [503, 502, /niedostępna/], [404, 502, /niedostępna/]] as const) {
      requests = [];
      response = async () => Response.json({}, { status });
      await assert.rejects(client.reply('owner-1', input, input.files), error => {
        assert.equal((error as any).status, expected);
        assert.match((error as Error).message, message);
        return true;
      });
      assert.equal(requests.length, 1, 'upload failure must not send a message');
    }
  }
});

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

const messageFixture = { messageId: 'message-1', messageBody: '<script>not executable</script>', senderUsername: 'buyer', recipientUsername: 'sellio_shop', createdDate: '2026-12-20T12:00:00Z', readStatus: false,
  messageMedia: [{ mediaName: 'photo', mediaUrl: 'https://i.ebayimg.com/photo.jpg' }, { mediaUrl: 'javascript:alert(1)' }] };

for (const environment of ['production', 'sandbox']) test(`messages use ${environment} account credentials, bounded pages and safe response fields`, async () => {
  process.env.EBAY_ENVIRONMENT = environment;
  const client = service(); const flow = await begin(client);
  assert.ok(flow.consent.searchParams.get('scope')?.includes('/commerce.message'));
  await client.callback(flow.request);
  const count = records.size;
  response = async (url, init) => {
    assert.equal(new URL(url).hostname, environment === 'sandbox' ? 'api.sandbox.ebay.com' : 'api.ebay.com');
    assert.equal(init?.method, 'GET');
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer access-secret');
    assert.equal(new URL(url).searchParams.get('limit'), '25');
    return Response.json({ total: 26, next: 'https://untrusted.invalid', conversations: [{ conversationId: 'id/with/slash', conversationTitle: 'Hello', unreadCount: 1, latestMessage: messageFixture }] });
  };
  const list = ebayMessagePage(await client.messagePage('owner-1', new URLSearchParams({ offset: '25', status: 'UNREAD' })));
  assert.equal(list.total, 26); assert.equal(list.offset, 25);
  assert.equal(list.conversations?.[0].latest.attachments.length, 1);
  assert.equal(list.conversations?.[0].latest.text, messageFixture.messageBody);
  assert.equal('next' in list, false);
  await assert.rejects(client.messagePage('foreign-owner', new URLSearchParams()), /Połącz konto/);
  for (const query of ['offset=-1', 'offset=1', 'type=INVALID', 'status=INVALID', 'conversationId=']) await assert.rejects(client.messagePage('owner-1', new URLSearchParams(query)), /Nieprawidłowe/);
  response = async (url) => {
    assert.ok(url.includes('/conversation/id%2Fwith%2Fslash?'));
    assert.equal(new URL(url).searchParams.get('conversation_type'), 'FROM_EBAY');
    return Response.json({ total: 1, conversationTitle: 'Hello', messages: [messageFixture] });
  };
  const detail = ebayMessagePage(await client.messagePage('owner-1', new URLSearchParams({ conversationId: 'id/with/slash', type: 'FROM_EBAY' })));
  assert.equal(detail.messages?.[0].id, 'message-1');
  assert.equal(records.size, count, 'message bodies must not be persisted');
});

test('message API failures and invalid payloads never become an empty successful inbox', async () => {
  const client = service(); await client.callback((await begin(client)).request);
  for (const [status, expected] of [[401,409], [403,403], [429,429], [404,404], [500,502]]) {
    response = async () => Response.json({ errors: [{ message: 'private provider detail' }] }, { status });
    await assert.rejects(client.messagePage('owner-1', new URLSearchParams()), (error: any) => error.status === expected && !error.message.includes('private provider detail'));
  }
  response = async () => Response.json({});
  await assert.rejects(client.messagePage('owner-1', new URLSearchParams()), /nieprawidłową listę/);
  response = async () => { throw Error('timeout'); };
  await assert.rejects(client.messagePage('owner-1', new URLSearchParams()), /nie odpowiedział/);
});

for (const environment of ['production', 'sandbox']) test(`replies use the ${environment} owner token and only the existing conversation`, async () => {
  process.env.EBAY_ENVIRONMENT = environment;
  const client = service(); await client.callback((await begin(client)).request);
  const count = records.size;
  requests = [];
  response = async (url, init) => {
    assert.equal(url, `https://api.${environment === 'sandbox' ? 'sandbox.' : ''}ebay.com/commerce/message/v1/send_message`);
    assert.equal(init?.method, 'POST');
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer access-secret');
    assert.deepEqual(JSON.parse(String(init?.body)), { conversationId: 'c/1', messageText: 'Odpowiedź' });
    return Response.json({ messageId: 'sent-1', messageBody: 'Odpowiedź', senderUserName: 'shop', recipientUserName: 'buyer' }, { status: 201 });
  };
  assert.deepEqual(await client.reply('owner-1', { conversationId: 'c/1', text: ' Odpowiedź ', accountId: 'foreign', otherPartyUsername: 'wrong' }), { messageId: 'sent-1' });
  assert.equal(requests.length, 1);
  assert.equal(records.size, count);
  await assert.rejects(client.reply('foreign-owner', { conversationId: 'c/1', text: 'Hello' }), /Połącz konto/);
  for (const body of [null, {}, { conversationId: '', text: 'Hello' }, { conversationId: 'c1', text: ' ' }, { conversationId: 'c1', text: 'x'.repeat(2001) }]) {
    await assert.rejects(client.reply('owner-1', body), (error: any) => error.status === 400);
  }
  assert.equal(requests.length, 1, 'invalid inputs must not send requests');
});

for (const environment of ['production', 'sandbox']) test(`new eBay conversations use the authorized ${environment} account and validate recipients`, async () => {
  process.env.EBAY_ENVIRONMENT = environment;
  const client = service(); await client.callback((await begin(client)).request);
  requests = [];
  response = async (url, init) => {
    assert.equal(url, `https://api.${environment === 'sandbox' ? 'sandbox.' : ''}ebay.com/commerce/message/v1/send_message`);
    assert.equal(init?.method, 'POST');
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer access-secret');
    assert.deepEqual(JSON.parse(String(init?.body)), { otherPartyUsername: 'buyer.new', messageText: 'Hello!' });
    return Response.json({ messageId: 'new-1', messageBody: 'Hello!' }, { status: 201 });
  };
  assert.deepEqual(await client.reply('owner-1', { recipient: 'buyer.new', text: 'Hello!', accountId: 'foreign' }), { messageId: 'new-1' });
  await assert.rejects(client.reply('foreign-owner', { recipient: 'buyer.new', text: 'Hello!' }), /Połącz konto/);
  for (const body of [
    { recipient: '', text: 'Hello!' }, { recipient: 'a b', text: 'Hello!' }, { recipient: 'a\nb', text: 'Hello!' },
    { recipient: 'x'.repeat(257), text: 'Hello!' }, { recipient: 123, text: 'Hello!' },
    { recipient: 'buyer.new', conversationId: 'c1', text: 'Hello!' }, { recipient: 'buyer.new', text: 'x'.repeat(2001) },
  ]) await assert.rejects(client.reply('owner-1', body), (error: any) => error.status === 400);
  assert.equal(requests.length, 1, 'invalid recipients must never reach eBay');
});

test('reply failures preserve provider status without leaking details or retrying uncertain sends', async () => {
  const client = service(); await client.callback((await begin(client)).request);
  for (const [status, expected] of [[400,400], [401,409], [403,403], [404,404], [429,429], [500,502]]) {
    requests = [];
    response = async () => Response.json({ errors: [{ message: 'private detail' }] }, { status });
    await assert.rejects(client.reply('owner-1', { conversationId: 'c1', text: 'Hello' }), (error: any) => error.status === expected && !error.message.includes('private detail'));
    assert.equal(requests.length, 1);
  }
  for (const responder of [async () => { throw Error('timeout'); }, async () => Response.json({})]) {
    requests = []; response = responder;
    await assert.rejects(client.reply('owner-1', { conversationId: 'c1', text: 'Hello' }), /przed ponowną próbą/);
    assert.equal(requests.length, 1);
  }
});

test('legacy connections require renewed consent for messages but retain their old refresh scopes', async () => {
  const client = service(); await client.callback((await begin(client)).request);
  const stored = records.get('account:owner-1') as any;
  const key = Buffer.from(process.env.EBAY_TOKEN_ENCRYPTION_KEY!, 'base64');
  const bytes = Buffer.from(stored.sealed, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0,12));
  decipher.setAAD(Buffer.from('owner-1')); decipher.setAuthTag(bytes.subarray(12,28));
  const record = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString());
  delete record.scopes; record.tokens.expiresAt = 0;
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv); cipher.setAAD(Buffer.from('owner-1'));
  const body = Buffer.concat([cipher.update(JSON.stringify(record)), cipher.final()]);
  records.set('account:owner-1', { ...stored, sealed: Buffer.concat([iv,cipher.getAuthTag(),body]).toString('base64') });
  await assert.rejects(client.messagePage('owner-1', new URLSearchParams()), /Połącz ponownie/);
  await assert.rejects(client.reply('owner-1', { conversationId: 'c1', text: 'Hello' }), /Połącz ponownie/);
  response = async (url, init) => {
    if (url.includes('/token')) {
      assert.equal(new URLSearchParams(String(init?.body)).get('scope')?.includes('commerce.message'), false);
      return Response.json({ access_token: 'refreshed', expires_in: 7200 });
    }
    return Response.json({ inventoryItems: [], total: 0 });
  };
  await client.inventoryOffers('owner-1');
});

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


test('disabled product sync permits read-only inventory, account and messages', async () => {
  const client = service(); await client.callback((await begin(client)).request);
  syncEnabled = false; requests = [];
  response = async () => Response.json({ inventoryItems: [], total: 0 });
  await client.inventoryOffers('owner-1');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].init?.method || 'GET', 'GET');
  assert.equal((await client.status('owner-1')).connected, true);
  response = async () => Response.json({ conversations: [], total: 0 });
  await client.messagePage('owner-1', new URLSearchParams());
  assert.ok(requests.some(r => r.url.includes('/commerce/message/')));
});

function tradingPage(items = '', total = 0, ack = 'Success', errors = '') {
  return new Response(`<GetMyeBaySellingResponse xmlns="urn:ebay:apis:eBLBaseComponents"><Ack>${ack}</Ack>${errors}<ActiveList><ItemArray>${items}</ItemArray><PaginationResult><TotalNumberOfEntries>${total}</TotalNumberOfEntries><TotalNumberOfPages>${Math.ceil(total / 200)}</TotalNumberOfPages></PaginationResult></ActiveList></GetMyeBaySellingResponse>`);
}

test('offer page cache coalesces reads, expires, rejects disconnected users and does not cache failures', async () => {
  const client = service(); await client.callback((await begin(client)).request);
  const second = new EbayOAuth(client.fetcher);
  let reads = 0;
  response = async url => {
    reads++;
    await new Promise(resolve => setImmediate(resolve));
    return url.includes('/ws/api.dll') ? tradingPage() : Response.json({ total: 0, inventoryItems: [] });
  };
  await Promise.all([client.activeListings('owner-1', 0, true), second.activeListings('owner-1', 0, true)]);
  assert.equal(reads, 1);
  await Promise.all([client.inventoryOffers('owner-1', 0, true), second.inventoryOffers('owner-1', 0, true)]);
  assert.equal(reads, 2);
  await assert.rejects(client.activeListings('other-owner', 0, true), /Połącz/);
  assert.equal(reads, 2);
  const now = Date.now();
  const clock = mock.method(Date, 'now', () => now + 31_000);
  try {
    response = async () => { reads++; return new Response(null, { status: 500 }); };
    await assert.rejects(client.activeListings('owner-1', 0, true));
    response = async () => { reads++; return tradingPage(); };
    await client.activeListings('owner-1', 0, true);
    assert.equal(reads, 4);
  } finally { clock.mock.restore(); }
  await client.disconnect('owner-1');
  await assert.rejects(client.inventoryOffers('owner-1', 0, true), /Połącz/);
});

test('Inventory uses offer page numbers, omits heavy descriptions and handles no-content responses', async () => {
  const client = service(); await client.callback((await begin(client)).request);
  requests = [];
  response = async url => {
    if (url.includes('/inventory_item?')) return Response.json({ total: 1, inventoryItems: [{ sku: 'A', product: { description: 'large HTML' } }] });
    const offset = Number(new URL(url).searchParams.get('offset'));
    assert.ok(offset === 0 || offset === 1);
    return Response.json({ total: 3, offers: offset === 0 ? [{ offerId: 'a' }, { offerId: 'b' }] : [{ offerId: 'c' }] });
  };
  const result = await client.inventoryOffers('owner-1');
  assert.deepEqual(result.offers.map(offer => offer.id), ['a', 'b', 'c']);
  assert.ok(result.offers.every(offer => offer.description === ''));
  response = async () => new Response(null, { status: 204 });
  assert.equal((await client.inventoryOffers('owner-1')).total, 0);
});

test('incomplete eBay previews retain every conversation and expose a warning', () => {
  const result = ebayMessagePage({ account: { id: 'seller', username: 'shop' }, offset: 0, data: {
    total: 3, conversations: [
      { conversationId: 'complete', latestMessage: messageFixture },
      { conversationId: 'partial', latestMessage: { senderUsername: 'buyer', recipientUsername: 'shop' } },
      { conversationId: 'missing' },
    ],
  } });
  assert.deepEqual(result.conversations?.map(row => row.id), ['complete', 'partial', 'missing']);
  assert.equal(result.conversations?.[1].latest.sender, 'buyer');
  assert.equal(result.conversations?.[1].latest.id, '');
  assert.match(result.warning || '', /podglądu/);
});

test('attachment-only eBay messages are readable but malformed message content is not hidden', () => {
  const read = (message: unknown) => ebayMessagePage({ account: { id: 'seller', username: 'shop' }, offset: 0, data: { total: 1, messages: [message] } });
  const attachment = { mediaUrl: 'https://i.ebayimg.com/photo.jpg', mediaName: 'photo.jpg' };
  for (const body of [undefined, null, '']) {
    const result = read({ ...messageFixture, messageBody: body, messageMedia: [attachment] });
    assert.equal(result.messages?.[0].text, '');
    assert.equal(result.messages?.[0].attachments[0].name, 'photo.jpg');
  }
  for (const value of [null, { messageId: 'x' }, { ...messageFixture, messageId: '' },
    { ...messageFixture, messageBody: {}, messageMedia: [attachment] },
    { ...messageFixture, messageBody: null, messageMedia: [{ mediaUrl: 'javascript:alert(1)' }] }]) {
    assert.throws(() => read(value), /Nieprawidłowa wiadomość/);
  }
});

test('Inventory reports actionable errors without echoing provider secrets', async () => {
  const client = service(); await client.callback((await begin(client)).request);
  for (const [status, pattern] of [[403, /sell.inventory/], [429, /Limit eBay/], [400, /HTTP 400, kod 25706/]] as const) {
    response = async () => Response.json({ errors: [{ errorId: 25706, message: 'secret-provider-detail' }] }, { status });
    await assert.rejects(client.inventoryOffers('owner-1'), error => {
      assert.match((error as Error).message, pattern);
      assert.ok(!(error as Error).message.includes('secret-provider-detail'));
      return true;
    });
  }
  response = async () => { throw new Error('network'); };
  await assert.rejects(client.inventoryOffers('owner-1'), /nie odpowiedział/);
});

test('Inventory uses an explicit supported language for items and offers on every page', async () => {
  const client = service(); await client.callback((await begin(client)).request);
  const paths: string[] = [];
  response = async (url, init) => {
    paths.push(url);
    if (new Headers(init?.headers).get('Accept-Language') !== 'en-US') {
      return Response.json({ errors: [{ errorId: 25709, message: 'Invalid value for header Accept-Language.' }] }, { status: 400 });
    }
    const query = new URL(url).searchParams;
    if (url.includes('/inventory_item?')) return Response.json({ total: 21, inventoryItems: [{ sku: `SKU-${query.get('offset')}` }] });
    return Response.json({ total: 2, offers: [{ offerId: `${query.get('sku')}-${query.get('offset')}` }] });
  };
  for (const offset of [0, 20]) {
    const page = await client.inventoryOffers('owner-1', offset);
    assert.equal(page.offers.length, 2);
    assert.equal(page.nextOffset, offset + 1);
  }
  assert.equal(paths.filter(path => path.includes('/inventory_item?')).length, 2);
  assert.equal(paths.filter(path => path.includes('/offer?')).length, 4);
  response = async (_url, init) => {
    assert.equal(new Headers(init?.headers).get('Accept-Language'), 'en-US');
    return Response.json({ total: 0 });
  };
  const empty = await client.inventoryOffers('owner-1');
  assert.deepEqual(empty.offers, []);
  assert.equal(empty.total, 0);
  assert.equal(empty.nextOffset, 0);
});

test('Inventory 25709 identifies the rejected field without leaking parameter values or hiding the failure', async () => {
  const client = service(); await client.callback((await begin(client)).request);
  response = async url => {
    if (url.includes('/inventory_item?')) return Response.json({ total: 1, inventoryItems: [{ sku: 'A' }] });
    return Response.json({ errors: [{ errorId: 25709, parameters: [
      { name: 'fieldName', value: 'sku' },
      { name: 'fieldName', value: 'secret-provider-detail' },
      { name: 'additionalInfo', value: 'secret-provider-detail' },
    ] }] }, { status: 400 });
  };
  await assert.rejects(client.inventoryOffers('owner-1'), error => {
    assert.match((error as Error).message, /HTTP 400, kod 25709/);
    assert.match((error as Error).message, /getOffers/);
    assert.match((error as Error).message, /Nieprawidłowe pole: sku/);
    assert.ok(!(error as Error).message.includes('secret-provider-detail'));
    return true;
  });
});

test('Inventory workers keep four requests active without waiting for the slowest SKU', async () => {
  const client = service(); await client.callback((await begin(client)).request);
  let release!: () => void;
  const slow = new Promise<void>(resolve => { release = resolve; });
  const seen: string[] = [];
  let active = 0, peak = 0;
  response = async url => {
    if (url.includes('/inventory_item?')) return Response.json({ total: 8, inventoryItems: Array.from({ length: 8 }, (_, i) => ({ sku: String(i) })) });
    const sku = new URL(url).searchParams.get('sku')!;
    seen.push(sku); active++; peak = Math.max(peak, active);
    if (sku === '0') await slow;
    else await new Promise(resolve => setImmediate(resolve));
    active--;
    return Response.json({ total: 1, offers: [{ offerId: sku }] });
  };
  const loading = client.inventoryOffers('owner-1');
  while (!seen.includes('7')) await new Promise(resolve => setImmediate(resolve));
  assert.equal(peak, 4);
  release();
  assert.deepEqual((await loading).offers.map(offer => offer.id), ['0', '1', '2', '3', '4', '5', '6', '7']);
});

test('conversation context reads the verified buyer and listing with synchronization disabled', async () => {
  const client = service(); await client.callback((await begin(client)).request);
  syncEnabled = false; requests = [];
  response = async (url, init) => {
    if (url.includes('/commerce/message/')) return Response.json({ total: 1, conversations: [{ conversationId: 'c1', referenceType: 'LISTING', referenceId: '123', latestMessage: { senderUsername: 'buyer', recipientUsername: 'sellio_shop' } }] });
    if (url.endsWith('/ws/api.dll')) {
      assert.equal(new Headers(init?.headers).get('X-EBAY-API-CALL-NAME'), 'GetItem');
      return new Response('<GetItemResponse><Ack>Success</Ack><Item><ItemID>123</ItemID><Title>Product</Title><Seller><UserID>sellio_shop</UserID></Seller></Item></GetItemResponse>');
    }
    assert.ok(url.includes('/sell/fulfillment/v1/order?')); assert.equal(init?.method || 'GET', 'GET');
    return Response.json({ total: 2, orders: [{ orderId: 'o1', buyer: { username: 'buyer' }, lineItems: [{ legacyItemId: '123', title: 'Bought product', quantity: 2 }] }, { orderId: 'o2', buyer: { username: 'foreign' }, lineItems: [] }] });
  };
  const result = await client.commerceContext('owner-1', 'c1');
  assert.equal(result.products[0].name, 'Product');
  assert.deepEqual(result.orders.map(order => order.id), ['o1']);
  assert.equal(result.orders[0].related, false);
  assert.equal(result.nextOffset, null);
  await assert.rejects(client.commerceContext('owner-1', 'foreign'), /Rozmowa/);
  await assert.rejects(client.commerceContext('other-owner', 'c1'), /Połącz/);
});
const tradingItem = `<Item><ItemID>001234567890</ItemID><Title><![CDATA[Zestaw & akcesoria]]></Title><SKU>000ABC</SKU><QuantityAvailable>7</QuantityAvailable><SellingStatus><CurrentPrice currencyID="EUR">12.30</CurrentPrice></SellingStatus></Item>`;

for (const environment of ['production', 'sandbox']) test(`read-only Trading listings work with sync disabled in ${environment}`, async () => {
  process.env.EBAY_ENVIRONMENT = environment;
  const client = service(); await client.callback((await begin(client)).request);
  syncEnabled = false; requests = [];
  response = async () => tradingPage(tradingItem, 201);
  const result = await client.activeListings('owner-1');
  assert.equal(result.offers[0].listingId, '001234567890');
  assert.equal(result.offers[0].sku, '000ABC');
  assert.equal(result.offers[0].name, 'Zestaw & akcesoria');
  assert.equal(result.offers[0].quantity, 7);
  assert.equal(result.offers[0].price, 12.3);
  assert.equal(result.offers[0].currency, 'EUR');
  assert.equal(result.nextOffset, 200);
  assert.equal(result.environment, environment);
  await client.activeListings('owner-1', 200);
  assert.match(String(requests[1].init?.body), /<PageNumber>2<\/PageNumber>/);
  for (const request of requests) {
    assert.equal(request.url, `https://api.${environment === 'sandbox' ? 'sandbox.' : ''}ebay.com/ws/api.dll`);
    assert.equal(new Headers(request.init?.headers).get('X-EBAY-API-CALL-NAME'), 'GetMyeBaySelling');
    assert.equal(new Headers(request.init?.headers).get('X-EBAY-API-IAF-TOKEN'), 'access-secret');
    assert.ok(!String(request.init?.body).includes('access-secret'));
  }
  await assert.rejects(client.activeListings('another-owner'), /Połącz/);
  await assert.rejects(client.activeListings('owner-1', 1), /strona/);
  await assert.rejects(client.activeListings('owner-1', 25000), /strona/);
});

test('Trading empty pages, limits and provider failures are distinguished', async () => {
  const client = service(); await client.callback((await begin(client)).request);
  response = async () => tradingPage();
  assert.deepEqual((await client.activeListings('owner-1')).offers, []);
  response = async () => tradingPage(tradingItem, 25000);
  assert.match((await client.activeListings('owner-1')).warning || '', /25 000/);
  for (const payload of [
    '<html>gateway</html>', '<GetMyeBaySellingResponse>',
    '<!DOCTYPE test [<!ENTITY x "data">]><GetMyeBaySellingResponse/>',
  ]) {
    response = async () => new Response(payload);
    await assert.rejects(client.activeListings('owner-1'));
  }
  response = async () => tradingPage('', 1);
  await assert.rejects(client.activeListings('owner-1'), /niekompletn?/);
  response = async () => tradingPage(tradingItem.replace('<QuantityAvailable>7</QuantityAvailable>', ''), 1);
  await assert.rejects(client.activeListings('owner-1'), /niekompletn?/);
  response = async () => tradingPage('', 0, 'Failure', '<Errors><ErrorCode>931</ErrorCode></Errors>');
  await assert.rejects(client.activeListings('owner-1'), /Połącz konto ponownie/);
  response = async () => tradingPage('', 0, 'Warning', '<Errors><ErrorCode>999</ErrorCode></Errors>');
  await assert.rejects(client.activeListings('owner-1'), /kompletnej/);
  for (const status of [401, 403, 429, 500]) {
    response = async () => new Response('', { status });
    await assert.rejects(client.activeListings('owner-1'));
  }
  response = async () => { throw new Error('timeout'); };
  await assert.rejects(client.activeListings('owner-1'), /nie odpowiedzia?/);
});
