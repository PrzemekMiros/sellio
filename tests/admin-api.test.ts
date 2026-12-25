import { test, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';

const records = new Map<string, any>();
const queued: any[] = [];
const stores: any[] = [];
let inventoryRowsForApi: any[] = [];
const singleReads: string[] = [];
const batchReads: string[][] = [];
let failDatabase = false;
let syncEnabled = true;
let failSync = false;
let catalogRequests = 0;
let lastCatalogToken: string | null = null;
let lastPrestaCategories: string[] = [];
const inventoryRpcCalls: Array<{ name: string; input: any }> = [];
mock.module('../backend/lib/app-store.ts', { namedExports: { getStore: () => ({
  get: async (key: string) => { singleReads.push(key); return records.get(key) ?? null; },
  getMany: async (keys: string[]) => { batchReads.push(keys); return new Map(keys.filter(key => records.has(key)).map(key => [key, records.get(key)])); },
  getWithMetadata: async (key: string) => records.has(key) ? { data: records.get(key), etag: JSON.stringify(records.get(key)) } : null,
  setJSON: async (key: string, value: unknown, options?: { onlyIfNew?: boolean; onlyIfMatch?: string }) => {
    if (options?.onlyIfNew && records.has(key)) return { modified: false };
    if (options?.onlyIfMatch && options.onlyIfMatch !== JSON.stringify(records.get(key))) return { modified: false };
    records.set(key, value); return { modified: true };
  },
  delete: async (key: string) => { records.delete(key); },
  list: async ({ prefix }: { prefix: string }) => ({ blobs: [...records.keys()].filter(key => key.startsWith(prefix)).map(key => ({ key })) }),
}) } });
process.env.PUBLIC_SUPABASE_URL = 'https://database.example.com';
process.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'test-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role';
process.env.SELLIO_AI_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
const { default: handler } = await import('../backend/handlers/admin.mts');
const { AllegroOAuth, AllegroError } = await import('../backend/lib/allegro-oauth.ts');
const { EbayOAuth } = await import('../backend/lib/ebay-oauth.ts');

test('unreadable mailbox config returns a safe reconfiguration response', async () => {
  const previousFetch = globalThis.fetch;
  const previousKey = process.env.MAILBOX_ENCRYPTION_KEY;
  const ownerId = 'mailbox-recovery-fixture';
  process.env.MAILBOX_ENCRYPTION_KEY = 'mailbox-test-key';
  records.set(`mailbox:${ownerId}`, { encrypted: 'invalid-ciphertext' });
  globalThis.fetch = (async input => {
    const url = new URL(String(input));
    if (url.pathname === '/auth/v1/user') return Response.json({ id: ownerId });
    if (url.pathname === '/rest/v1/organization_members') return Response.json([{ organization_id: 'fixture-org', role: 'admin' }]);
    return new Response(null, { status: 404 });
  }) as typeof fetch;
  try {
    const response = await handler(new Request('https://panel.example.com/v1/admin/mailbox', { headers: { authorization: 'Bearer fixture' } }));
    const result = await response.json();
    assert.equal(response.status, 409);
    assert.equal(result.mailboxNeedsReconfiguration, true);
    assert.match(result.error, /Wprowadź ponownie dane/);
    assert.equal(JSON.stringify(result).includes('invalid-ciphertext'), false);
  } finally {
    records.delete(`mailbox:${ownerId}`);
    globalThis.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.MAILBOX_ENCRYPTION_KEY;
    else process.env.MAILBOX_ENCRYPTION_KEY = previousKey;
  }
});

test('eBay AI drafts resolve account and conversation page, include purchases, and reject invalid context', async (t) => {
  const ai = await import('../backend/lib/ai-descriptions.ts');
  await ai.saveMessageResponderSettings('organization:organization-1', { apiKey: 'fixture-responder-key-1234567', model: 'test-model' });
  t.mock.method(EbayOAuth.prototype, 'status', async () => ({ configured: true, connected: true, account: null }));
  let unavailable = false;
  const contextCalls: unknown[] = [];
  t.mock.method(EbayOAuth.prototype, 'commerceContext', async (owner: string, thread: string, page: number, offset: number) => {
    contextCalls.push([owner, thread, page, offset]);
    if (unavailable) {
      const { EbayError } = await import('../backend/lib/ebay-oauth.ts');
      throw new EbayError('Odśwież listę rozmów.', 404);
    }
    return { scope: 'Zamówienia tego kupującego z ostatnich 90 dni.', products: [{ id: '123', name: 'Lampa' }],
      orders: [{ id: '12-345', related: false, status: 'FULFILLED', products: [{ id: '123', name: 'Lampa', quantity: 2, sku: 'LAMP-01' }] }],
      warnings: [], nextOffset: 200 };
  });
  const baseFetch = globalThis.fetch;
  const payloads: any[] = [];
  t.mock.method(globalThis, 'fetch', async (input: any, init?: RequestInit) => {
    if (String(input).startsWith('https://api.openai.com/')) {
      payloads.push(JSON.parse(JSON.parse(String(init?.body)).input));
      return Response.json({ output_text: JSON.stringify({ reply: 'Szkic' }) });
    }
    return baseFetch(input, init);
  });
  const request = (conversationOffset: unknown = 25, organization?: string, threadId: unknown = 'c/1') => new Request('https://panel.example.com/v1/admin/ai/message-replies', {
    method: 'POST', headers: { authorization: 'Bearer fixture', ...(organization ? { 'X-Organization-Id': organization } : {}) },
    body: JSON.stringify({ marketplace: 'ebay', threadId, conversationOffset, recipient: 'buyer', accountId: 'foreign',
      messages: [{ author: 'buyer', text: 'Status?' }], orderContext: { status: 'FORGED' } }),
  });
  assert.equal((await handler(request(25, 'foreign'))).status, 403);
  assert.equal(contextCalls.length, 0);
  assert.equal((await handler(request())).status, 200);
  assert.deepEqual(contextCalls, [['owner-1', 'c/1', 25, 0]]);
  assert.equal(payloads[0].orderContext.orders[0].status, 'FULFILLED');
  assert.equal(payloads[0].orderContext.orders[0].relatedToConversation, false);
  assert.equal(payloads[0].orderContext.orders[0].products[0].quantity, 2);
  assert.equal(payloads[0].orderContext.incomplete, true);
  assert.equal(payloads[0].orderContext.referencedOffers[0].name, 'Lampa');
  assert.ok(!JSON.stringify(payloads[0]).includes('FORGED'));
  for (const invalid of [-1, 1, '25', 100025]) assert.equal((await handler(request(invalid))).status, 400);
  for (const invalid of ['', 'c 1', 'c\u00001', 'x'.repeat(257), 123]) assert.equal((await handler(request(25, undefined, invalid))).status, 400);
  assert.equal(contextCalls.length, 1);
  unavailable = true;
  const failed = await handler(request());
  assert.equal(failed.status, 404);
  assert.match((await failed.json()).error, /Odśwież/);
  assert.equal(payloads.length, 1);
});

test('Allegro AI draft fetches authorized purchases and status instead of browser-supplied orders', async (t) => {
  const ai = await import('../backend/lib/ai-descriptions.ts');
  await ai.saveMessageResponderSettings('organization:organization-1', { apiKey: 'fixture-responder-key-1234567', model: 'test-model' });
  t.mock.method(AllegroOAuth.prototype, 'status', async () => ({ configured: true, connected: true, account: null }));
  let unavailable = false;
  t.mock.method(AllegroOAuth.prototype, 'api', async (owner: string, path: string) => {
    assert.equal(owner, 'owner-1');
    if (path === '/messaging/threads/thread-1') return Response.json({ id: 'thread-1', interlocutor: { login: 'verified-buyer' } });
    if (path.includes('/messages?')) return Response.json({ messages: [] });
    assert.ok(path.includes('buyer.login=verified-buyer'));
    if (unavailable) return Response.json({}, { status: 403 });
    return Response.json({ totalCount: 1, checkoutForms: [{ id: 'order-1', buyer: { login: 'verified-buyer' }, fulfillment: { status: 'SENT' }, lineItems: [{ offer: { id: '123', name: 'Lampa' }, quantity: 2 }] }] });
  });
  const baseFetch = globalThis.fetch;
  const payloads: any[] = [];
  t.mock.method(globalThis, 'fetch', async (input: any, init?: RequestInit) => {
    if (String(input).startsWith('https://api.openai.com/')) {
      payloads.push(JSON.parse(JSON.parse(String(init?.body)).input));
      return Response.json({ output_text: JSON.stringify({ reply: 'Szkic' }) });
    }
    return baseFetch(input, init);
  });
  const request = (threadId = 'thread-1') => new Request('https://panel.example.com/v1/admin/ai/message-replies', {
    method: 'POST', headers: { authorization: 'Bearer fixture' },
    body: JSON.stringify({ marketplace: 'allegro', threadId, recipient: 'buyer', messages: [{ author: 'buyer', text: 'Status?' }], orderContext: { status: 'FORGED' } }),
  });
  assert.equal((await handler(request())).status, 200);
  assert.equal(payloads[0].orderContext.orders[0].status, 'SENT');
  assert.equal(payloads[0].orderContext.orders[0].products[0].name, 'Lampa');
  assert.ok(!JSON.stringify(payloads[0]).includes('FORGED'));
  unavailable = true;
  assert.equal((await handler(request())).status, 200);
  assert.equal(payloads[1].orderContext.incomplete, true);
  assert.ok(payloads[1].orderContext.warnings.length);
  assert.equal((await handler(request('../invalid'))).status, 400);
  assert.equal(payloads.length, 2);
});

test('company AI settings are shared, isolated by module and editable only by owner', async () => {
  const originalFetch = globalThis.fetch;
  let role = 'owner', userId = 'owner-1', organizationId = 'company-ai';
  globalThis.fetch = (async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname === '/auth/v1/user') return Response.json({ id: userId });
    if (url.pathname === '/rest/v1/organization_members') return Response.json([{ organization_id: organizationId, role }]);
    if (url.hostname === 'api.openai.com') {
      const body = JSON.parse(String(init?.body));
      const product = body.text.format.name === 'product_descriptions';
      assert.equal(new Headers(init?.headers).get('authorization'), `Bearer fixture-${product ? 'product-company-secret-1234' : 'responder-company-secret-5678'}`);
      assert.equal(body.model, product ? 'product-model' : 'reply-model');
      return Response.json({ output_text: JSON.stringify({ shortDescription: '<p>Short</p>', description: '<p>Long</p>', reply: 'Reply', text: 'Hello', sourceLanguage: 'pl' }) });
    }
    return originalFetch(input, init);
  }) as typeof fetch;
  const call = (path: string, method = 'GET', body?: unknown) => handler(new Request(`https://panel.example.com/v1/admin/ai/${path}`, {
    method, headers: { authorization: 'Bearer fixture' }, ...(body ? { body: JSON.stringify(body) } : {}),
  }));
  try {
    const productKey = 'fixture-product-company-secret-1234', responderKey = 'fixture-responder-company-secret-5678';
    assert.equal((await call('settings', 'PUT', { apiKey: productKey, model: 'product-model', prompt: 'Product prompt' })).status, 200);
    assert.equal((await call('message-settings')).status, 200);
    assert.equal((await (await call('message-settings')).json()).configured, false);
    assert.equal((await call('message-settings', 'PUT', { apiKey: responderKey, model: 'reply-model', prompt: 'Reply prompt' })).status, 200);
    role = 'admin'; userId = 'michal';
    for (const [path, model] of [['settings', 'product-model'], ['message-settings', 'reply-model']]) {
      const settings = await (await call(path)).json();
      assert.equal(settings.configured, true); assert.equal(settings.model, model); assert.equal(settings.canManage, false);
      assert.ok(!JSON.stringify(settings).includes(productKey)); assert.ok(!JSON.stringify(settings).includes(responderKey));
      assert.equal((await call(path, 'PUT', { apiKey: 'replacement-key-1234567890', model })).status, 403);
    }
    assert.ok(records.has('settings:organization:company-ai'));
    assert.ok(records.has('responder:organization:company-ai'));
    for (const memberRole of ['admin', 'member']) {
      role = memberRole;
      for (const [path, body] of [
        ['product-descriptions', { product: { name: 'Test product' } }],
        ['message-replies', { recipient: 'buyer', messages: [{ author: 'buyer', text: 'Hello' }] }],
        ['message-translations', { text: 'Cześć', target: 'en' }],
      ] as const) assert.equal((await call(path, 'POST', body)).status, 200, `${memberRole}: ${path}`);
      for (const path of ['settings', 'message-settings']) assert.equal((await call(path, 'PUT', { model: 'replacement' })).status, 403);
    }
    organizationId = 'other-company';
    for (const path of ['settings', 'message-settings']) assert.equal((await (await call(path)).json()).configured, false);
  } finally { globalThis.fetch = originalFetch; }
});

