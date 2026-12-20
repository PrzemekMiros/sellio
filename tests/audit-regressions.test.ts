import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { sealIntegration, openIntegration } from '../backend/lib/integration-secrets.ts';
import { normalizePackingOrder } from '../src/lib/packing.ts';
import { packingResponse } from '../backend/lib/packing.ts';
import { redactReplyContext } from '../backend/lib/ai-descriptions.ts';

test('packing fails closed for unpaid, cancelled, Allegro-fulfilled and conflicting orders, but permits ready COD', async () => {
  const ready = { id: 'one', status: 'new', items: [{ id: 'item', quantity: 1 }], allegro: { status: 'READY_FOR_PROCESSING', revision: 'r1', fulfillment: { status: 'NEW', provider: { id: 'SELLER' } }, payment: { type: 'CASH_ON_DELIVERY' } } };
  assert.equal(normalizePackingOrder(ready).eligible, true);
  for (const order of [
    { ...ready, allegro: { ...ready.allegro, status: 'FILLED_IN' } },
    { ...ready, allegro: { ...ready.allegro, status: 'CANCELLED' } },
    { ...ready, allegro: { ...ready.allegro, fulfillment: { status: 'NEW', provider: { id: 'ALLEGRO' } } } },
    { ...ready, source_conflict: true },
  ]) assert.equal(normalizePackingOrder(order).eligible, false);
  let writes = 0;
  const store = { getWithMetadata: async () => null, setJSON: async () => { writes++; return { modified: true }; } };
  for (const action of ['claim', 'complete']) {
    const request = new Request('https://test/packing', { method: 'POST', body: JSON.stringify({ action, orderId: 'one', revision: 0 }) });
    const response = await packingResponse(request, store as any, 'packing:test', 'owner', async () => [ready], async () => ({ ...ready, allegro: { ...ready.allegro, revision: 'r2' } }));
    assert.equal(response.status, 409);
  }
  assert.equal(writes, 0);
});

test('integration credentials round-trip without plaintext at rest and remain bound to the store', () => {
  process.env.SELLIO_INTEGRATION_ENCRYPTION_KEY = Buffer.alloc(32, 13).toString('base64');
  const original = { owner_id: 'owner', metadata: { name: 'Shop', catalog_token: 'catalog-secret', api_token: 'invoice-secret' } };
  const sealed = sealIntegration('sellio-connector', 'store:one', original);
  assert.equal(JSON.stringify(sealed).includes('catalog-secret'), false);
  assert.equal(JSON.stringify(sealed).includes('invoice-secret'), false);
  assert.equal(openIntegration('sellio-connector', 'store:one', sealed).metadata.catalog_token, 'catalog-secret');
  assert.throws(() => openIntegration('sellio-connector', 'store:other', sealed));
  assert.equal(original.metadata.catalog_token, 'catalog-secret');
  delete process.env.SELLIO_INTEGRATION_ENCRYPTION_KEY;
  assert.throws(() => sealIntegration('sellio-connector', 'store:one', original));
});

test('reply context removes direct contact details and order identifiers', () => {
  const text = redactReplyContext('Kontakt customer@example.com +48 123 456 789 https://example.com/secret 123456789012');
  for (const privateValue of ['customer@example.com', '123 456 789', 'example.com', '123456789012']) assert.equal(text.includes(privateValue), false);
});

test('shop current state uses source versions and refuses conflicting duplicate events', async () => {
  const db = await PGlite.create();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create table stores(id uuid primary key, external_id text, provider text);`);
    for (const file of ['20261203190000_app_records.sql', '20261220020000_current_shop_orders.sql']) await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'));
    await db.exec(`select write_app_record('sellio-connector','store:a','{}'); select write_app_record('sellio-connector','store:b','{}');`);
    const ingest = (id: string, status: string, modified_at: string, store = 'a') => db.query<{ accepted: boolean }>('select ingest_shop_order($1,$2,$3::jsonb) accepted', [store, id, JSON.stringify({ event_type: 'order.updated', data: { id: '1', status, modified_at } })]);
    const current = async () => (await db.query<{ payload: any }>("select payload from app_records where record_key='order:a:1'")).rows[0].payload;
    await ingest('cancel', 'cancelled', '2026-12-20T12:00:00Z');
    await ingest('late', 'processing', '2026-12-20T11:00:00Z');
    assert.equal((await current()).status, 'cancelled');
    assert.equal((await ingest('cancel', 'cancelled', '2026-12-20T12:00:00Z')).rows[0].accepted, false);
    await assert.rejects(ingest('cancel', 'processing', '2026-12-20T12:00:00Z'), /event_identity_conflict/);
    await ingest('same-version', 'processing', '2026-12-20T12:00:00Z');
    assert.equal((await current()).source_conflict, true);
    assert.equal((await current()).status, 'cancelled');
    const expected = await current();
    const reconcile = (snapshot: any) => db.query<{ accepted: boolean }>('select reconcile_shop_order($1,$2::jsonb,$3::jsonb) accepted', ['a', JSON.stringify(snapshot), JSON.stringify({ id: '1', status: 'cancelled', modified_at: '2026-12-20T12:00:00Z' })]);
    assert.equal((await reconcile({ ...expected, status: 'wrong' })).rows[0].accepted, false);
    assert.equal((await reconcile(expected)).rows[0].accepted, true);
    assert.equal((await current()).source_conflict, undefined);
    await ingest('cancel', 'processing', '2026-12-20T12:00:00Z', 'b');
    assert.equal((await current()).status, 'cancelled');
    await ingest('invalid', 'processing', 'not-a-date');
    assert.equal((await current()).source_conflict, true);
  } finally { await db.close(); }
});

test('retention preserves unknown and active operations while expiring terminal private inputs', async () => {
  const db = await PGlite.create();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create table jobs(id int primary key,status text,updated_at timestamptz,retry_safe boolean,error_code text);
      create table job_inputs(job_id int,input jsonb);
      create table catalog_import_items(job_id int);
      insert into jobs values (1,'succeeded',now()-interval '100 days',true,null),(2,'unknown',now()-interval '100 days',false,null),(3,'running',now()-interval '100 days',true,null),(4,'failed',now()-interval '8 days',true,null);
      insert into job_inputs select id,'{}' from jobs;
      insert into catalog_import_items values(4);`);
    await db.exec(await readFile(new URL('../supabase/migrations/20261220070000_operation_input_retention.sql', import.meta.url), 'utf8'));
    await db.exec('select prune_operation_inputs()');
    assert.deepEqual((await db.query('select job_id from job_inputs order by job_id')).rows, [{ job_id: 2 }, { job_id: 3 }, { job_id: 4 }]);
    assert.deepEqual((await db.query('select retry_safe,error_code from jobs where id=4')).rows, [{ retry_safe: false, error_code: 'input_expired' }]);
  } finally { await db.close(); }
});
