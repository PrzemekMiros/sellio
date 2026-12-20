import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

let rows: unknown = [];
const writes: any[] = [];
mock.module('../backend/lib/database-store.ts', { namedExports: { databaseRequest: async (_path: string, init?: RequestInit) => {
  if (init?.method === 'POST') { writes.push(JSON.parse(String(init.body))); return new Response(null, { status: 201 }); }
  return Response.json(rows);
} } });
const { productSyncEnabled, saveProductSync } = await import('../backend/lib/product-sync.ts');

test('new connections default off, explicit settings are scoped and malformed responses fail closed', async () => {
  for (const provider of ['allegro', 'ebay', 'woocommerce', 'prestashop'] as const) {
    rows = []; assert.equal(await productSyncEnabled(provider, 'account-a'), false);
    rows = [{ enabled: false }]; assert.equal(await productSyncEnabled(provider, 'account-a'), false);
    rows = [{ enabled: true }]; assert.equal(await productSyncEnabled(provider, 'account-a'), true);
    await saveProductSync(provider, 'account-a', false);
    assert.equal(writes.at(-1).record_key, `${['allegro', 'ebay'].includes(provider) ? 'account' : 'store'}:account-a`);
    assert.equal(writes.at(-1).enabled, false);
  }
  rows = [{ enabled: 'true' }]; await assert.rejects(productSyncEnabled('ebay', 'a'));
});

test('migration preserves existing connections, cascades cleanup and denies browser access', async () => {
  const db = await PGlite.create();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create table app_records(namespace text, record_key text, payload jsonb, primary key(namespace,record_key));
      insert into app_records values ('sellio-connector','store:old','{}'), ('sellio-ebay','account:old','{}');`);
    await db.exec(await readFile(new URL('../supabase/migrations/20261220220000_integration_product_sync.sql', import.meta.url), 'utf8'));
    assert.equal((await db.query('select * from integration_product_sync where enabled')).rows.length, 2);
    await db.exec("insert into app_records values ('sellio-connector','store:new','{}')");
    assert.equal((await db.query("select * from integration_product_sync where record_key='store:new'")).rows.length, 0);
    await db.exec("update integration_product_sync set enabled=false where record_key='store:old'; update app_records set payload='{}' where record_key='store:old'");
    assert.equal((await db.query<{ enabled: boolean }>("select enabled from integration_product_sync where record_key='store:old'")).rows[0].enabled, false);
    await db.exec("delete from app_records where record_key in ('store:old','account:old')");
    assert.equal((await db.query('select * from integration_product_sync')).rows.length, 0);
    await db.exec('set role authenticated');
    await assert.rejects(db.query('select * from integration_product_sync'), /permission denied/);
  } finally { await db.close(); }
});