test('AI migration preserves both source credentials and never overwrites company settings', async () => {
  const ai = await import('../backend/lib/ai-descriptions.ts');
  await ai.saveAISettings('michal', { apiKey: 'fixture-product-michal-1234', model: 'product-model', prompt: 'Product prompt', prompts: [{ name: 'Template', prompt: 'Template prompt' }] });
  await ai.saveMessageResponderSettings('michal', { apiKey: 'fixture-responder-michal-5678', model: 'reply-model', history: 'Archive', examples: [{ topic: 'Invoice', reply: 'Invoice reply' }] });
  const originals = [records.get('settings:michal'), records.get('responder:michal')];
  assert.deepEqual((await ai.migrateAISettingsToOrganization('michal', 'company-ai')).map(x => x.status), ['ready', 'ready']);
  assert.ok(!records.has('settings:organization:company-ai'));
  assert.deepEqual((await ai.migrateAISettingsToOrganization('michal', 'company-ai', true)).map(x => x.status), ['copied', 'copied']);
  assert.deepEqual(await ai.aiStatus('organization:company-ai'), await ai.aiStatus('michal'));
  assert.deepEqual(await ai.messageResponderSettings('organization:company-ai'), await ai.messageResponderSettings('michal'));
  assert.deepEqual([records.get('settings:michal'), records.get('responder:michal')], originals);
  await ai.saveAISettings('organization:company-ai', { apiKey: 'new-owner-product-key-9999', model: 'new-model', prompt: 'New prompt' });
  assert.deepEqual((await ai.migrateAISettingsToOrganization('michal', 'company-ai', true)).map(x => x.status), ['already-configured', 'already-configured']);
  assert.equal((await ai.aiStatus('organization:company-ai')).model, 'new-model');
  assert.deepEqual((await ai.migrateAISettingsToOrganization('missing', 'empty-company', true)).map(x => x.status), ['source-missing', 'source-missing']);
});

test('message purchase context rejects foreign tenants, uses resolved owner and accepts only reads', async () => {
  const calls: string[] = [];
  const statusMock = mock.method(EbayOAuth.prototype, 'status', async () => ({ configured: true, connected: true, account: null }));
  const contextMock = mock.method(EbayOAuth.prototype, 'commerceContext', async (owner: string, thread: string) => {
    calls.push(`${owner}:${thread}`); return { products: [], orders: [], warnings: [], nextOffset: null, scope: '' };
  });
  const headers = { authorization: 'Bearer fixture' };
  const endpoint = 'https://panel.example.com/v1/admin/ebay/messaging-context?threadId=c%2F1&buyer=foreign&accountId=foreign';
  try {
    assert.equal((await handler(new Request(endpoint))).status, 401);
    assert.equal((await handler(new Request(endpoint, { headers: { ...headers, 'X-Organization-Id': 'foreign' } }))).status, 403);
    assert.equal(calls.length, 0);
    assert.equal((await handler(new Request(endpoint, { headers }))).status, 200);
    assert.deepEqual(calls, ['owner-1:c/1']);
    assert.equal((await handler(new Request(endpoint, { headers, method: 'POST' }))).status, 405);
    assert.equal((await handler(new Request(`${endpoint}&offset=-1`, { headers }))).status, 400);
    for (const invalid of ['', 'c 1', 'c\u00001', 'x'.repeat(257)]) {
      const url = new URL(endpoint); url.searchParams.set('threadId', invalid);
      assert.equal((await handler(new Request(url, { headers }))).status, 400);
    }
    assert.equal(calls.length, 1);
  } finally { statusMock.mock.restore(); contextMock.mock.restore(); }
});

test('eBay offer sources are read-only and use the authorized owner with product sync disabled', async () => {
  syncEnabled = false;
  const calls: string[] = [];
  const statusMock = mock.method(EbayOAuth.prototype, 'status', async () => ({ configured: true, connected: true, account: null }));
  const listingMock = mock.method(EbayOAuth.prototype, 'activeListings', async (owner: string, offset = 0) => {
    calls.push(`listings:${owner}:${offset}`); return { offers: [], total: 0, nextOffset: 200, environment: 'production' };
  });
  const inventoryMock = mock.method(EbayOAuth.prototype, 'inventoryOffers', async (owner: string) => {
    calls.push(`inventory:${owner}`); return { offers: [], total: 0, nextOffset: 0, environment: 'production' };
  });
  const endpoint = 'https://panel.example.com/v1/admin/ebay/offers?source=listings&offset=200&accountId=foreign';
  const headers = { authorization: 'Bearer fixture' };
  try {
    assert.equal((await handler(new Request(endpoint))).status, 401);
    assert.equal((await handler(new Request(endpoint, { headers: { ...headers, 'X-Organization-Id': 'foreign' } }))).status, 403);
    assert.equal(calls.length, 0);
    assert.equal((await handler(new Request(endpoint, { headers }))).status, 200);
    assert.equal((await handler(new Request('https://panel.example.com/v1/admin/ebay/offers', { headers }))).status, 200);
    assert.deepEqual(calls, ['listings:owner-1:200', 'inventory:owner-1']);
    assert.equal((await handler(new Request(endpoint, { headers, method: 'POST' }))).status, 405);
    assert.equal((await handler(new Request(endpoint.replace('source=listings', 'source=unknown'), { headers }))).status, 400);
    assert.equal(calls.length, 2);
  } finally { statusMock.mock.restore(); listingMock.mock.restore(); inventoryMock.mock.restore(); }
});

test('message attachments are uploaded under the resolved Allegro account for replies and new messages', async () => {
  const statusMock = mock.method(AllegroOAuth.prototype, 'status', async () => ({ configured: true, connected: true, account: null }));
  const id = '97dc0b60-2da4-4247-92ba-b748630ba0f6';
  const delivered: any[] = [];
  const apiMock = mock.method(AllegroOAuth.prototype, 'api', async (owner: string, path: string, init?: RequestInit) => {
    assert.equal(owner, 'owner-1');
    if (path.startsWith('/order/')) return Response.json({ buyer: { login: 'buyer' } });
    if (path.startsWith('/messaging/message-attachments')) return Response.json({ id });
    delivered.push(JSON.parse(String(init?.body)));
    return Response.json({ id: 'sent-message', thread: { id: 't1' } }, { status: 201 });
  });
  try {
    for (const suffix of ['threads/t1/messages', 'messages']) {
      const body = new FormData();
      body.set('text', 'Zdjęcie'); body.set('login', 'buyer'); body.set('orderId', id);
      body.append('files', new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'photo.png', { type: 'image/png' }));
      const result = await handler(new Request(`https://panel.example.com/v1/admin/allegro/messaging/${suffix}`, { method: 'POST', headers: { authorization: 'Bearer fixture' }, body }));
      assert.equal(result.status, 201);
    }
    assert.deepEqual(delivered.map(item => item.attachments), [[{ id }], [{ id }]]);
    assert.equal(delivered[1].recipient.login, 'buyer');
  } finally { statusMock.mock.restore(); apiMock.mock.restore(); }
});

test('eBay JPG multipart requests reach the resolved account for replies and new conversations', async () => {
  const statusMock = mock.method(EbayOAuth.prototype, 'status', async () => ({ configured: true, connected: true, account: null }));
  const delivered: unknown[] = [];
  const bytes = new Uint8Array([255, 216, 255, 224]);
  const replyMock = mock.method(EbayOAuth.prototype, 'reply', async (owner: string, input: unknown, files: File[] = []) => {
    assert.equal(owner, 'owner-1');
    assert.equal(files.length, 1);
    assert.equal(files[0].name, 'photo.JPG');
    assert.equal(files[0].type, 'image/jpeg');
    assert.deepEqual(new Uint8Array(await files[0].arrayBuffer()), bytes);
    delivered.push(input);
    return { messageId: 'sent-image' };
  });
  try {
    for (const field of ['conversationId', 'recipient']) {
      const body = new FormData();
      body.set(field, 'buyer'); body.set('text', 'Zdjęcie');
      body.append('files', new File([bytes], 'photo.JPG', { type: 'image/jpg' }));
      const result = await handler(new Request('https://panel.example.com/v1/admin/ebay/messages', { method: 'POST', headers: { authorization: 'Bearer fixture' }, body }));
      assert.equal(result.status, 201);
      assert.deepEqual(await result.json(), { messageId: 'sent-image' });
    }
    assert.equal(delivered.length, 2);
  } finally { statusMock.mock.restore(); replyMock.mock.restore(); }
});

test('eBay message reads require authentication, tenant access and the resolved account owner', async () => {
  const calls: string[] = [];
  const replies: unknown[] = [];
  const replyMock = mock.method(EbayOAuth.prototype, 'reply', async (owner: string, input: unknown) => { replies.push({ owner, input }); return { messageId: 'sent-1' }; });
  const statusMock = mock.method(EbayOAuth.prototype, 'status', async () => ({ configured: true, connected: true, account: null }));
  const pageMock = mock.method(EbayOAuth.prototype, 'messagePage', async (owner: string) => {
    calls.push(owner); return { data: { conversations: [], total: 0 }, account: { id: 'seller', username: 'shop' }, offset: 0 };
  });
  const endpoint = 'https://panel.example.com/v1/admin/ebay/messages?accountId=foreign';
  try {
    assert.equal((await handler(new Request(endpoint))).status, 401);
    assert.equal((await handler(new Request(endpoint, { headers: { authorization: 'Bearer fixture', 'X-Organization-Id': 'foreign' } }))).status, 403);
    assert.equal(calls.length, 0);
    const result = await handler(new Request(endpoint, { headers: { authorization: 'Bearer fixture' } }));
    assert.equal(result.status, 200); assert.equal(result.headers.get('cache-control'), 'no-store');
    assert.deepEqual(calls, ['owner-1']);
    const body = JSON.stringify({ conversationId: 'c1', text: 'Odpowiedź', accountId: 'foreign' });
    assert.equal((await handler(new Request(endpoint, { method: 'POST', body }))).status, 401);
    assert.equal((await handler(new Request(endpoint, { method: 'POST', body, headers: { authorization: 'Bearer fixture', 'X-Organization-Id': 'foreign' } }))).status, 403);
    assert.equal(replies.length, 0);
    const sent = await handler(new Request(endpoint, { method: 'POST', body, headers: { authorization: 'Bearer fixture' } }));
    assert.equal(sent.status, 201); assert.equal(sent.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await sent.json(), { messageId: 'sent-1' });
    assert.deepEqual(replies, [{ owner: 'owner-1', input: JSON.parse(body) }]);
    assert.equal((await handler(new Request(endpoint, { method: 'DELETE', headers: { authorization: 'Bearer fixture' } }))).status, 405);
    assert.equal(calls.length, 1);
  } finally { statusMock.mock.restore(); pageMock.mock.restore(); replyMock.mock.restore(); }
});

test('Allegro attachment preview uses the shared account and checks the image bytes', async () => {
  const statusMock = mock.method(AllegroOAuth.prototype, 'status', async () => ({ configured: true, connected: true, account: null }));
  const bytes = Uint8Array.of(255, 216, 255, 224);
  const apiMock = mock.method(AllegroOAuth.prototype, 'api', async (owner: string, path: string, init: RequestInit) => {
    assert.equal(owner, 'owner-1');
    assert.equal(new Headers(init.headers).get('accept'), '*/*');
    if (path === '/messaging/message-attachments/photo-1') return new Response(bytes);
    if (path === '/messaging/message-attachments/doc-1') return new Response('%PDF-1.7\nstartxref\n12\n%%EOF\n');
    return new Response('<html>', { headers: { 'Content-Type': 'image/jpeg' } });
  });
  try {
    const request = (id: string) => new Request('https://panel.example.com/v1/admin/allegro/messaging/message-attachments/' + id, { headers: { authorization: 'Bearer fixture' } });
    const result = await handler(request('photo-1'));
    assert.equal(result.status, 200);
    assert.equal(result.headers.get('content-type'), 'image/jpeg');
    assert.match(result.headers.get('cache-control')!, /no-store/);
    assert.deepEqual(new Uint8Array(await result.arrayBuffer()), bytes);
    const pdf = await handler(request('doc-1'));
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    assert.equal(pdf.headers.get('x-content-type-options'), 'nosniff');
    assert.match(pdf.headers.get('cache-control')!, /no-store/);
    assert.equal((await handler(request('invalid'))).status, 415);
  } finally { statusMock.mock.restore(); apiMock.mock.restore(); }
});

test('Allegro status cache isolates owners, expires and evicts old entries', async () => {
  const { createAllegroReplyStatusCache } = await import('../backend/lib/allegro-reply-status.ts');
  let time = 0;
  const cache = createAllegroReplyStatusCache(() => time, 2);
  const createdAt = '2026-12-22T10:00:00Z';
  const save = (owner: string, login: string) => cache.remember(owner, 'same-id', [{ createdAt, author: { login } }]);
  function read(owner: string) {
    const row = { id: 'same-id', lastMessageDateTime: createdAt, interlocutor: { login: 'buyer' }, needsReply: undefined };
    cache.apply(owner, [row]);
    return row.needsReply;
  }
  save('a', 'buyer');
  assert.equal(read('b'), undefined);
  save('b', 'seller');
  assert.equal(read('b'), false);
  assert.equal(read('a'), true);
  save('c', 'buyer');
  assert.equal(read('a'), undefined);
  time += 600_001;
  assert.equal(read('c'), undefined);
});

