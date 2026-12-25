import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
const records = new Map<string, any>([['store:sgt_test', { secret_hash: createHash('sha256').update('test-token').digest('hex'), metadata: { platform: 'subiekt' } }]]);
mock.module('../backend/lib/app-store.ts', { namedExports: { getStore: () => ({ get: async (key: string) => records.get(key), setJSON: async (key: string, value: any) => { records.set(key, value); } }) } });
let commands: any[] = [];
let lastBatch: any[] = [];
mock.module('../backend/lib/database-store.ts', { namedExports: { databaseRequest: async (path: string, init: RequestInit = {}) => {
  if (path.startsWith('stores?')) return Response.json([{ organization_id: 'org-test' }]);
  const payload = JSON.parse(String(init.body || '{}'));
  if (path === 'rpc/preview_subiekt_inventory') return Response.json({ accepted: payload.p_items.length, seed_sellnexo: [], update_sellnexo: [], commands, conflicts: [] });
  if (path === 'rpc/reconcile_subiekt_inventory') {
    lastBatch = payload.p_items;
    return Response.json({ accepted: lastBatch.length, commands, conflicts: [] });
  }
  throw new Error(`Unexpected database request: ${path}`);
} } });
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
test('central stock requires integer quantities and sends source snapshots to the database', async () => {
  const fractional = await handler(request('test-token', [{ ...row, stock: 1.5 }]));
  assert.equal(fractional.status, 422);
  const saved = await handler(request());
  assert.equal(saved.status, 200);
  assert.deepEqual(lastBatch.map(item => [item.id, item.stock]), [['1', 5]]);
});
test('PW/RW commands remain server-gated until the account explicitly enables writeback', async () => {
  commands = [{ id: '1', sku: 'A', name: 'Test', expected_external_stock: 5, target_stock: 7 }];
  let response = await handler(request());
  let result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.stock_sync.pending_writeback, 1);
  assert.deepEqual(result.stock_sync.commands, []);

  const connection = records.get('store:sgt_test');
  connection.metadata.stock_writeback_enabled = true;
  records.set('store:sgt_test', connection);
  response = await handler(request());
  result = await response.json();
  assert.equal(result.stock_sync.pending_writeback, 0);
  assert.deepEqual(result.stock_sync.commands, commands);
});
test('stock preview and post-Sfera verification call separate inventory actions', async () => {
  const headers = { authorization: 'Bearer test-token', 'x-sellio-store-id': 'sgt_test', 'content-type': 'application/json' };
  const body = JSON.stringify({ version: 1, items: [{ id: '1', name: 'Test', sku: 'A', stock: 5 }] });
  const before = records.has('product:sgt_test:1');
  const preview = await handler(new Request('https://sellnexo.pl/v1/connector/subiekt/stock-preview', { method: 'POST', headers, body }));
  assert.equal(preview.status, 200);
  assert.equal(records.has('product:sgt_test:1'), before, 'preview is read-only');
  const verified = await handler(new Request('https://sellnexo.pl/v1/connector/subiekt/stock-sync', { method: 'POST', headers, body }));
  assert.equal(verified.status, 200);
  assert.deepEqual(lastBatch.map(item => item.stock), [5]);
  assert.equal(records.get('product:sgt_test:1').stock_quantity, 5, 'verified Subiekt stock refreshes the SellNexo catalog snapshot');
});
test('Sfera writeback uses PW/RW documents and never writes Subiekt SQL tables directly', () => {
  const script = readFileSync(new URL('../connectors/subiekt-gt/Sync-Subiekt.ps1', import.meta.url), 'utf8');
  assert.match(script, /SuDokumentyManager\.DodajPW/);
  assert.match(script, /SuDokumentyManager\.DodajRW/);
  assert.match(script, /\.Pozycje\.Dodaj\(/);
  assert.match(script, /\.IloscJm\s*=/);
  assert.match(script, /stock_writeback_enabled/);
  assert.match(script, /WriteBackVerified/);
  assert.match(script, /ApprovedPlanHash/);
  assert.match(script, /-Preview/);
  assert.doesNotMatch(script, /^\s*(?:INSERT\s+INTO|UPDATE\s+dbo\.|DELETE\s+FROM|MERGE\s+INTO)\b/im);
});
