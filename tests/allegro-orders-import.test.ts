import { test, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const records = new Map<string, any>();
mock.module('../backend/lib/app-store.ts', { namedExports: { getStore: ({ name }: { name: string }) => {
  assert.ok(['sellio-connector', 'sellio-allegro', 'sellio-ebay', 'sellio-ai', 'sellio-mailboxes'].includes(name), 'namespace must be allowed by app_records_namespace_check');
  return {
    get: async (key: string) => records.get(key) ?? null,
    getMany: async (keys: string[]) => new Map(keys.filter(key => records.has(key)).map(key => [key, records.get(key)])),
    setJSON: async (key: string, value: any) => { records.set(key, value); },
    list: async ({ prefix }: { prefix: string }) => ({ blobs: [...records.keys()].filter(key => key.startsWith(prefix)).map(key => ({ key })) }),
  };
} } });
const { importAllegroOrders, listAllegroOrders } = await import('../backend/lib/allegro-orders.ts');
beforeEach(() => records.clear());

test('a removed checkout form records an exception and atomically advances to the following event', async () => {
  const commits: Record<string, any>[] = [];
  records.set('sync:owner:seller', { eventId: 'old', snapshotAt: new Date().toISOString() });
  const service = { status: async () => ({ connected: true, account: { id: 'seller' } }), api: async (_account: string, path: string) => {
    if (path.includes('/events?')) return Response.json({ events: [{ id: 'removed', checkoutForm: { id: 'gone' } }, { id: 'next', checkoutForm: { id: 'present' } }] });
    if (path.endsWith('/gone')) return Response.json({}, { status: 404 });
    if (path.endsWith('/present')) return Response.json({ id: 'present' });
    throw new Error(`Unexpected request ${path}`);
  } };
  await importAllegroOrders(service as any, 'owner', { sellerId: 'seller', strict: true, guard: () => {},
    write: async (key, value) => { records.set(key, value); },
    commitEvent: async batch => { commits.push(batch); for (const [key, value] of Object.entries(batch)) records.set(key, value); },
  });
  assert.equal(commits.length, 2);
  assert.equal(commits[0]['exception:owner:seller:removed'].reason, 'checkout_form_removed');
  assert.equal(commits[0]['sync:owner:seller'].eventId, 'removed');
  assert.equal(commits[1]['order:owner:seller:present'].id, 'present');
  assert.equal(records.get('sync:owner:seller').eventId, 'next');
});

test('incremental imports do not move the periodic snapshot timestamp', async () => {
  const snapshotAt = new Date(Date.now() - 3_600_000).toISOString();
  records.set('sync:owner:seller', { snapshotAt });
  const service = { status: async () => ({ connected: true, account: { id: 'seller' } }), api: async (_account: string, path: string) => {
    assert.ok(path.startsWith('/order/events?')); return Response.json({ events: [] });
  } };
  await importAllegroOrders(service as any, 'owner', { sellerId: 'seller', strict: true, guard: () => {}, write: async (key, value) => { records.set(key, value); } });
  assert.equal(records.get('sync:owner:seller').snapshotAt, snapshotAt);
});

test('durable import resumes snapshot checkpoint and never advances a failed event', async () => {
  const paths: string[] = [];
  const service = {
    status: async () => ({ connected: true, account: { id: 'seller' } }),
    api: async (_account: string, path: string) => {
      paths.push(path);
      if (path.includes('/checkout-forms?')) return Response.json({ checkoutForms: [{ id: 'order-101' }] });
      if (path.includes('/events?')) return Response.json({ events: [{ id: 'event-1', checkoutForm: { id: 'order-fail' } }] });
      return Response.json({}, { status: 503 });
    },
  };
  let checkpoint: any;
  const options = { sellerId: 'seller', strict: true as const, guard: () => {}, checkpoint: { offset: 100, imported: 100 },
    saveCheckpoint: async (value: any) => { checkpoint = value; },
    write: async (key: string, value: any) => { records.set(key, value); } };
  await assert.rejects(importAllegroOrders(service as any, 'owner', options), { status: 503 });
  assert.ok(paths[0].endsWith('offset=100'));
  assert.equal(checkpoint.snapshotDone, true);
  assert.equal(checkpoint.imported, 101);
  assert.equal(records.has('sync:owner:seller'), false);
  assert.equal(records.get('order:owner:seller:order-101').id, 'order-101');
});

test('durable import cannot write after losing its lease', async () => {
  let writes = 0;
  const service = { status: async () => ({ connected: true, account: { id: 'seller' } }) };
  await assert.rejects(importAllegroOrders(service as any, 'owner', {
    sellerId: 'seller', strict: true, guard: () => { throw new Error('lease lost'); }, write: async () => { writes++; },
  }), /lease lost/);
  assert.equal(writes, 0);
});

test('imports and reads orders using a namespace supported by the deployed schema', async () => {
  const service = {
    status: async () => ({ connected: true, account: { id: 'seller' } }),
    api: async (_account: string, path: string) => {
      if (path === '/order/checkout-forms?limit=100') return Response.json({ checkoutForms: [{ id: 'order-1', summary: { totalToPay: { amount: '25', currency: 'PLN' } } }] });
      if (path === '/order/events?limit=100') return Response.json({ events: [] });
      throw new Error(`Unexpected path: ${path}`);
    },
  };
  const result = await importAllegroOrders(service as any, 'owner');
  assert.equal(result.imported, 1);
  assert.equal(result.orders[0].id, 'order-1');
  assert.equal((await listAllegroOrders(service as any, 'owner')).total, 1);
  assert.equal((await listAllegroOrders(service as any, 'other-owner')).total, 0);
});

function fixture() {
  let seller = 'seller-A';
  const paths: string[] = [];
  const service = {
    status: async () => ({ connected: !!seller, account: seller ? { id: seller } : null }),
    api: async (_owner: string, path: string, _init: RequestInit, expectedSeller: string) => {
      assert.equal(expectedSeller, seller, 'every request must pin the seller that owns its token');
      paths.push(`${seller}:${path}`);
      if (path.startsWith('/order/checkout-forms?')) return Response.json({ checkoutForms: [{ id: `${seller}-order`, buyer: { email: `${seller}@example.invalid` } }] });
      if (path.startsWith('/order/events?')) return Response.json({ events: [{ id: `${seller}-event` }] });
      throw new Error('Unexpected API request');
    },
  };
  return { service, paths, setSeller: (value: string) => { seller = value; } };
}

test('seller switch isolates orders and cursors; reconnecting the first seller restores its history', async () => {
  const { service, paths, setSeller } = fixture();
  await importAllegroOrders(service as any, 'owner');
  setSeller('seller-B');
  assert.equal((await listAllegroOrders(service as any, 'owner')).total, 0);
  const result = await importAllegroOrders(service as any, 'owner');
  assert.deepEqual(result.orders.map(order => order.id), ['seller-B-order']);
  assert.ok(paths.includes('seller-B:/order/events?limit=100'));
  assert.ok(!paths.some(path => path.startsWith('seller-B:') && path.includes('seller-A-event')));
  setSeller('seller-A');
  assert.deepEqual((await listAllegroOrders(service as any, 'owner')).orders.map(order => order.id), ['seller-A-order']);
  await importAllegroOrders(service as any, 'owner');
  assert.ok(paths.includes('seller-A:/order/events?limit=100&from=seller-A-event'));
});

test('unscoped legacy history is preserved but never guessed from the last sync seller', async () => {
  const { service } = fixture();
  records.set('order:owner:old-order', { id: 'old-order', email: 'old@example.invalid' });
  records.set('sync:owner', { allegroAccountId: 'seller-A', eventId: 'legacy-event' });
  assert.equal((await listAllegroOrders(service as any, 'owner')).total, 0);
  const result = await importAllegroOrders(service as any, 'owner');
  assert.deepEqual(result.orders.map(order => order.id), ['seller-A-order']);
  assert.ok(records.has('order:owner:old-order'), 'do not delete legacy data during isolation');
});

test('disconnected account cannot read historical orders or start an import', async () => {
  const { service, paths, setSeller } = fixture();
  await importAllegroOrders(service as any, 'owner');
  const count = paths.length;
  setSeller('');
  await assert.rejects(listAllegroOrders(service as any, 'owner'), { status: 409 });
  await assert.rejects(importAllegroOrders(service as any, 'owner'), { status: 409 });
  assert.equal(paths.length, count);
});

test('a seller change during import cannot expose or save data in the new seller partition', async () => {
  const { service, setSeller } = fixture();
  const original = service.api;
  service.api = async (...args) => {
    const result = await original(...args);
    setSeller('seller-B');
    return result;
  };
  await assert.rejects(importAllegroOrders(service as any, 'owner'), { status: 409 });
  assert.equal((await listAllegroOrders(service as any, 'owner')).total, 0);
  assert.ok(![...records.keys()].some(key => key.includes(':seller-B:')));
});

test('an order detail failure does not advance the seller cursor past the failed event', async () => {
  const { service } = fixture();
  records.set('sync:owner:seller-A', { eventId: 'previous-event', allegroAccountId: 'seller-A' });
  service.api = async (_owner, path, _init, expectedSeller) => {
    assert.equal(expectedSeller, 'seller-A');
    if (path.startsWith('/order/checkout-forms?')) return Response.json({ checkoutForms: [] });
    if (path.startsWith('/order/events?')) return Response.json({ events: [{ id: 'failed-event', checkoutForm: { id: 'order-missing' } }] });
    return Response.json({}, { status: 429 });
  };
  await importAllegroOrders(service as any, 'owner');
  assert.equal(records.get('sync:owner:seller-A').eventId, 'previous-event');
});