test('Allegro lists reuse the latest author only for unchanged conversations', async () => {
  const statusMock = mock.method(AllegroOAuth.prototype, 'status', async () => ({ configured: true, connected: true, account: null }));
  const createdAt = '2026-12-22T10:00:00Z';
  let stamp = createdAt;
  const apiMock = mock.method(AllegroOAuth.prototype, 'api', async (_owner: string, path: string, init: RequestInit) => {
    if (init.method === 'POST') return Response.json({ id: 'sent' });
    if (path.includes('/messages?')) return Response.json({ messages: [
      { createdAt, author: { login: 'Buyer' } },
      { createdAt: '2026-12-21T10:00:00Z', author: { login: 'shop' } },
    ] });
    return Response.json({ threads: [{ id: 'cache-test', interlocutor: { login: 'buyer' }, lastMessageDateTime: stamp }] });
  });
  const get = async (suffix = '', init: RequestInit = {}) => handler(new Request('https://panel.example.com/v1/admin/allegro/messaging/threads' + suffix, {
    ...init, headers: { authorization: 'Bearer fixture', 'content-type': 'application/json' },
  }));
  const pending = async () => (await (await get()).json()).threads[0].needsReply;
  try {
    assert.equal(await pending(), undefined);
    await get('/cache-test/messages?offset=20');
    assert.equal(await pending(), undefined);
    await get('/cache-test/messages?limit=1');
    assert.equal(await pending(), true);
    stamp = '2026-12-22T10:01:00Z';
    assert.equal(await pending(), undefined);
    stamp = createdAt;
    assert.equal((await get('/cache-test/messages', { method: 'POST', body: JSON.stringify({ text: 'OK' }) })).status, 200);
    assert.equal(await pending(), undefined);
  } finally { statusMock.mock.restore(); apiMock.mock.restore(); }
});

test('Allegro message pagination accepts later offsets and rejects unsafe page numbers', async () => {
  const statusMock = mock.method(AllegroOAuth.prototype, 'status', async () => ({ configured: true, connected: true, account: null }));
  const calls: unknown[] = [];
  const apiMock = mock.method(AllegroOAuth.prototype, 'api', async (owner: string, path: string) => { calls.push({ owner, path }); return Response.json({ threads: [] }); });
  try {
    const request = (offset: string) => new Request(`https://panel.example.com/v1/admin/allegro/messaging/threads?offset=${offset}`, { headers: { authorization: 'Bearer fixture' } });
    assert.equal((await handler(request('15020'))).status, 200);
    for (const offset of ['-1', '1.2', 'NaN', '9007199254740992']) assert.equal((await handler(request(offset))).status, 400);
    assert.deepEqual(calls, [{ owner: 'owner-1', path: '/messaging/threads?limit=20&offset=15020' }]);
    const statusRequest = (limit: string) => new Request(`https://panel.example.com/v1/admin/allegro/messaging/threads/t1/messages?limit=${limit}`, { headers: { authorization: 'Bearer fixture' } });
    assert.equal((await handler(statusRequest('1'))).status, 200);
    assert.deepEqual(calls.at(-1), { owner: 'owner-1', path: '/messaging/threads/t1/messages?limit=1&offset=0' });
    for (const limit of ['0', '21', '-1', '1.2', 'NaN']) assert.equal((await handler(statusRequest(limit))).status, 400);
    assert.equal(calls.length, 2);
  } finally { statusMock.mock.restore(); apiMock.mock.restore(); }
});

test('product images upload for every catalog provider without contacting a shop', async () => {
  const previous = globalThis.fetch;
  const uploads: string[] = [];
  mock.method(globalThis, 'fetch', async (input: string | URL | Request, init: RequestInit = {}) => {
    if (String(input).includes('/storage/v1/object/product-media/')) {
      uploads.push(String(input));
      assert.equal(init.method, 'POST');
      assert.equal(new Headers(init.headers).get('Content-Type'), 'image/png');
      return Response.json({});
    }
    return previous(input, init);
  });
  for (const provider of ['wordpress', 'prestashop', 'csv', 'subiekt']) {
    records.set(`store:${provider}`, { owner_id: 'owner-1', metadata: { platform: provider } });
    records.set(`product:${provider}:variant-1`, { id: 'variant-1' });
    const body = new FormData();
    body.append('file', new File([Uint8Array.from([137,80,78,71,13,10,26,10,0])], 'photo.png', { type: 'image/png' }));
    const response = await handler(new Request(`https://sellnexo.pl/v1/admin/${provider}/stores/${provider}/products/variant-1/media`, {
      method: 'POST', headers: { authorization: 'Bearer test' }, body,
    }));
    assert.equal(response.status, 201);
    const image = await response.json();
    assert.ok(image.url.includes(`/storage/v1/object/public/product-media/${provider}/`));
    assert.equal(image.uploaded, true);
  }
  assert.equal(uploads.length, 4);
});

test('product images reject foreign products, missing products and fake image content', async () => {
  records.set('store:foreign', { owner_id: 'another-owner', metadata: {} });
  records.set('store:own', { owner_id: 'owner-1', metadata: {} });
  records.set('product:own:p1', { id: 'p1' });
  for (const [store, product, status] of [['foreign', 'p1', 404], ['own', 'missing', 404], ['own', 'p1', 400]] as const) {
    const body = new FormData();
    body.append('file', new File(['<script>fake</script>'], 'fake.png', { type: 'image/png' }));
    const response = await handler(new Request(`https://sellnexo.pl/v1/admin/csv/stores/${store}/products/${product}/media`, {
      method: 'POST', headers: { authorization: 'Bearer test' }, body,
    }));
    assert.equal(response.status, status);
  }
});

test('packing denies foreign stores and scopes order data and progress to the authorized store', async () => {
  records.set('store:foreign', { owner_id: 'another-owner', metadata: {} });
  const headers = { authorization: 'Bearer test', 'Content-Type': 'application/json' };
  const foreign = await handler(new Request('https://sellnexo.pl/v1/admin/packing?provider=woocommerce&storeId=foreign', { headers }));
  assert.equal(foreign.status, 404);
  records.set('store:own', { owner_id: 'owner-1', metadata: {} });
  records.set('order:own:one', { id: 'one', status: 'processing', email: 'private@example.test', items: [{ id: 'p', quantity: 1 }] });
  records.set('event:foreign', { store_id: 'foreign', payload: { data: { id: 'secret', status: 'processing', items: [{ quantity: 1 }] } } });
  const url = 'https://sellnexo.pl/v1/admin/packing?provider=woocommerce&storeId=own';
  const response = await handler(new Request(url, { headers }));
  const board = await response.json();
  assert.equal(response.status, 200); assert.deepEqual(board.orders.map((order: any) => order.id), ['one']);
  assert.equal(board.orders[0].email, undefined);
  const added = await handler(new Request(url, { method: 'POST', headers, body: JSON.stringify({ action: 'addBasket', revision: 0, name: 'A' }) }));
  assert.equal(added.status, 200); assert.equal(records.get('packing:store:own').baskets.A, null);
  const stale = await handler(new Request(url, { method: 'POST', headers, body: JSON.stringify({ action: 'addBasket', revision: 0, name: 'B' }) }));
  assert.equal(stale.status, 409); assert.equal(records.has('packing:store:foreign'), false);
});

test('order import enqueues with authenticated identity and never calls provider orders in HTTP request', async () => {
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role';
  mock.method(AllegroOAuth.prototype, 'status', async () => ({ connected: true, account: { id: '123' } }));
  mock.method(AllegroOAuth.prototype, 'api', async () => { throw new Error('HTTP request must not execute import'); });
  const previous = globalThis.fetch;
  let queued = 0;
  mock.method(globalThis, 'fetch', async (input: string | URL | Request, init: RequestInit = {}) => {
    if (String(input).endsWith('/rpc/enqueue_order_import')) {
      assert.deepEqual(JSON.parse(String(init.body)), { p_user: 'owner-1', p_account: 'owner-1', p_seller: '123', p_operation: 'click-1' });
      queued++;
      return Response.json({ id: 'job-1', kind: 'orders.allegro.import', status: 'queued', retry_safe: true, payload: { secret: 'never expose' }, lease_token: 'never expose' });
    }
    return previous(input, init);
  });
  const response = await handler(new Request('https://sellnexo.pl/v1/admin/allegro/orders/import', { method: 'POST', headers: { authorization: 'Bearer test', 'Idempotency-Key': 'click-1' } }));
  assert.equal(response.status, 202);
  const data = await response.json();
  assert.equal(data.job.status, 'queued');
  assert.equal(data.job.payload, undefined);
  assert.equal(data.job.lease_token, undefined);
  assert.equal(queued, 1);
});

test('order import requires an operation key before enqueueing', async () => {
  mock.method(AllegroOAuth.prototype, 'status', async () => ({ connected: true, account: { id: '123' } }));
  const response = await handler(new Request('https://sellnexo.pl/v1/admin/allegro/orders/import', { method: 'POST', headers: { authorization: 'Bearer test' } }));
  assert.equal(response.status, 400);
});

