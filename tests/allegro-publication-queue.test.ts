import assert from 'node:assert/strict';
import test from 'node:test';
import { rememberPublication, listOffersWithQueue } from '../netlify/lib/allegro-publication-queue.ts';
import { publishOffer } from '../netlify/lib/allegro-offers.ts';
import type { DatabaseStore } from '../netlify/lib/database-store.ts';
import type { AllegroOAuth } from '../netlify/lib/allegro-oauth.ts';

function fixture() {
  const records = new Map<string, any>();
  const store = {
    setJSON: async (key: string, value: any) => { records.set(key, value); },
    get: async (key: string) => records.get(key),
    delete: async (key: string) => { records.delete(key); },
    list: async ({ prefix }: { prefix: string }) => ({ blobs: [...records.keys()].filter(key => key.startsWith(prefix)).map(key => ({ key })) }),
  } as unknown as DatabaseStore;
  let operationStatus = 202;
  let nativeStatus = 'INACTIVE';
  const row = () => ({ id: '123', name: 'Lampa testowa', external: { id: 'SKU-123' }, publication: { status: nativeStatus } });
  const service = { api: async (_account: string, path: string, init?: RequestInit) => {
    if (path.includes('/operations/')) {
      assert.equal(init?.redirect, 'manual');
      return operationStatus === 303 ? new Response(null, { status: 303 }) : Response.json({ errors: [{ message: 'Błąd publikacji' }] }, { status: operationStatus });
    }
    if (path === '/sale/product-offers/123') return Response.json({ ...row(), validation: { errors: operationStatus === 422 ? [{ message: 'Błąd publikacji' }] : [] } });
    const url = new URL(path, 'https://example.com');
    const status = url.searchParams.get('publication.status');
    const offers = !status || status === nativeStatus ? [row()] : [];
    return Response.json({ offers, totalCount: offers.length });
  } } as unknown as AllegroOAuth;
  const list = (status: string, extra = '', account = 'owner') => listOffersWithQueue(store, service, account, new Request(`https://example.com/offers?counts=true&status=${status}${extra}`));
  return { store, service, records, list, setOperation: (status: number) => { operationStatus = status; }, setStatus: (status: string) => { nativeStatus = status; } };
}

test('accepted draft moves to queue with matching counts, persists across list requests, then becomes active', async () => {
  const f = fixture();
  await rememberPublication(f.store, 'owner', '123', 'op-1');
  const drafts = await f.list('INACTIVE');
  assert.equal(drafts.totalCount, 0);
  assert.equal(drafts.offers.length, 0);
  assert.equal(drafts.statusCounts.INACTIVE, 0);
  assert.equal(drafts.statusCounts.ACTIVATING, 1);
  const queue = await f.list('ACTIVATING');
  assert.equal(queue.totalCount, 1);
  assert.equal(queue.offers[0].publication.status, 'ACTIVATING');
  assert.equal((await f.list('ACTIVATING', '&phrase=SKU-123')).offers.length, 1);
  assert.equal((await f.list('ACTIVATING', '&phrase=missing')).totalCount, 0);
  assert.equal((await f.list('ACTIVATING', '&offset=1&limit=1')).offers.length, 0);
  assert.equal((await f.list('ACTIVATING', '', 'other-owner')).offers.length, 0);
  f.setOperation(303);
  // Completed operation with stale listing still stays queued.
  assert.equal((await f.list('ACTIVATING')).offers.length, 1);
  f.setStatus('ACTIVE');
  assert.equal((await f.list('ACTIVATING')).totalCount, 0);
  assert.equal((await f.list('ACTIVE')).offers.length, 1);
  assert.equal(f.records.size, 0);
});

test('native ACTIVATING is deduplicated and transient operation failures do not lose the queue', async () => {
  const f = fixture();
  await rememberPublication(f.store, 'owner', '123', 'op-1');
  f.setStatus('ACTIVATING');
  f.setOperation(503);
  const queue = await f.list('ACTIVATING');
  assert.equal(queue.offers.length, 1);
  assert.equal(queue.totalCount, 1);
  assert.equal(queue.statusCounts.ACTIVATING, 1);
});

test('relisting leaves ended tab while pending and expired operations can reconcile confirmed active offers', async () => {
  const f = fixture();
  await rememberPublication(f.store, 'owner', '123', 'op-1');
  f.setStatus('ENDED');
  assert.equal((await f.list('ENDED')).totalCount, 0);
  assert.equal((await f.list('ACTIVATING')).offers.length, 1);
  f.setOperation(404); f.setStatus('ACTIVE');
  assert.equal((await f.list('ACTIVATING')).totalCount, 0);
});

test('rejected operation leaves queue and remains visible as an error', async () => {
  const f = fixture();
  await rememberPublication(f.store, 'owner', '123', 'op-1');
  f.setOperation(422);
  assert.equal((await f.list('ACTIVATING')).totalCount, 0);
  const errors = await f.list('ERROR');
  assert.equal(errors.offers.length, 1);
  assert.equal(errors.totalCount, 1);
  assert.equal(errors.offers[0].validation.errors[0].message, 'Błąd publikacji');
  assert.equal(errors.statusCounts.ERROR, 1);
});

test('new offer accepted with a stale status returns its operation and queued status', async () => {
  const service = { api: async () => Response.json({ id: '123', publication: { status: 'INACTIVE' } }, { status: 202, headers: { location: 'https://api.allegro.pl/sale/product-offers/123/operations/op-1' } }) } as unknown as AllegroOAuth;
  const draft = { productId: 'p1', title: 'Lampa robocza LED 12V', price: '149.9', quantity: 3,
    categoryId: '12345', ean: '5901234567890', description: '<p>Opis produktu</p>',
    images: ['https://example.com/lampa.jpg'], condition: 'new', shippingRatesId: 'shipping-1',
    returnPolicyId: 'return-1', warrantyId: 'warranty-1', handlingTime: 'PT24H', responsibleProducerName: 'ACME Polska' };
  const result = await publishOffer(service, 'owner', 'store', draft);
  assert.equal(result.status, 'ACTIVATING');
  assert.equal(result.pending, true);
  assert.equal(result.operation, 'op-1');
});
