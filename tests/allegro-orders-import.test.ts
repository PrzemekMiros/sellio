import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

const records = new Map<string, any>();
mock.module('../netlify/lib/app-store.ts', { namedExports: { getStore: ({ name }: { name: string }) => {
  assert.ok(['sellio-connector', 'sellio-allegro', 'sellio-ebay', 'sellio-ai', 'sellio-mailboxes'].includes(name), 'namespace must be allowed by app_records_namespace_check');
  return {
    get: async (key: string) => records.get(key) ?? null,
    setJSON: async (key: string, value: any) => { records.set(key, value); },
    list: async ({ prefix }: { prefix: string }) => ({ blobs: [...records.keys()].filter(key => key.startsWith(prefix)).map(key => ({ key })) }),
  };
} } });
const { importAllegroOrders, listAllegroOrders } = await import('../netlify/lib/allegro-orders.ts');

test('imports and reads orders using a namespace supported by the deployed schema', async () => {
  const service = {
    status: async () => ({ account: { id: 'seller' } }),
    api: async (_account: string, path: string) => {
      if (path === '/order/checkout-forms?limit=100') return Response.json({ checkoutForms: [{ id: 'order-1', summary: { totalToPay: { amount: '25', currency: 'PLN' } } }] });
      if (path === '/order/events?limit=100') return Response.json({ events: [] });
      throw new Error(`Unexpected path: ${path}`);
    },
  };
  const result = await importAllegroOrders(service as any, 'owner');
  assert.equal(result.imported, 1);
  assert.equal(result.orders[0].id, 'order-1');
  assert.equal((await listAllegroOrders('owner')).total, 1);
  assert.equal((await listAllegroOrders('other-owner')).total, 0);
});