beforeEach(() => {
  syncEnabled = true; failSync = false;
  inventoryRowsForApi = [];
  inventoryRpcCalls.length = 0;
  singleReads.length = 0; batchReads.length = 0;
  queued.length = 0; records.clear(); stores.length = 0; failDatabase = false; catalogRequests = 0; lastCatalogToken = null;
  mock.method(globalThis, 'fetch', async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(input);
    if (url.pathname === '/rest/v1/integration_product_sync') {
      if (failSync) return Response.json({}, { status: 503 });
      if (init.method === 'POST') { syncEnabled = JSON.parse(String(init.body)).enabled; return new Response(null, { status: 201 }); }
      return Response.json([{ enabled: syncEnabled }]);
    }
    if (url.pathname === '/rest/v1/rpc/enqueue_operation') {
      const args = JSON.parse(String(init.body)); queued.push(args);
      return Response.json({ id: '10000000-0000-4000-8000-000000000001', kind: args.p_kind, status: 'queued', retry_safe: true, payload: args.p_input });
    }
    const rpcName = url.pathname.startsWith('/rest/v1/rpc/') ? url.pathname.split('/').pop() || '' : '';
    if (['list_subiekt_inventory', 'adjust_subiekt_inventory', 'resolve_subiekt_inventory_conflict'].includes(rpcName)) {
      const input = JSON.parse(String(init.body || '{}'));
      inventoryRpcCalls.push({ name: rpcName, input });
      if (rpcName === 'list_subiekt_inventory') return Response.json({ items: [{ item_id: '10000000-0000-4000-8000-000000000001', id: '1001', name: 'Item', sku: 'SKU-1', on_hand: 12, reserved: 0, safety_stock: 0, available: 12, version: 3, status: 'synced' }], total: 1 });
      if (rpcName === 'adjust_subiekt_inventory') return Response.json({ id: input.p_item, on_hand: input.p_quantity, version: input.p_expected_version + 1 });
      return Response.json({ id: input.p_item, on_hand: input.p_winner === 'subiekt' ? input.p_expected_subiekt : input.p_expected_sellnexo, version: input.p_expected_version + 1 });
    }
    if (url.pathname === '/auth/v1/user') return Response.json({ id: 'owner-1' });
    if (url.pathname === '/rest/v1/organization_members') return Response.json([{ organization_id: 'organization-1', user_id: 'owner-1', role: 'owner' }]);
    if (url.pathname === '/rest/v1/stores') {
      if (failDatabase) return Response.json({}, { status: 503 });
      if (init.method === 'PATCH') {
        const entry = stores.find(store => `eq.${store.id}` === url.searchParams.get('id'));
        if (entry) Object.assign(entry, JSON.parse(String(init.body)));
        return new Response(null, { status: 204 });
      }
      if (init.method === 'POST') { stores.push({ id: `store-row-${stores.length + 1}`, ...JSON.parse(String(init.body)) }); return new Response(null, { status: 201 }); }
      const externalId = url.searchParams.get('external_id'), siteUrl = url.searchParams.get('site_url');
      if (externalId) {
        const registered = stores.filter(store => `eq.${store.external_id}` === externalId);
        const linked = records.get(`store:${externalId.slice(3)}`);
        return Response.json(registered.length ? registered : !url.searchParams.has('limit') && linked?.owner_id === 'owner-1' ? [{ id: 'fixture', external_id: externalId.slice(3), organization_id: 'organization-1' }] : []);
      }
      if (siteUrl) return Response.json(stores.filter(store => `eq.${store.site_url}` === siteUrl));
      return Response.json(stores);
    }
    if (url.pathname === '/rest/v1/inventory_items') return Response.json(inventoryRowsForApi);
    if (url.pathname === '/wp-json/sellio/v1/categories') return Response.json([{ id: '1', parent_id: '0', name: 'Akcesoria' }]);
    if (url.pathname === '/wp-json/sellio/v1/connection') return Response.json({ contract_version: '1' });
    if (url.pathname === '/wp-json/sellio/v1/products') {
      catalogRequests++;
      lastCatalogToken = new Headers(init.headers).get('X-Sellio-Catalog-Token');
      return Response.json([{ id: 'product-1', name: 'Stored product' }]);
    }
    if (url.pathname === '/module/allsellioconnector/api') {
      if (url.searchParams.get('action') === 'connection') return Response.json({ contract_version: '1', platform: 'prestashop' });
      if (url.searchParams.get('action') === 'order-statuses') return Response.json([{ value: '2', label: 'Płatność zaakceptowana' }, { value: '4', label: 'Wysłane' }]);
      if (url.searchParams.get('action') === 'order-status' && init.method === 'POST') return Response.json({ id: url.searchParams.get('id'), status: JSON.parse(String(init.body)).status });
      if (url.searchParams.get('action') === 'products') {
        lastPrestaCategories = url.searchParams.getAll('category_ids[]');
        catalogRequests++;
        lastCatalogToken = new Headers(init.headers).get('X-Sellio-Catalog-Token');
        return Response.json([{ id: 'presta-product-1', name: 'PrestaShop product' }], { headers: { 'X-WP-TotalPages': '1' } });
      }
    }
    throw new Error(`Unexpected request ${url}`);
  });
});
const request = (path = '', method = 'GET', body?: unknown) => new Request(`https://panel.example.com/v1/admin/wordpress/stores${path}`, {
  method, headers: { Authorization: 'Bearer test-session', 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
});
const prestaRequest = (path = '', method = 'GET', body?: unknown) => new Request(`https://panel.example.com/v1/admin/prestashop/stores${path}`, {
  method, headers: { Authorization: 'Bearer test-session', 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
});
const connection = (owner = 'owner-1') => ({ owner_id: owner, secret_hash: 'hash', metadata: { name: 'Shop', site_url: 'https://shop.example.com', catalog_token: 'stored-secret' }, created_at: '', updated_at: '' });

test('activity uses the selected company for all authors and lets members record only their own activity', async () => {
  const original = globalThis.fetch;
  const activityCalls: Array<{ url: URL; init: RequestInit }> = [];
  mock.method(globalThis, 'fetch', async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(input);
    if (url.pathname === '/rest/v1/organization_members') return Response.json([{ organization_id: 'team-a', user_id: 'owner-1', role: 'member' }]);
    if (url.pathname === '/rest/v1/activity_events') {
      activityCalls.push({ url, init });
      return init.method ? new Response(null, { status: 204 }) : Response.json([
        { user_id: 'alice', event_id: 'same', action: 'Alice' },
        { user_id: 'bob', event_id: 'same', action: 'Bob' },
      ]);
    }
    return original(input, init);
  });
  const req = (method: string, company = 'team-a') => new Request('https://panel.example.com/v1/admin/activity', {
    method, headers: { authorization: 'Bearer fixture', 'X-Organization-Id': company, 'content-type': 'application/json' },
    ...(method === 'POST' ? { body: JSON.stringify({ action: 'Test', organization_id: 'foreign', user_id: 'other' }) } : {}),
  });
  assert.equal((await handler(req('GET', 'foreign'))).status, 403);
  assert.equal(activityCalls.length, 0);
  const read = await handler(req('GET'));
  assert.equal(read.status, 200);
  assert.deepEqual((await read.json()).events.map((event: any) => event.id), ['alice:same', 'bob:same']);
  assert.equal(activityCalls.at(-1)!.url.searchParams.get('organization_id'), 'eq.team-a');
  assert.equal((await handler(req('POST'))).status, 201);
  const saved = JSON.parse(String(activityCalls.at(-1)!.init.body));
  assert.equal(saved.organization_id, 'team-a');
  assert.equal(saved.user_id, 'owner-1');
  assert.equal((await handler(req('DELETE'))).status, 200);
  assert.equal(activityCalls.at(-1)!.url.searchParams.get('user_id'), 'eq.owner-1');
  assert.equal(activityCalls.at(-1)!.url.searchParams.get('organization_id'), 'eq.team-a');
  assert.equal((await handler(request('/wp_own/products', 'POST', {}))).status, 403);
});

test('multiple organizations require an explicit selection and never expose another organization store', async () => {
  records.set('store:wp_own', connection());
  const original = globalThis.fetch;
  mock.method(globalThis, 'fetch', async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(input);
    if (url.pathname === '/rest/v1/organization_members') return Response.json(url.searchParams.has('user_id')
      ? [{ organization_id: 'a', role: 'owner' }, { organization_id: 'b', role: 'member' }]
      : [{ user_id: 'owner-1', role: 'owner' }]);
    if (url.pathname === '/rest/v1/stores') return Response.json(url.searchParams.get('organization_id') === 'eq.a' ? [{ id: 'store-a' }] : []);
    return original(input, init);
  });
  assert.equal((await handler(request('/wp_own/products'))).status, 409);
  const selected = (organization: string, method = 'GET') => new Request('https://panel.example.com/v1/admin/wordpress/stores/wp_own/products', { method, headers: { authorization: 'Bearer fixture', 'X-Organization-Id': organization } });
  assert.equal((await handler(selected('a'))).status, 200);
  assert.equal((await handler(selected('b'))).status, 404);
  assert.equal((await handler(selected('b', 'POST'))).status, 403);
  assert.equal((await handler(selected('foreign'))).status, 403);
});

test('PrestaShop variant IDs round-trip through draft routes', async () => {
  records.set('store:ps_own', connection()); records.set('product:ps_own:42:7', { id: '42:7' });
  const url = 'https://panel.example.com/v1/admin/allegro/stores/ps_own/drafts/42%3A7';
  const headers = { authorization: 'Bearer fixture', 'content-type': 'application/json' };
  assert.equal((await handler(new Request(url, { method: 'PUT', headers, body: JSON.stringify({ ...sampleDraft(), productId: '42:7' }) }))).status, 200);
  assert.equal(records.get('allegro-draft:owner-1:ps_own:42:7').productId, '42:7');
  assert.equal((await handler(new Request(url, { method: 'DELETE', headers }))).status, 200);
  assert.equal(records.has('allegro-draft:owner-1:ps_own:42:7'), false);
});

test('active integrations exclude orphaned, unverified and foreign connections without exposing secrets', async () => {
  for (const id of ['active', 'orphan', 'unverified', 'foreign']) stores.push({ id, external_id: id, provider: 'woocommerce', name: id, site_url: 'https://shop.example.com' });
  stores.push({ id: 'subiekt-row', external_id: 'sgt_fixture', provider: 'subiekt', name: 'Firma — Magazyn 1', site_url: 'subiekt://sgt_fixture' });
  records.set('store:active', { ...connection(), metadata: { ...connection().metadata, catalog_status: 'connected' } });
  records.set('store:unverified', connection());
  records.set('store:foreign', { ...connection('other-owner'), metadata: { ...connection().metadata, catalog_status: 'connected' } });
  records.set('store:sgt_fixture', { ...connection(), metadata: { platform: 'subiekt', name: 'Firma — Magazyn 1', site_url: 'subiekt://sgt_fixture' } });
  const response = await handler(new Request('https://panel.example.com/v1/admin/integrations/stores', { headers: { Authorization: 'Bearer test-session' } }));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.map((item: any) => item.id), ['active', 'subiekt-row']);
  assert.equal(JSON.stringify(body).includes('stored-secret'), false);
});

test('Subiekt connection is registered, visible, and exposes only its last sync status', async () => {
  const created = await handler(new Request('https://panel.example.com/v1/admin/subiekt/stores', {
    method: 'POST', headers: { authorization: 'Bearer fixture', 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Firma testowa — Magazyn główny' }),
  }));
  assert.equal(created.status, 201);
  const credentials = await created.json();
  assert.match(credentials.store_id, /^sgt_[a-f0-9]{18}$/);
  assert.equal(typeof credentials.api_token, 'string');
  assert.equal(stores[0].provider, 'subiekt');
  assert.equal(records.get(`store:${credentials.store_id}`).metadata.platform, 'subiekt');
  assert.equal(records.get(`store:${credentials.store_id}`).metadata.stock_writeback_enabled, false);

  const listed = await handler(new Request('https://panel.example.com/v1/admin/integrations/stores', { headers: { authorization: 'Bearer fixture' } }));
  assert.equal(listed.status, 200);
  assert.equal((await listed.json())[0].external_id, credentials.store_id);
  records.set(`product:${credentials.store_id}:1001`, { id: '1001', name: 'Central stock item', sku: 'SKU-1001', stock_quantity: 3, stock_status: 'instock' });
  inventoryRowsForApi = [{ source_ref: `subiekt:${credentials.store_id}:1001`, on_hand: 12, reserved: 2, safety_stock: 1, available: 9 }];
  const productsResponse = await handler(new Request(`https://panel.example.com/v1/admin/subiekt/stores/${credentials.store_id}/products`, { headers: { authorization: 'Bearer fixture' } }));
  const productsResult = await productsResponse.json();
  assert.equal(productsResponse.status, 200);
  assert.equal(productsResult.products[0].stock_quantity, 12);
  assert.equal(productsResult.products[0].central_inventory.available, 9);

  const enabled = await handler(new Request(`https://panel.example.com/v1/admin/subiekt/stores/${credentials.store_id}`, {
    method: 'PATCH', headers: { authorization: 'Bearer fixture', 'content-type': 'application/json' },
    body: JSON.stringify({ stock_writeback_enabled: true }),
  }));
  assert.equal(enabled.status, 200);
  assert.equal((await enabled.json()).stock_writeback_enabled, true);

  records.set(`subiekt-sync:${credentials.store_id}`, { last_received_at: '2026-12-25T21:00:00.000Z', received: 37 });
  const status = await handler(new Request(`https://panel.example.com/v1/admin/subiekt/stores/${credentials.store_id}`, { headers: { authorization: 'Bearer fixture' } }));
  const result = await status.json();
  assert.equal(status.status, 200);
  assert.equal(result.name, 'Firma testowa — Magazyn główny');
  assert.equal(result.last_received_at, '2026-12-25T21:00:00.000Z');
  assert.equal(result.received, 37);
  assert.equal(result.can_delete, true);
  assert.equal(result.can_manage_stock_sync, true);
  assert.equal(result.stock_writeback_enabled, true);
  assert.equal('api_token' in result, false);

  const stock = await handler(new Request(`https://panel.example.com/v1/admin/subiekt/stores/${credentials.store_id}/stock?limit=50&offset=0`, { headers: { authorization: 'Bearer fixture' } }));
  assert.equal(stock.status, 200);
  assert.equal((await stock.json()).items[0].on_hand, 12);
  const itemId = '10000000-0000-4000-8000-000000000001';
  const adjust = await handler(new Request(`https://panel.example.com/v1/admin/subiekt/stores/${credentials.store_id}/stock/${itemId}/adjust`, {
    method: 'POST', headers: { authorization: 'Bearer fixture', 'content-type': 'application/json' },
    body: JSON.stringify({ version: 3, on_hand: 13, safety_stock: 1 }),
  }));
  assert.equal(adjust.status, 200);
  assert.equal(inventoryRpcCalls.at(-1)?.name, 'adjust_subiekt_inventory');
  assert.equal(inventoryRpcCalls.at(-1)?.input.p_quantity, 13);
  const resolve = await handler(new Request(`https://panel.example.com/v1/admin/subiekt/stores/${credentials.store_id}/stock/${itemId}/resolve`, {
    method: 'POST', headers: { authorization: 'Bearer fixture', 'content-type': 'application/json' },
    body: JSON.stringify({ version: 4, conflict_subiekt: 12, conflict_sellnexo: 13, winner: 'sellnexo' }),
  }));
  const resolved = await resolve.json();
  assert.equal(resolve.status, 200, JSON.stringify(resolved));
  assert.equal(inventoryRpcCalls.at(-1)?.name, 'resolve_subiekt_inventory_conflict');
});

test('Subiekt connection deletion uses the organization owner check', async () => {
  const originalFetch = globalThis.fetch;
  records.set('store:sgt_delete', { ...connection(), metadata: { platform: 'subiekt' } });
  let deleted = false;
  globalThis.fetch = (async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname === '/auth/v1/user') return Response.json({ id: 'owner-1' });
    if (url.pathname === '/rest/v1/organization_members') return Response.json([{ organization_id: 'organization-1', user_id: 'owner-1', role: 'owner' }]);
    if (url.pathname === '/rest/v1/stores' && init?.method === 'DELETE') { deleted = true; return new Response(null, { status: 204 }); }
    if (url.pathname === '/rest/v1/stores') return Response.json([{ organization_id: 'organization-1' }]);
    return originalFetch(input, init);
  }) as typeof fetch;
  try {
    const response = await handler(new Request('https://panel.example.com/v1/admin/subiekt/stores/sgt_delete', { method: 'DELETE', headers: { authorization: 'Bearer fixture' } }));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { deleted: true, store_id: 'sgt_delete' });
    assert.equal(deleted, true);
  } finally { globalThis.fetch = originalFetch; }
});

