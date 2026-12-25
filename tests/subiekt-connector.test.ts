import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
const records = new Map<string, any>([['store:sgt_test', { secret_hash: createHash('sha256').update('test-token').digest('hex'), metadata: { platform: 'subiekt' } }]]);
mock.module('../backend/lib/app-store.ts', { namedExports: { getStore: () => ({ get: async (key: string) => records.get(key), setJSON: async (key: string, value: any) => { records.set(key, value); } }) } });
const { default: handler } = await import('../backend/handlers/connector.mts');
const row = { id: '1', name: 'Test', sku: 'A', price: 2, stock: 5, active: true, currency: 'PLN' };
function request(token = 'test-token', products = [row]) {
  return new Request('https://sellnexo.pl/v1/connector/subiekt/products', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'x-sellio-store-id': 'sgt_test' }, body: JSON.stringify({ version: 1, products }) });
}
test('requires a token and validates the whole batch before saving', async () => {
  assert.equal((await handler(request('wrong'))).status, 401);
  assert.equal((await handler(request('test-token', [row, { ...row, id: 'bad' }]))).status, 422);
  assert.equal(records.has('product:sgt_test:1'), false);
});
test('retry updates one source product without duplicates and accepts zero stock', async () => {
  assert.equal((await handler(request())).status, 200);
  assert.equal((await handler(request('test-token', [{ ...row, stock: 0 }]))).status, 200);
  assert.equal(records.get('product:sgt_test:1').stock_quantity, 0);
  assert.equal([...records.keys()].filter(key => key.startsWith('product:')).length, 1);
});
test('empty catalog batches still record a successful sync heartbeat', async () => {
  const response = await handler(request('test-token', []));
  assert.equal(response.status, 200);
  assert.deepEqual(records.get('subiekt-sync:sgt_test').received, 0);
  assert.equal(typeof records.get('subiekt-sync:sgt_test').last_received_at, 'string');
});
