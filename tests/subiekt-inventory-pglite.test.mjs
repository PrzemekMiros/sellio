import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

test('Subiekt central inventory preview, synchronization and manual conflicts', async () => {
  const db = new PGlite();
  const org = '10000000-0000-4000-8000-000000000001';
  const owner = '20000000-0000-4000-8000-000000000001';
  const foreignOrg = '30000000-0000-4000-8000-000000000001';
  const foreignOwner = '40000000-0000-4000-8000-000000000001';
  const store = 'sgt_0123456789abcdef01';
  const query = async (text, params = []) => (await db.query(text, params)).rows[0];
  const reconcile = async (items) => (await query('select reconcile_subiekt_inventory($1::uuid,$2::text,$3::jsonb) as result', [org, store, JSON.stringify(items)])).result;
  const preview = async (items) => (await query('select preview_subiekt_inventory($1::uuid,$2::text,$3::jsonb) as result', [org, store, JSON.stringify(items)])).result;
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema auth;
      create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
      create table organizations(id uuid primary key);
      create table organization_members(organization_id uuid,user_id uuid,role text);
      create table stores(id uuid primary key default gen_random_uuid(),organization_id uuid not null,provider text not null,external_id text not null);
      insert into organizations values('${org}'),('${foreignOrg}');
      insert into organization_members values('${org}','${owner}','owner'),('${foreignOrg}','${foreignOwner}','owner');
      insert into stores(organization_id,provider,external_id) values('${org}','subiekt','${store}');
      grant usage on schema auth to authenticated;
      grant select on organization_members to authenticated,service_role;
    `);
    await db.exec(await readFile(new URL('../supabase/migrations/20261217230000_inventory_reservations.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../supabase/migrations/20261225220000_subiekt_inventory_sync.sql', import.meta.url), 'utf8'));

    const item = [{ id: '1001', name: 'Subiekt item', sku: 'S-1001', stock: 3 }];
    const plan = await preview(item);
    assert.equal(plan.seed_sellnexo.length, 1);
    assert.equal((await query("select count(*)::integer as n from inventory_items where source_ref=$1", [`subiekt:${store}:1001`])).n, 0, 'preview must be read-only');

    assert.equal((await reconcile(item)).accepted, 1);
    const inventory = await query("select id,on_hand,version from inventory_items where source_ref=$1", [`subiekt:${store}:1001`]);
    assert.equal(inventory.on_hand, 3, 'first Subiekt sync seeds central physical stock');

    await query('select adjust_subiekt_inventory($1::uuid,$2::uuid,$3::bigint,$4::integer,$5::integer)', [owner, inventory.id, inventory.version, 4, 0]);
    const outboundPreview = await preview(item);
    assert.deepEqual(outboundPreview.commands.map(({ expected_external_stock, target_stock }) => [expected_external_stock, target_stock]), [[3, 4]]);
    const outbound = await reconcile(item);
    assert.deepEqual(outbound.commands.map(({ id, expected_external_stock, target_stock }) => [id, expected_external_stock, target_stock]), [['1001', 3, 4]]);
    assert.deepEqual((await reconcile(item)).commands, outbound.commands, 'writeback retries carry the same absolute target');
    assert.deepEqual((await reconcile([{ ...item[0], stock: 4 }])).commands, [], 'Sfera reread verifies the PW/RW target and advances baseline');

    let current = await query('select id,on_hand,version from inventory_items where id=$1', [inventory.id]);
    await query('select adjust_subiekt_inventory($1::uuid,$2::uuid,$3::bigint,$4::integer,$5::integer)', [owner, current.id, current.version, 5, 0]);
    const conflict = await reconcile([{ ...item[0], stock: 6 }]);
    assert.equal(conflict.commands.length, 0, 'different changes from both sides are paused');
    assert.deepEqual(conflict.conflicts.map(({ sellnexo_stock, subiekt_stock }) => [sellnexo_stock, subiekt_stock]), [[5, 6]]);
    const listed = (await query('select list_subiekt_inventory($1::uuid,$2::text) as result', [owner, store])).result;
    assert.equal(listed.items[0].status, 'conflict');
    assert.equal(listed.total, 1);
    await assert.rejects(() => query('select list_subiekt_inventory($1::uuid,$2::text)', [foreignOwner, store]), /subiekt_store_access_denied/);

    current = await query('select id,on_hand,version from inventory_items where id=$1', [inventory.id]);
    await query('select resolve_subiekt_inventory_conflict($1::uuid,$2::uuid,$3::bigint,$4::integer,$5::integer,$6::text)', [owner, current.id, current.version, 6, 5, 'sellnexo']);
    const sellnexoWins = await reconcile([{ ...item[0], stock: 6 }]);
    assert.deepEqual(sellnexoWins.commands.map(({ expected_external_stock, target_stock }) => [expected_external_stock, target_stock]), [[6, 5]]);
    await reconcile([{ ...item[0], stock: 5 }]);

    current = await query('select id,on_hand,version from inventory_items where id=$1', [inventory.id]);
    await query('select adjust_subiekt_inventory($1::uuid,$2::uuid,$3::bigint,$4::integer,$5::integer)', [owner, current.id, current.version, 8, 0]);
    const secondConflict = await reconcile([{ ...item[0], stock: 7 }]);
    current = await query('select id,on_hand,version from inventory_items where id=$1', [inventory.id]);
    await query('select resolve_subiekt_inventory_conflict($1::uuid,$2::uuid,$3::bigint,$4::integer,$5::integer,$6::text)', [owner, current.id, current.version, 7, 8, 'subiekt']);
    assert.equal((await query('select on_hand from inventory_items where id=$1', [inventory.id])).on_hand, 7, 'manual Subiekt choice updates central stock');
    assert.equal(secondConflict.conflicts.length, 1);
    await assert.rejects(() => reconcile([{ ...item[0], id: '1002', stock: 1.5 }]), /invalid_subiekt_inventory_item/);
    await assert.rejects(() => query('select adjust_subiekt_inventory($1::uuid,$2::uuid,$3::bigint,$4::integer,$5::integer)', [foreignOwner, inventory.id, current.version, 9, 0]), /inventory_access_denied/);
  } finally {
    await db.close();
  }
});