test('Subiekt registration failure leaves no inaccessible connection behind', async () => {
  failDatabase = true;
  const response = await handler(new Request('https://panel.example.com/v1/admin/subiekt/stores', {
    method: 'POST', headers: { authorization: 'Bearer fixture', 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Firma testowa' }),
  }));
  assert.equal(response.status, 503);
  assert.equal([...records.keys()].some(key => key.startsWith('store:')), false);
  assert.equal(stores.length, 0);
});

for (const missingConnection of [false, true]) {
for (const scenario of ['owner', 'member', 'other-organization', 'unavailable', 'missing-row', 'database-failure'] as const) {
  test(`connection deletion checks organization ownership: ${scenario}, orphan=${missingConnection}`, async () => {
    if (!missingConnection) records.set('store:wp_team', connection('creator-2'));
    records.set('store:wp_other', connection('creator-3'));
    records.set('product:wp_team:1', { id: '1' });
    records.set('product:wp_other:1', { id: '1' });
    const originalFetch = globalThis.fetch;
    let deletes = 0;
    mock.method(globalThis, 'fetch', async (input: string | URL, init: RequestInit = {}) => {
      const url = new URL(input);
      if (url.pathname === '/rest/v1/stores') {
        assert.equal(url.searchParams.get('external_id'), 'eq.wp_team');
        assert.equal(url.searchParams.get('provider'), missingConnection ? 'eq.prestashop' : 'eq.woocommerce');
        if (init.method === 'DELETE') {
          assert.equal(url.searchParams.get('organization_id'), 'eq.organization-1');
          deletes++;
          // The database trigger deletes these records atomically with the registration.
          if (scenario !== 'database-failure') { records.delete('store:wp_team'); records.delete('product:wp_team:1'); }
          return new Response(null, { status: scenario === 'database-failure' ? 503 : 204 });
        }
        if (scenario === 'missing-row') return Response.json([]);
        return Response.json([{ organization_id: 'organization-1', user_id: 'owner-1', role: 'owner' }]);
      }
      if (url.pathname === '/rest/v1/organization_members') {
        assert.equal(url.searchParams.get('user_id'), 'eq.owner-1');
        if (url.searchParams.has('organization_id')) assert.equal(url.searchParams.get('organization_id'), 'eq.organization-1');
        if (scenario === 'unavailable') return Response.json({}, { status: 503 });
        return Response.json([{ organization_id: scenario === 'other-organization' ? 'organization-2' : 'organization-1', user_id: 'owner-1', role: scenario === 'member' ? 'member' : 'owner' }]);
      }
      return originalFetch(input, init);
    });
    const response = await handler((missingConnection ? prestaRequest : request)('/wp_team', 'DELETE'));
    assert.equal(response.status, scenario === 'owner' ? 200 : ['unavailable', 'database-failure'].includes(scenario) ? 503 : 403);
    assert.equal(deletes, ['owner', 'database-failure'].includes(scenario) ? 1 : 0);
    assert.equal(records.has('store:wp_team'), !missingConnection && scenario !== 'owner');
    assert.equal(records.has('store:wp_other'), true);
    assert.equal(records.has('product:wp_team:1'), scenario !== 'owner');
    assert.equal(records.has('product:wp_other:1'), true);
  });
}
}

const draftRequest = (store = 'wp_own', method = 'GET', body?: unknown) => new Request(`https://panel.example.com/v1/admin/allegro/stores/${store}/drafts${['PUT', 'DELETE'].includes(method) ? '/product-1' : ''}`, {
  method, headers: { Authorization: 'Bearer test-session', 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
});
const sampleDraft = () => ({ productId: 'product-1', title: 'Lampa', price: '123,40', quantity: 2, categoryId: '', ean: '', description: '', images: [], condition: '', shippingRatesId: '', returnPolicyId: '', warrantyId: '', handlingTime: '' });
const aiRequest = (path: string, method = 'GET', body?: unknown) => new Request(`https://panel.example.com/v1/admin/ai/${path}`, {
  method, headers: { Authorization: 'Bearer test-session', 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
});
const templateRequest = (id = '', method = 'GET', body?: unknown) => new Request(`https://panel.example.com/v1/admin/allegro/templates${id ? `/${id}` : ''}`, {
  method, headers: { Authorization: 'Bearer test-session', 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
});
test('AI settings encrypt the API key and never return it to the browser', async () => {
  const saved = await handler(aiRequest('settings', 'PUT', { apiKey: 'sk-test-secret-key-with-enough-length', model: 'gpt-test-model', prompt: 'Napisz opis po polsku.' }));
  assert.equal(saved.status, 200);
  const savedBody = await saved.json();
  assert.equal(savedBody.keyHint, '••••ngth'); assert.equal('apiKey' in savedBody, false);
  const stored = records.get('settings:organization:organization-1');
  assert.equal(typeof stored.sealed, 'string'); assert.equal(JSON.stringify(stored).includes('sk-test-secret'), false);
  const statusBody = await (await handler(aiRequest('settings'))).json();
  assert.equal(statusBody.configured, true); assert.equal(statusBody.model, 'gpt-test-model'); assert.equal('apiKey' in statusBody, false);
});

test('Allegro offer templates persist per owner and can be deleted', async () => {
  const template = { id: 'tpl_test1', name: 'Akcesoria 4x4', category: 'Motoryzacja', status: 'active', sections: [{ id: 'sec_text1', type: 'text', heading: 'Opis', content: 'Treść', imageSource: 'main', imageUrl: '', imageAlt: '', fields: [] }] };
  assert.equal((await handler(templateRequest(template.id, 'PUT', template))).status, 200);
  const body = await (await handler(templateRequest())).json();
  assert.equal(body.templates.length, 1); assert.equal(body.templates[0].name, 'Akcesoria 4x4'); assert.equal(body.templates[0].isDefault, true); assert.ok(body.templates[0].updatedAt);
  const second = { ...template, id: 'tpl_test2', name: 'Drugi szablon', isDefault: true };
  assert.equal((await handler(templateRequest(second.id, 'PUT', second))).status, 200);
  const switched = await (await handler(templateRequest())).json();
  assert.equal(switched.templates.find((item: any) => item.id === template.id).isDefault, false);
  assert.equal(switched.templates.find((item: any) => item.id === second.id).isDefault, true);
  assert.equal((await handler(templateRequest(template.id, 'DELETE'))).status, 200);
  assert.equal((await (await handler(templateRequest())).json()).templates.length, 1);
});

test('AI settings accept prompts longer than the previous 5000 character limit', async () => {
  const prompt = 'Rozbudowany prompt. '.repeat(800);
  assert.ok(prompt.length > 10_000 && prompt.length < 20_000);
  const response = await handler(aiRequest('settings', 'PUT', { apiKey: 'sk-test-secret-key-with-enough-length', model: 'gpt-test-model', prompt }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).prompt, prompt.trim());
});

test('AI description generation validates structured output and does not save the product', async () => {
  await handler(aiRequest('settings', 'PUT', { apiKey: 'sk-test-secret-key-with-enough-length', model: 'gpt-test-model', prompt: 'Napisz opis.' }));
  const originalFetch = globalThis.fetch;
  mock.method(globalThis, 'fetch', async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(input);
    if (url.pathname.startsWith('/rest/')) return originalFetch(input, init);
    if (url.pathname === '/auth/v1/user') return Response.json({ id: 'owner-1' });
    if (url.pathname === '/v1/responses') {
      assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer sk-test-secret-key-with-enough-length');
      return Response.json({ id: 'resp_1', output: [{ content: [{ type: 'output_text', text: JSON.stringify({ shortDescription: '<p>Krótko</p><script>alert(1)</script>', description: '<h2>Opis</h2><p>Dłużej</p>' }) }] }], usage: { input_tokens: 10, output_tokens: 20 } });
    }
    throw new Error(`Unexpected request ${url}`);
  });
  const response = await handler(aiRequest('product-descriptions', 'POST', { product: { name: 'Lampa', sku: 'A1', categories: [], attributes: [], currentShortDescription: '', currentDescription: '' } }));
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.shortDescription.includes('<script>'), false); assert.deepEqual(result.usage, { inputTokens: 10, outputTokens: 20 });
  assert.equal([...records.keys()].some(key => key.startsWith('product:')), false);
});
test('Allegro drafts persist independently and cannot access another owner or missing product', async () => {
  records.set('store:wp_own', connection()); records.set('store:wp_other', connection('other-owner'));
  records.set('product:wp_own:product-1', { id: 'product-1', price: '90.00' });
  assert.equal((await handler(draftRequest('wp_other', 'PUT', sampleDraft()))).status, 404);
  assert.equal((await handler(draftRequest('wp_other'))).status, 404);
  assert.equal((await handler(draftRequest('wp_own', 'PUT', sampleDraft()))).status, 200);
  const { drafts } = await (await handler(draftRequest())).json();
  assert.equal(drafts.length, 1); assert.equal(drafts[0].price, '123.40'); assert.ok(drafts[0].updatedAt);
  assert.equal(records.get('product:wp_own:product-1').price, '90.00');
  records.delete('product:wp_own:product-1');
  assert.equal((await handler(draftRequest('wp_own', 'PUT', sampleDraft()))).status, 404);
});
test('Allegro draft validation rejects malformed values before persistence', async () => {
  records.set('store:wp_own', connection()); records.set('product:wp_own:product-1', { id: 'product-1' });
  for (const changes of [{ quantity: -1 }, { price: 'bad' }, { images: ['javascript:alert(1)'] }, { categoryId: 'bad' }, { productId: 'other' }]) {
    assert.equal((await handler(draftRequest('wp_own', 'PUT', { ...sampleDraft(), ...changes }))).status, 400);
  }
  assert.equal([...records.keys()].filter(key => key.startsWith('allegro-draft:')).length, 0);
  const noAuth = new Request('https://panel.example.com/v1/admin/allegro/stores/wp_own/drafts');
  assert.equal((await handler(noAuth)).status, 401);
});

test('Allegro draft deletion is owner scoped, idempotent and preserves warehouse products', async () => {
  records.set('store:wp_own', connection()); records.set('store:wp_other', connection('other-owner'));
  records.set('product:wp_own:product-1', { id: 'product-1', price: '90.00' });
  const ownKey = 'allegro-draft:owner-1:wp_own:product-1', otherKey = 'allegro-draft:other-owner:wp_other:product-1';
  records.set(ownKey, sampleDraft()); records.set(otherKey, sampleDraft());
  assert.equal((await handler(draftRequest('wp_other', 'DELETE'))).status, 404);
  assert.ok(records.has(otherKey));
  assert.equal((await handler(draftRequest('wp_own', 'DELETE'))).status, 200);
  assert.equal((await handler(draftRequest('wp_own', 'DELETE'))).status, 200);
  assert.equal(records.has(ownKey), false); assert.ok(records.has(otherKey));
  assert.equal(records.get('product:wp_own:product-1').price, '90.00');
  assert.deepEqual((await (await handler(draftRequest())).json()).drafts, []);
  const anonymous = new Request('https://panel.example.com/v1/admin/allegro/stores/wp_own/drafts/product-1', { method: 'DELETE' });
  assert.equal((await handler(anonymous)).status, 401);
});
test('catalog offset exposes products beyond the first hundred without duplicates', async () => {
  records.set('store:wp_own', connection());
  for (let i = 0; i < 105; i++) records.set(`product:wp_own:${String(i).padStart(3, '0')}`, { id: String(i), name: `Product ${i}` });
  const first = await (await handler(request('/wp_own/products?limit=100'))).json();
  const second = await (await handler(request('/wp_own/products?limit=100&offset=100'))).json();
  assert.equal(first.products.length, 100); assert.equal(second.products.length, 5);
  assert.equal(new Set([...first.products, ...second.products].map(product => product.id)).size, 105);
  assert.equal(singleReads.filter(key => key.startsWith('product:')).length, 0, 'catalog must use bulk reads');
  assert.deepEqual(batchReads.filter(keys => keys.some(key => key.startsWith('product:'))).map(keys => keys.length), [100, 5]);
});

test('catalog bulk reads preserve overrides and authoritative PrestaShop stock', async () => {
  records.set('store:wp_own', { ...connection(), metadata: { ...connection().metadata, platform: 'prestashop' } });
  records.set('product:wp_own:1', { id: '1', name: 'Source', stock_quantity: 3, stock_status: 'instock' });
  records.set('product-override:wp_own:1', { name: 'Edited', stock_quantity: 999, stock_status: 'outofstock' });
  records.set('product:wp_other:1', { id: '1', name: 'Other company' });
  const result = await (await handler(request('/wp_own/products?limit=100'))).json();
  assert.deepEqual(result.products, [{ id: '1', name: 'Edited', stock_quantity: 3, stock_status: 'instock' }]);
  assert.ok(batchReads.flat().every(key => !key.includes('wp_other')));
  assert.equal(singleReads.filter(key => key.startsWith('product:') || key.startsWith('product-override:')).length, 0);
});

test('connection is saved to the account before returning success; secrets stay on the server', async () => {
  const response = await handler(request('', 'POST', { name: 'Shop', site_url: 'https://shop.example.com', catalog_token: 'catalog-secret' }));
  assert.equal(response.status, 201);
  const result = await response.json();
  assert.equal(stores[0].external_id, result.store_id);
  assert.equal(stores[0].organization_id, 'organization-1');
  assert.deepEqual(stores[0].credentials, { backend_url: 'https://panel.example.com' });
  assert.equal(records.get(`store:${result.store_id}`).metadata.catalog_token, 'catalog-secret');
});

test('PrestaShop connection is verified, registered and imports its catalog', async () => {
  const response = await handler(prestaRequest('', 'POST', {
    name: 'Presta store',
    site_url: 'https://presta.example.com',
    catalog_url: 'https://presta.example.com/module/allsellioconnector/api',
    catalog_token: 'presta-secret',
  }));
  assert.equal(response.status, 201);
  const result = await response.json();
  assert.match(result.store_id, /^ps_/);
  assert.equal(stores[0].provider, 'prestashop');
  assert.deepEqual(stores[0].credentials, {
    backend_url: 'https://panel.example.com',
    catalog_url: 'https://presta.example.com/module/allsellioconnector/api',
  });
  records.set(`product:${result.store_id}:deleted-in-presta`, { id: 'deleted-in-presta', name: 'Stale product' });
  const imported = await handler(prestaRequest(`/${result.store_id}/catalog/import`, 'POST', { mode: 'full' }));
  assert.equal(imported.status, 202);
  assert.equal((await imported.json()).job.kind, 'catalog.sync');
  assert.equal(queued[0].p_input.catalogToken, undefined);
  assert.match(queued[0].p_input.credentialVersion, /^[a-f0-9]{64}$/);
  assert.equal(records.has(`product:${result.store_id}:deleted-in-presta`), true);
  assert.equal(catalogRequests, 0, 'request must not execute a catalog import');
});

test('PrestaShop incremental import compares snapshots even without an earlier timestamp', async () => {
  records.set('store:ps_own', { ...connection(), metadata: { ...connection().metadata, platform: 'prestashop', catalog_url: 'https://presta.example.com/module/allsellioconnector/api' } });
  for (const category_ids of [[], ['7']]) {
    const response = await handler(prestaRequest('/ps_own/catalog/import', 'POST', { mode: 'incremental', category_ids }));
    assert.equal(response.status, 202);
    const input = queued.at(-1).p_input;
    assert.equal(input.incremental, true);
    assert.equal(input.modifiedAfter, '');
    assert.deepEqual(input.categoryIds, category_ids);
  }
});

test('PrestaShop category import forwards selection and preserves products outside its scope', async () => {
  const result = await (await handler(prestaRequest('', 'POST', { name: 'Presta', site_url: 'https://presta.example.com', catalog_url: 'https://presta.example.com/module/allsellioconnector/api', catalog_token: 'secret' }))).json();
  records.set(`product:${result.store_id}:outside`, { id: 'outside' });
  const response = await handler(prestaRequest(`/${result.store_id}/catalog/import`, 'POST', { mode: 'full', category_ids: ['7', '3', '7'] }));
  assert.equal(response.status, 202);
  assert.deepEqual(queued[0].p_input.categoryIds, ['3', '7']);
  assert.equal(records.has(`product:${result.store_id}:outside`), true);
  assert.equal((await response.json()).job.kind, 'catalog.sync');
  const count = catalogRequests;
  const invalid = await handler(prestaRequest(`/${result.store_id}/catalog/import`, 'POST', { mode: 'full', category_ids: ['invalid'] }));
  assert.equal(invalid.status, 400);
  assert.equal(catalogRequests, count);
});

test('reconnecting the same WooCommerce site updates one catalog instead of creating duplicates', async () => {
  const first = await (await handler(request('', 'POST', { name: 'Shop', site_url: 'https://shop.example.com', catalog_token: 'first-secret' }))).json();
  const second = await (await handler(request('', 'POST', { name: 'Shop', site_url: 'https://shop.example.com', catalog_token: 'second-secret' }))).json();
  assert.notEqual(first.store_id, second.store_id);
  assert.equal(stores.length, 1);
  assert.equal(stores[0].external_id, second.store_id);
});

test('failed database persistence does not report success or leave an inaccessible new connection', async () => {
  failDatabase = true;
  const response = await handler(request('', 'POST', { name: 'Shop', site_url: 'https://shop.example.com', catalog_token: 'catalog-secret' }));
  assert.notEqual(response.status, 201);
  assert.equal(records.size, 0);
});

test('legacy recovery never recreates deleted connections from stored records', async () => {
  records.set('store:wp_own', connection()); records.set('store:wp_other', connection('other-user'));
  assert.equal((await handler(request())).status, 200);
  assert.deepEqual(stores, []);
  await handler(request());
  assert.equal(stores.length, 0);
});

test('import queues private credentials without exposing them or executing catalog HTTP', async () => {
  records.set('store:wp_own', connection());
  const response = await handler(request('/wp_own/catalog/import', 'POST', { mode: 'full' }));
  assert.equal(response.status, 202);
  assert.equal(queued[0].p_input.catalogToken, undefined);
  assert.match(queued[0].p_input.credentialVersion, /^[a-f0-9]{64}$/);
  assert.equal(queued[0].p_owner, 'owner-1');
  assert.equal(catalogRequests, 0);
  assert.equal(JSON.stringify(await response.json()).includes('stored-secret'), false);
});

test('a different active import reports an HTTP conflict instead of returning the wrong job', async () => {
  records.set('store:wp_own', connection());
  const previous = globalThis.fetch;
  mock.method(globalThis, 'fetch', async (input: string | URL, init: RequestInit = {}) => {
    if (new URL(input).pathname.endsWith('/rpc/enqueue_operation')) return Response.json({ message: 'operation_in_progress_conflict' }, { status: 400 });
    return previous(input, init);
  });
  const response = await handler(request('/wp_own/catalog/import', 'POST', { mode: 'full' }));
  assert.equal(response.status, 409);
  assert.equal((await response.json()).job, undefined);
});

test('stored catalog secrets are never forwarded to a different URL or used by another owner', async () => {
  records.set('store:wp_own', connection()); records.set('store:wp_other', connection('other-user'));
  assert.equal((await handler(request('/wp_own/catalog/import', 'POST', { catalog_url: 'https://other.example.com' }))).status, 400);
  assert.equal((await handler(request('/wp_other/catalog/import', 'POST', { mode: 'full' }))).status, 404);
  assert.equal(catalogRequests, 0);
});

test('catalog products can be deleted only by their store owner', async () => {
  records.set('store:ps_own', { ...connection(), metadata: { ...connection().metadata, platform: 'prestashop' } });
  records.set('store:ps_other', { ...connection('other-user'), metadata: { ...connection('other-user').metadata, platform: 'prestashop' } });
  records.set('product:ps_own:12:3', { id: '12:3', name: 'Variant' });
  const remove = new Request('https://panel.example.com/v1/admin/prestashop/stores/ps_own/products/12%3A3', { method: 'DELETE', headers: { Authorization: 'Bearer test-session' } });
  assert.equal((await handler(remove)).status, 200);
  assert.equal(records.has('product:ps_own:12:3'), false);
  const forbidden = new Request('https://panel.example.com/v1/admin/prestashop/stores/ps_other/products/1', { method: 'DELETE', headers: { Authorization: 'Bearer test-session' } });
  assert.equal((await handler(forbidden)).status, 404);
});

test('product descriptions are stored as Sellio overrides without updating the source store', async () => {
  records.set('store:wp_own', connection());
  records.set('product:wp_own:product-1', { id: 'product-1', name: 'Stored product', short_description: 'Source short', description: 'Source description' });
  let sourceStoreRequests = 0;
  let savedEvent: any;
  const originalFetch = globalThis.fetch;
  mock.method(globalThis, 'fetch', async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(input);
    if (url.pathname === '/auth/v1/user') return Response.json({ id: 'owner-1' });
    if (['/rest/v1/organization_members', '/rest/v1/stores'].includes(url.pathname)) return originalFetch(input, init);
    if (url.origin === 'https://database.example.com' && url.pathname === '/rest/v1/activity_events' && init.method === 'POST') {
      assert.equal(new Headers(init.headers).get('authorization'), 'Bearer test-session');
      savedEvent = JSON.parse(String(init.body));
      return new Response(null, { status: 201 });
    }
    sourceStoreRequests++;
    return Response.json({ error: 'Source store must not be called' }, { status: 500 });
  });
  const update = await handler(request('/wp_own/products/product-1', 'PATCH', { short_description: '<p>Sellio short</p>', description: '<h2>Sellio description</h2>' }));
  assert.equal(update.status, 200);
  assert.equal(sourceStoreRequests, 0);
  assert.equal(records.get('product:wp_own:product-1').description, 'Source description');
  assert.equal(records.get('product-override:wp_own:product-1').description, '<h2>Sellio description</h2>');
  assert.equal(savedEvent?.user_id, 'owner-1');
  assert.equal(savedEvent?.action, 'Zapisano produkt: Stored product');
  assert.equal(savedEvent?.status, 'OK');
  assert.match(savedEvent?.details, /description/);
  const listed = await handler(request('/wp_own/products'));
  assert.equal((await listed.json()).products[0].description, '<h2>Sellio description</h2>');
});

test('PrestaShop orders are listed with store statuses and status changes are proxied', async () => {
  records.set('store:ps_own', { ...connection(), metadata: { ...connection().metadata, platform: 'prestashop', catalog_url: 'https://presta.example.com/module/allsellioconnector/api' } });
  records.set('order:ps_own:501', { id: '501', status: '2', total: '99.00', modified_at: '2026-11-29T07:00:00Z' });
  const listed = await handler(prestaRequest('/ps_own/orders'));
  assert.equal(listed.status, 200);
  assert.equal((await listed.json()).orders[0].id, '501');
  const statuses = await handler(prestaRequest('/ps_own/order-statuses'));
  assert.deepEqual((await statuses.json()).statuses[1], { value: '4', label: 'Wysłane' });
  const changed = await handler(prestaRequest('/ps_own/orders/501/status', 'POST', { status: '4' }));
  assert.equal(changed.status, 200);
  assert.deepEqual((await changed.json()).order, { id: '501', status: '4' });
  assert.equal((await handler(prestaRequest('/ps_own/orders/501/status', 'POST', { status: 'invalid' }))).status, 400);
});

test('organization teammates can access stores and drafts created by another member of the same organization', async () => {
  records.set('store:wp_team', connection('teammate-owner'));
  records.set('product:wp_team:product-1', { id: 'product-1', name: 'Shared product' });
  records.set('allegro-draft:teammate-owner:wp_team:product-1', { ...sampleDraft(), title: 'Shared draft' });
  mock.method(globalThis, 'fetch', async (input: string | URL) => {
    const url = new URL(input);
    if (url.pathname === '/auth/v1/user') return Response.json({ id: 'owner-1' });
    if (url.pathname === '/rest/v1/organization_members') {
      if (url.searchParams.get('user_id')) return Response.json([{ organization_id: 'org-shared', role: 'member' }]);
      return Response.json([{ user_id: 'teammate-owner', role: 'owner' }, { user_id: 'owner-1', role: 'member' }]);
    }
    if (url.pathname === '/rest/v1/stores') return Response.json([{ id: 'shared', organization_id: 'org-shared' }]);
    throw new Error(`Unexpected request ${url}`);
  });
  const products = await handler(request('/wp_team/products'));
  assert.equal(products.status, 200);
  assert.equal((await products.json()).products[0].name, 'Shared product');
  const drafts = await handler(draftRequest('wp_team'));
  assert.equal(drafts.status, 200);
  assert.equal((await drafts.json()).drafts[0].title, 'Shared draft');
});

test('invalid Allegro publication does not leave a lock and repeated requests remain correctable', async () => {
  records.set('store:wp_own', connection());
  records.set('allegro-draft:owner-1:wp_own:product-1', sampleDraft());
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await handler(new Request('https://panel.example.com/v1/admin/allegro/stores/wp_own/drafts/product-1?action=publish', {
      method: 'POST', headers: { Authorization: 'Bearer test-session' },
    }));
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /Uzupełnij/);
    assert.equal(records.has('allegro-publication:owner-1:wp_own:product-1'), false);
  }
});
const publicationKey = 'allegro-publication:owner-1:wp_own:product-1';
for (const mode of ['receipt', 'sku', 'ambiguous'] as const) {
  test(`large catalog source resolution avoids individual product scans: ${mode}`, async t => {
    t.mock.method(AllegroOAuth.prototype, 'status', async () => ({ connected: true, account: { id: 'seller-1', login: 'Shop' } }));
    t.mock.method(AllegroOAuth.prototype, 'api', async () => Response.json({ external: { id: 'TARGET' } }));
    records.set('store:wp_own', connection());
    records.set('store:foreign', connection('foreign-owner'));
    records.set('product:foreign:1', { sku: 'TARGET' });
    for (let index = 0; index < 1200; index++) records.set(`product:wp_own:${index}`, { sku: `SKU-${index}`, description: '<p>Stary opis</p>', images: ['https://example.com/image.jpg'] });
    records.set('product-override:wp_own:1199', { sku: 'TARGET', description: '<p>Nowy opis</p>' });
    if (mode === 'receipt') records.set('allegro-publication:owner-1:wp_own:1199', { offerId: '123', sellerId: 'seller-1' });
    if (mode === 'ambiguous') records.set('product-override:wp_own:0', { sku: 'TARGET' });
    const response = await handler(new Request('https://panel.example.com/v1/admin/allegro/offers/123/source', { headers: { Authorization: 'Bearer test-session' } }));
    assert.equal(response.status, mode === 'ambiguous' ? 409 : 200);
    if (mode !== 'ambiguous') assert.equal((await response.json()).description.sections[0].items[0].content, '<p>Nowy opis</p>');
    assert.ok(singleReads.filter(key => /^product(?:-override)?:/.test(key)).length <= 2);
    assert.ok(!batchReads.flat().some(key => key.startsWith('product:foreign:')));
    if (mode === 'receipt') assert.ok(!batchReads.flat().some(key => key.startsWith('product:')));
    else assert.ok(batchReads.length <= 14, `Too many catalog batches: ${batchReads.length}`);
  });
}
for (const scenario of ['receipt', 'explicit', 'sku', 'missing', 'ambiguous', 'foreign', 'wrong-seller', 'empty-description'] as const) {
  test(`save product then activate draft with current description: ${scenario}`, async t => {
    const writes: any[] = [];
    t.mock.method(AllegroOAuth.prototype, 'status', async () => ({ connected: true, account: { id: 'seller-1', login: 'Shop' } }));
    t.mock.method(AllegroOAuth.prototype, 'api', async (_account: string, path: string, init?: RequestInit) => {
      assert.equal(path, '/sale/product-offers/123');
      if (init?.method === 'PATCH') { writes.push(JSON.parse(String(init.body))); return Response.json({ id: '123' }); }
      return Response.json({ id: '123', publication: { status: 'INACTIVE' }, external: { id: scenario === 'sku' ? 'OWN-SKU' : '' }, description: { sections: [{ items: [{ type: 'TEXT', content: '<p>Gwarancja: 24 miesiące</p>' }] }] } });
    });
    records.set('store:wp_own', connection());
    records.set('product:wp_own:product-1', { id: 'product-1', sku: 'OWN-SKU', description: '<p>Gwarancja: 24 miesiące</p>', images: [] });
    const description = scenario === 'empty-description' ? '' : '<p>Aktualny opis bez warunków gwarancji.</p>';
    const saved = await handler(request('/wp_own/products/product-1', 'PATCH', { description }));
    assert.equal(saved.status, 200);
    assert.equal((await saved.json()).product.description, description || null);
    assert.equal(writes.length, 0);
    if (scenario === 'explicit') records.set('allegro-offer-source:owner-1:123', { offerId: '123', sellerId: 'seller-1', storeId: 'wp_own', productId: 'product-1' });
    else if (scenario !== 'sku') records.set(publicationKey, { offerId: '123', sellerId: scenario === 'wrong-seller' ? 'other-seller' : 'seller-1' });
    if (scenario === 'missing') records.delete('product:wp_own:product-1');
    if (scenario === 'foreign') records.set('store:wp_own', connection('foreign-owner'));
    if (scenario === 'ambiguous') records.set('allegro-publication:owner-1:wp_own:product-2', { offerId: '123', sellerId: 'seller-1' });
    const response = await handler(new Request('https://panel.example.com/v1/admin/allegro/offers/123/activate', { method: 'POST', headers: { Authorization: 'Bearer test-session' } }));
    const result = await response.json();
    const valid = ['receipt', 'explicit', 'sku'].includes(scenario);
    assert.equal(response.status, valid ? 202 : scenario === 'missing' ? 404 : scenario === 'empty-description' ? 400 : 409, JSON.stringify(result));
    assert.equal(writes.length, 0);
    assert.equal(queued.length, valid ? 1 : 0);
    if (valid) assert.deepEqual(queued[0].p_input.body, { description: { sections: [{ items: [{ type: 'TEXT', content: description }] }] }, publication: { status: 'ACTIVE' } });
  });
}
for (const scenario of ['valid', 'unnamed', 'foreign', 'wrong-seller', 'missing', 'ambiguous'] as const) {
  test(`offer update source resolves exact owned product: ${scenario}`, async t => {
    t.mock.method(AllegroOAuth.prototype, 'status', async () => ({ connected: true, account: { id: 'seller-1', login: 'Shop' } }));
    records.set('store:wp_own', connection(scenario === 'foreign' ? 'foreign-owner' : 'owner-1'));
    records.set(publicationKey, { offerId: '123', sellerId: scenario === 'wrong-seller' ? 'other-seller' : 'seller-1' });
    if (scenario !== 'missing') records.set('product:wp_own:product-1', { name: scenario === 'unnamed' ? undefined : 'Produkt testowy', short_description: '<p>Krótki opis Sellnexo</p>', description: '<p>Stary opis</p>', images: [{ src: 'https://example.com/new.jpg' }] });
    records.set('product-override:wp_own:product-1', { description: '<h2>Aktualny opis Sellnexo</h2>' });
    if (scenario === 'ambiguous') records.set('allegro-publication:owner-1:wp_own:product-2', { offerId: '123', sellerId: 'seller-1' });
    const response = await handler(new Request('https://panel.example.com/v1/admin/allegro/offers/123/source', { headers: { Authorization: 'Bearer test-session' } }));
    if (scenario === 'valid' || scenario === 'unnamed') {
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { productName: scenario === 'unnamed' ? '' : 'Produkt testowy', productPrice: '', images: ['https://example.com/new.jpg'], description: { sections: [{ items: [{ type: 'TEXT', content: '<p>Krótki opis Sellnexo</p><h2>Aktualny opis Sellnexo</h2>' }] }] } });
    } else assert.equal(response.status, scenario === 'missing' ? 404 : 409);
  });
}
test('stale Allegro source link is repaired after a catalog product was replaced', async t => {
  t.mock.method(AllegroOAuth.prototype, 'status', async () => ({ connected: true, account: { id: 'seller-1', login: 'Shop' } }));
  t.mock.method(AllegroOAuth.prototype, 'api', async () => Response.json({ id: '123', external: { id: 'OWN-SKU' } }));
  records.set('store:wp_own', connection());
  records.set('product:wp_own:new-product', { id: 'new-product', name: 'Nowy produkt', sku: 'OWN-SKU', description: '<p>Aktualny opis</p>', images: [{ src: 'https://example.com/new-product.jpg' }] });
  records.set('allegro-offer-source:owner-1:123', { offerId: '123', sellerId: 'seller-1', storeId: 'wp_own', productId: 'deleted-product' });

  const response = await handler(new Request('https://panel.example.com/v1/admin/allegro/offers/123/source', { headers: { Authorization: 'Bearer test-session' } }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).productName, 'Nowy produkt');
  assert.equal(records.get('allegro-offer-source:owner-1:123').productId, 'new-product');
});
const republishRequest = (confirm = false) => new Request(`https://panel.example.com/v1/admin/allegro/stores/wp_own/drafts/product-1?action=publish${confirm ? '&replaceOfferId=19203702604&confirmSellerId=seller-1' : ''}`, { method: 'POST', headers: { Authorization: 'Bearer test-session' } });
function prepareRepublication() {
  records.set('store:wp_own', connection());
  records.set('allegro-draft:owner-1:wp_own:product-1', { ...sampleDraft(), title: 'Lampa robocza LED 12V', categoryId: '123', ean: '5901234567890', description: 'Opis produktu', images: ['https://example.com/image.jpg'], condition: 'new', shippingRatesId: 'ship', returnPolicyId: 'return', warrantyId: 'warranty', handlingTime: 'PT24H', responsibleProducerName: 'ACME' });
  records.set(publicationKey, { state: 'submitted', offerId: '19203702604', sellerId: 'seller-1' });
}
const categoryParametersPath = '/sale/categories/123/parameters';
test('publication queues a snapshot and never writes to Allegro during the HTTP request', async t => {
  prepareRepublication(); records.delete(publicationKey);
  t.mock.method(AllegroOAuth.prototype, 'status', async () => ({ connected: true, account: { id: 'seller-1' } }));
  const api = t.mock.method(AllegroOAuth.prototype, 'api', async () => Response.json({ parameters: [] }));
  const response = await handler(republishRequest());
  assert.deepEqual(api.mock.calls.map(({ arguments: [, path, init] }) => [init?.method ?? 'GET', path]), [['GET', categoryParametersPath]]);
  assert.equal(response.status, 202);
  assert.equal((await response.json()).job.kind, 'allegro.offer.publish');
  assert.equal(queued[0].p_input.body.name, 'Lampa robocza LED 12V');
  assert.equal(queued[0].p_input.publicationKey, publicationKey);
});

test('publication checks saved optional values against current category limits before enqueueing', async t => {
  prepareRepublication(); records.delete(publicationKey);
  const key = 'allegro-draft:owner-1:wp_own:product-1';
  records.set(key, { ...records.get(key), parameterCategoryId: '123',
    parameters: [{ id: '987', name: 'Liczba sztuk', product: true, values: ['21'] }] });
  t.mock.method(AllegroOAuth.prototype, 'status', async () => ({ connected: true, account: { id: 'seller-1' } }));
  t.mock.method(AllegroOAuth.prototype, 'api', async () => Response.json({
    parameters: [{ id: '987', name: 'Liczba sztuk', type: 'integer', restrictions: { max: 20 } }],
  }));
  const response = await handler(republishRequest());
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /Liczba sztuk.*20/);
  assert.equal(queued.length, 0);
});

test('publication rejects a missing required category parameter before enqueueing', async t => {
  prepareRepublication(); records.delete(publicationKey);
  t.mock.method(AllegroOAuth.prototype, 'status', async () => ({ connected: true, account: { id: 'seller-1' } }));
  t.mock.method(AllegroOAuth.prototype, 'api', async () => Response.json({
    parameters: [{ id: '987', name: 'Barwa światła', type: 'string', required: true }],
  }));
  const response = await handler(republishRequest());
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /Barwa światła/);
  assert.equal(queued.length, 0);
});

for (const status of ['ACTIVE', 'ACTIVATING', 'INACTIVE', 'ENDED', '404', '403', '500', 'malformed', 'network']) {
  test(`previous publication reconciliation: ${status}`, async t => {
    prepareRepublication(); const previous = records.get(publicationKey); let posts = 0;
    t.mock.method(AllegroOAuth.prototype, 'status', async () => ({ connected: true, account: { id: 'seller-1', login: 'Shop' } }));
    t.mock.method(AllegroOAuth.prototype, 'api', async (_: string, path: string, init?: RequestInit) => {
      if (init?.method === 'POST') { posts++; return Response.json({ id: '222', publication: { status: 'ACTIVE' } }); }
      if (path === '/me') return Response.json({ id: 'seller-1', login: 'Shop' });
      if (status === 'network') throw new AllegroError('network', 502);
      if (/^\d+$/.test(status)) return Response.json({}, { status: Number(status) });
      return Response.json({ id: '19203702604', publication: { status: status === 'malformed' ? 'UNKNOWN' : status } });
    });
    const response = await handler(republishRequest()); const result = await response.json();
    assert.equal(posts, 0); assert.deepEqual(records.get(publicationKey), previous);
    if (['ACTIVE', 'ACTIVATING', 'INACTIVE'].includes(status)) assert.equal(result.alreadyPublished, true);
    else if (['ENDED', '404'].includes(status)) assert.equal(result.replacementAvailable, true);
    else assert.ok(response.status >= 400);
  });
}
test('confirmed replacement is atomic, preserves history and cannot publish twice concurrently', async t => {
  prepareRepublication(); let posts = 0;
  t.mock.method(AllegroOAuth.prototype, 'status', async () => ({ connected: true, account: { id: 'seller-1', login: 'Shop' } }));
  t.mock.method(AllegroOAuth.prototype, 'api', async (_: string, path: string, init?: RequestInit) => {
    if (init?.method === 'POST') { posts++; return Response.json({ id: '222', publication: { status: 'ACTIVE' } }); }
    if (path === '/me') return Response.json({ id: 'seller-1', login: 'Shop' });
    if (path === categoryParametersPath) return Response.json({ parameters: [] });
    return Response.json({}, { status: 404 });
  });
  const responses = await Promise.all([handler(republishRequest(true)), handler(republishRequest(true))]);
  assert.equal(posts, 0);
  assert.ok(responses.every(response => response.status === 202));
  assert.ok(queued.every(job => job.p_input.previousPublication.offerId === '19203702604'));
});

for (const failure of ['rejected', 'rate-limited', 'timeout', 'different-account', 'reactivated']) {
  test(`confirmed replacement remains safe: ${failure}`, async t => {
    prepareRepublication(); let posts = 0;
    t.mock.method(AllegroOAuth.prototype, 'status', async () => ({ connected: true, account: { id: 'seller-1', login: 'Shop' } }));
    t.mock.method(AllegroOAuth.prototype, 'api', async (_: string, path: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        posts++;
        if (failure === 'timeout') throw new AllegroError('timeout', 502);
        if (failure === 'rate-limited') throw new AllegroError('cooldown', 429, 'rate_limited');
        return Response.json({ errors: [{ message: 'Rejected' }] }, { status: 422 });
      }
      if (path === '/me') return Response.json({ id: failure === 'different-account' ? 'other-seller' : 'seller-1' });
      if (path === categoryParametersPath) return Response.json({ parameters: [] });
      return failure === 'reactivated' ? Response.json({ id: '19203702604', publication: { status: 'ACTIVE' } }) : Response.json({}, { status: 404 });
    });
    await handler(republishRequest(true));
    assert.equal(posts, 0, 'provider writes belong to worker');
    if (['different-account', 'reactivated'].includes(failure)) assert.equal(queued.length, 0);
    else assert.equal(queued.length, 1);
  });
}

const csvRequest = (path = '', method = 'POST', body?: unknown) => new Request(`https://panel.example.com/v1/admin/csv/stores${path}`, {
  method, headers: { Authorization: 'Bearer test-session', 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
});

for (const failure of [false, true]) {
  test(`CSV deletion removes only its catalog after database success, failure=${failure}`, async () => {
    records.set('store:csv_own', { ...connection(), metadata: { platform: 'csv' } });
    records.set('product:csv_own:1', { id: '1' });
    records.set('product-override:csv_own:1', { name: 'Edited' });
    records.set('product:csv_other:1', { id: '1' });
    const originalFetch = globalThis.fetch;
    let deletes = 0;
    mock.method(globalThis, 'fetch', async (input: string | URL, init: RequestInit = {}) => {
      const url = new URL(input);
      if (url.pathname === '/rest/v1/stores' && init.method === 'DELETE') {
        assert.equal(url.searchParams.get('provider'), 'eq.csv');
        assert.equal(url.searchParams.get('external_id'), 'eq.csv_own');
        assert.ok(url.searchParams.get('organization_id')?.startsWith('eq.'));
        deletes++;
        // Simulate the transactional stores_cleanup_app_records trigger.
        if (!failure) for (const key of ['store:csv_own','product:csv_own:1','product-override:csv_own:1']) records.delete(key);
        return new Response(null, { status: failure ? 503 : 204 });
      }
      return originalFetch(input, init);
    });
    const response = await handler(csvRequest('/csv_own', 'DELETE'));
    assert.equal(response.status, failure ? 503 : 200);
    assert.equal(deletes, 1);
    for (const key of ['store:csv_own', 'product:csv_own:1', 'product-override:csv_own:1']) assert.equal(records.has(key), failure);
    assert.equal(records.has('product:csv_other:1'), true);
  });
}

test('CSV deletion rejects foreign and wrong-provider connections', async () => {
  records.set('store:csv_foreign', { ...connection('other-owner'), metadata: { platform: 'csv' } });
  assert.equal((await handler(csvRequest('/csv_foreign', 'DELETE'))).status, 403);
  assert.equal(records.has('store:csv_foreign'), true);
  records.set('store:wp_own', connection());
  assert.equal((await handler(csvRequest('/wp_own', 'DELETE'))).status, 404);
  assert.equal(records.has('store:wp_own'), true);
});
test('CSV import registers a persistent catalog, validates rows and never overwrites repeated SKU', async () => {
  const created = await handler(csvRequest());
  assert.equal(created.status, 201);
  const { store_id: id } = await created.json();
  assert.equal(stores[0].provider, 'csv');
  const imported = await handler(csvRequest(`/${id}/import`, 'POST', { rows: [
    { row: 2, product: { sku: '001', name: 'CSV product', regular_price: '12,50', stock_quantity: 0 } },
    { row: 3, product: { sku: '002', name: 'Invalid price', regular_price: '-1' } },
  ] }));
  assert.deepEqual((await imported.json()).results.map((r: any) => r.status), ['imported', 'error']);
  await handler(csvRequest(`/${id}/import`, 'POST', { rows: [{ row: 2, product: { sku: '001', name: 'Do not overwrite' } }] }));
  const listed = await handler(csvRequest(`/${id}/products`, 'GET'));
  const catalog = await listed.json();
  assert.equal(catalog.total, 1);
  assert.equal(catalog.products[0].name, 'CSV product');
  assert.equal(catalog.products[0].regular_price, '12.50');
  const registry = await handler(new Request('https://panel.example.com/v1/admin/integrations/stores', { headers: { Authorization: 'Bearer test-session' } }));
  assert.equal((await registry.json())[0].provider, 'csv');
  const edited = await handler(csvRequest(`/${id}/products/${catalog.products[0].id}`, 'PATCH', { name: 'Edited locally' }));
  assert.equal((await edited.json()).product.name, 'Edited locally');
  const again = await handler(csvRequest());
  assert.equal((await again.json()).store_id, id);
  assert.equal(stores.length, 1);
});
test('CSV import rejects foreign stores and oversized batches without writes', async () => {
  records.set('store:csv_other', { ...connection('other-owner'), metadata: { platform: 'csv' } });
  assert.equal((await handler(csvRequest('/csv_other/import', 'POST', { rows: [{ row: 2, product: { sku: 'x', name: 'x' } }] }))).status, 404);
  const { store_id: id } = await (await handler(csvRequest())).json();
  assert.equal((await handler(csvRequest(`/${id}/import`, 'POST', { rows: Array.from({ length: 26 }, (_, row) => ({ row, product: { sku: String(row), name: 'Product' } })) }))).status, 400);
  assert.equal([...records.keys()].filter(key => key.startsWith('product:')).length, 0);
});
test('CSV registration failure does not create orphaned products or a connection', async () => {
  failDatabase = true;
  assert.equal((await handler(csvRequest())).status, 503);
  assert.equal(records.size, 0);
});

for (const constraint of ['stores_provider_check', 'another_check']) {
  test(`CSV registration handles constraint ${constraint} without retrying or saving records`, async () => {
    const originalFetch = globalThis.fetch;
    let writes = 0;
    mock.method(globalThis, 'fetch', async (input: string | URL, init: RequestInit = {}) => {
      if (new URL(input).pathname === '/rest/v1/stores' && init.method === 'POST') {
        writes++;
        return Response.json({ code: '23514', message: `new row violates check constraint "${constraint}"` }, { status: 400 });
      }
      return originalFetch(input, init);
    });
    const response = await handler(csvRequest());
    assert.equal(response.status, 503);
    const body = await response.json();
    if (constraint === 'stores_provider_check') {
      assert.equal(body.code, 'CSV_SCHEMA_REQUIRED');
      assert.match(body.error, /20261206223000_csv_products.sql/);
    } else {
      assert.equal(body.code, undefined);
      assert.match(body.error, /23514/);
    }
    assert.equal(writes, 1);
    assert.equal(records.size, 0);
    assert.equal(stores.length, 0);
  });
}


test('product sync settings persist, reject foreign stores and block both product directions without deleting data', async () => {
  records.set('store:own', connection());
  records.set('store:foreign', connection('other'));
  records.set('product:own:p1', { id: 'p1', name: 'Preserved' });
  assert.equal((await handler(request('/foreign/product-sync', 'PUT', { enabled: false }))).status, 404);
  assert.equal(syncEnabled, true);
  assert.equal((await handler(request('/own/product-sync', 'PUT', { enabled: 'false' }))).status, 400);
  assert.equal((await handler(request('/own/product-sync', 'PUT', { enabled: false }))).status, 200);
  assert.equal((await (await handler(request('/own/product-sync'))).json()).enabled, false);
  for (const [path, method] of [['/own/catalog/import', 'POST']]) {
    const result = await handler(request(path, method, {}));
    assert.equal(result.status, 409); assert.equal((await result.json()).code, 'product_sync_disabled');
  }
  assert.equal(queued.length, 0); assert.equal(catalogRequests, 0);
  assert.equal(records.get('product:own:p1').name, 'Preserved');
  assert.equal((await handler(request('/own/orders'))).status, 200);
  assert.equal((await handler(request('/own/product-sync', 'PUT', { enabled: true }))).status, 200);
  assert.equal(queued.length, 0, 'enabling does not enqueue a full import');
});

test('unavailable sync settings fail closed before catalog requests', async () => {
  records.set('store:own', connection()); failSync = true;
  assert.equal((await handler(request('/own/catalog/import', 'POST', {}))).status, 503);
  assert.equal(queued.length, 0); assert.equal(catalogRequests, 0);
});


test('disabled PrestaShop sync blocks stock reads and writes but not order reads', async () => {
  records.set('store:ps_own', { ...connection(), metadata: { ...connection().metadata, platform: 'prestashop' } });
  records.set('product:ps_own:1', { id: '1', stock_quantity: 3 });
  syncEnabled = false;
  assert.equal((await handler(prestaRequest('/ps_own/products/1/stock'))).status, 409);
  assert.equal((await handler(prestaRequest('/ps_own/products/1', 'PATCH', { stock_quantity: 8, expected_stock_quantity: 3 }))).status, 409);
  assert.equal(records.get('product:ps_own:1').stock_quantity, 3);
  assert.equal((await handler(prestaRequest('/ps_own/orders'))).status, 200);
});


test('WooCommerce categories are owned and filtered imports accept category 1 and read the complete scope', async () => {
  records.set('store:wp_own', connection());
  const categories = await handler(request('/wp_own/categories'));
  assert.equal(categories.status, 200);
  assert.equal((await categories.json()).categories[0].id, '1');
  assert.equal((await handler(request('/wp_other/categories'))).status, 404);
  const savedConnection = records.get('store:wp_own');
  savedConnection.metadata.catalog_imported_at_by_scope = { '1,7': new Date().toISOString() };
  const response = await handler(request('/wp_own/catalog/import', 'POST', { mode: 'incremental', category_ids: ['7', '1', '7'] }));
  assert.equal(response.status, 202);
  assert.deepEqual(queued[0].p_input.categoryIds, ['1', '7']);
  assert.equal(queued[0].p_input.scope, '1,7');
  assert.equal(queued[0].p_input.incremental, false);
  assert.equal(queued[0].p_input.modifiedAfter, '');
  for (const ids of [['0'], ['bad'], '1', Array(101).fill('1')]) {
    assert.equal((await handler(request('/wp_own/catalog/import', 'POST', { category_ids: ids }))).status, 400);
  }
});

test('conversation closure is isolated by channel and expires with the next message', async t => {
  const status = async () => ({ configured: true, connected: true, account: null });
  t.mock.method(AllegroOAuth.prototype, 'status', status);
  t.mock.method(EbayOAuth.prototype, 'status', status);
  let timestamp = '2026-12-23T12:00:00Z';
  let messageId = 'm1';
  t.mock.method(AllegroOAuth.prototype, 'api', async () => Response.json({
    threads: [{ id: 't1', lastMessageDateTime: timestamp, interlocutor: { login: 'buyer' } }],
  }));
  t.mock.method(EbayOAuth.prototype, 'messagePage', async () => ({
    account: { id: 'shop', username: 'shop' }, offset: 0,
    data: { total: 1, conversations: [{ conversationId: 't1', latestMessage: { messageId, messageBody: 'Test' } }] },
  }));
  const headers = { authorization: 'Bearer fixture', 'content-type': 'application/json' };
  const base = 'https://panel.example.com/v1/admin/';
  const change = async (market: string, version: string, closed: boolean) => {
    const response = await handler(new Request(base + market + '/conversation-closure', {
      method: 'PUT', headers, body: JSON.stringify({ threadId: 't1', version, closed }),
    }));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { closed });
  };
  const read = async (path: string) => {
    const response = await handler(new Request(base + path, { headers }));
    assert.equal(response.status, 200);
    const data = await response.json();
    return (data.threads ?? data.conversations)[0].closed;
  };
  const allegro = 'allegro/messaging/threads';
  const ebay = 'ebay/messages';
  await change('allegro', String(Date.parse(timestamp)), true);
  assert.equal(await read(allegro), true);
  assert.equal(await read(ebay), false);
  await change('ebay', messageId, true);
  assert.equal(await read(ebay), true);
  await change('ebay', messageId, false);
  assert.equal(await read(ebay), false);
  await change('ebay', messageId, true);
  messageId = 'm2';
  timestamp = '2026-12-23T12:01:00Z';
  assert.equal(await read(allegro), false);
  assert.equal(await read(ebay), false);
});

test('product settings and catalog data are versioned, isolated and validated',async()=>{
  records.set('store:wp_own',connection());
  const call = (query='',body?:unknown)=>handler(new Request('https://panel.example.com/v1/admin/catalog/settings'+query,{
    headers:{authorization:'Bearer fixture','content-type':'application/json'},method:body?'PUT':'GET',body:body?JSON.stringify(body):undefined
  }));
  const config=await (await call()).json();
  assert.equal(config.canManage,true);
  config.settings.entries.push({id:'extra',kind:'field',name:'Kod',format:'text',required:true});
  assert.equal((await call('',config)).status,200);
  assert.notEqual((await call('',config)).status,200);
  const url='?store=wp_own&product=11';
  const product=await (await call(url)).json();
  product.values={catalog:'catalog-main',tags:[],fields:{},locations:{}};
  assert.equal((await call(url,product)).status,400);
  product.values.fields.extra='abc';
  assert.equal((await call(url,product)).status,200);
  assert.equal((await (await call(url)).json()).values.fields.extra,'abc');
  const saved = await (await call(url)).json();
  const rules = [{id:'test',name:'Kod magazynu',catalog:'catalog-main',group:'',enabled:true,
    event:'stock',conditions:[],actions:[{target:'extra',op:'set',value:'MAG'}],stop:false}];
  assert.equal((await call('',{version:saved.version,rules})).status,200);
  assert.notEqual((await call(url,saved)).status,200);
  const updated = await (await call(url)).json();
  updated.values.fields['warehouse-main']=5;
  assert.equal((await call(url,updated)).status,200);
  const result = await (await call(url)).json();
  assert.equal(result.values.fields.extra,'MAG');
  assert.deepEqual(result.values.runs[0].names,['Kod magazynu']);
  assert.equal((await (await call('?store=wp_own&product=12')).json()).values,undefined);
  assert.equal((await call('?store=foreign&product=11')).status,403);
  assert.notEqual((await call(url,product)).status,200);
});
