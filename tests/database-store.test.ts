import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseStore } from '../netlify/lib/database-store.ts';
import { migrationAction, canonical } from '../scripts/lib/storage-migration.ts';

test('migration excludes old products and removed connections but keeps history and publication locks', () => {
  const registered = new Set(['live']);
  for (const prefix of ['product:', 'product-override:', 'allegro-draft:']) {
    assert.equal(migrationAction('sellio-connector', `${prefix}owner:old:123`, {}, registered).skip, 'old-products');
  }
  assert.equal(migrationAction('sellio-connector', 'store:removed', {}, registered).skip, 'removed-connection');
  const connection = { owner_id: 'owner', metadata: { product_count: 100, catalog_status: 'imported', catalog_imported_at: 'old', catalog_token: 'secret' } };
  const copied = migrationAction('sellio-connector', 'store:live', connection, registered).data;
  assert.equal(copied.metadata.product_count, 0);
  assert.equal(copied.metadata.catalog_token, 'secret');
  assert.equal(connection.metadata.product_count, 100);
  for (const prefix of ['event:', 'allegro-template:', 'allegro-publication:']) {
    assert.deepEqual(migrationAction('sellio-connector', `${prefix}123`, { keep: true }, registered).data, { keep: true });
  }
  assert.equal(migrationAction('sellio-allegro', 'state:temporary', {}, registered).skip, 'temporary-oauth');
  assert.deepEqual(migrationAction('sellio-ai', 'settings:owner', { sealed: 'ciphertext' }, registered).data, { sealed: 'ciphertext' });
  assert.throws(() => migrationAction('sellio-connector', 'unknown:123', {}, registered));
  assert.equal(canonical({ b: 2, a: [1] }), canonical({ a: [1], b: 2 }));
});

test('database errors never silently become empty records', async () => {
  process.env.SUPABASE_URL = 'https://database.example.com';
  process.env.SUPABASE_SECRET_KEY = 'sb_secret_test';
  const store = new DatabaseStore('sellio-ai', async () => new Response('private failure details', { status: 503 }));
  await assert.rejects(store.get('settings:user', { type: 'json' }), /HTTP 503/);
});

test('batch reads preserve namespace, quote keys and paginate below the server row cap', async () => {
  process.env.SUPABASE_URL = 'https://database.example.com';
  process.env.SUPABASE_SECRET_KEY = 'sb_secret_test';
  const keys = ['product:store:a,b', 'product:store:quote"', 'product:store:back\\slash', ...Array.from({ length: 205 }, (_, i) => `product:store:${i}`)];
  let requests = 0;
  const store = new DatabaseStore('sellio-connector', async input => {
    requests++;
    const url = new URL(String(input));
    assert.equal(url.searchParams.get('namespace'), 'eq.sellio-connector');
    assert.equal(url.searchParams.get('select'), 'record_key,payload');
    assert.equal(url.searchParams.get('order'), 'record_key.asc');
    const filter = url.searchParams.get('record_key')!;
    const batch = JSON.parse(`[${filter.slice(4, -1)}]`) as string[];
    assert.ok(batch.length <= 100);
    const offset = Number(url.searchParams.get('offset'));
    return Response.json(batch.filter(key => key !== 'missing').sort().slice(offset, offset + 30).map(record_key => ({ record_key, payload: { id: record_key } })));
  });
  const result = await store.getMany([...keys, 'missing', keys[0]]);
  assert.equal(result.size, keys.length);
  for (const key of keys) assert.deepEqual(result.get(key), { id: key });
  assert.ok(requests < 15, `Expected batch reads, got ${requests}`);
  const previous = requests;
  assert.equal((await store.getMany([])).size, 0);
  assert.equal(requests, previous);
});

test('large catalogs use at most four concurrent batch requests', async () => {
  process.env.SUPABASE_URL = 'https://database.example.com';
  process.env.SUPABASE_SECRET_KEY = 'sb_secret_test';
  let active = 0, peak = 0, calls = 0;
  const store = new DatabaseStore('sellio-connector', async input => {
    calls++; active++; peak = Math.max(peak, active);
    await new Promise(resolve => setTimeout(resolve, 5));
    const filter = new URL(String(input)).searchParams.get('record_key')!;
    const keys = JSON.parse(`[${filter.slice(4, -1)}]`);
    active--;
    return Response.json(keys.map((record_key: string) => ({ record_key, payload: { id: record_key } })));
  });
  assert.equal((await store.getMany(Array.from({ length: 2000 }, (_, i) => `product:store:${i}`))).size, 2000);
  assert.equal(calls, 40);
  assert.equal(peak, 4);
});

test('batch read failure rejects instead of returning incomplete products', async () => {
  process.env.SUPABASE_URL = 'https://database.example.com';
  process.env.SUPABASE_SECRET_KEY = 'sb_secret_test';
  const store = new DatabaseStore('sellio-connector', async () => new Response('unavailable', { status: 503 }));
  await assert.rejects(store.getMany(['product:store:1']), /HTTP 503/);
});

test('SQL storage, atomic locks, namespace isolation, RLS, pagination and rollback', { skip: !process.env.PGLITE_MODULE }, async () => {
  const { PGlite } = await import(process.env.PGLITE_MODULE!);
  const db = new PGlite();
  try {
    await db.exec('create role anon; create role authenticated; create role service_role bypassrls;');
    await db.exec('create table public.stores (id text primary key, external_id text, provider text);');
    await db.exec(await readFile(new URL('../supabase/migrations/20261203190000_app_records.sql', import.meta.url), 'utf8'));
    process.env.SUPABASE_URL = 'https://database.example.com';
    process.env.SUPABASE_SECRET_KEY = 'sb_secret_test';
    const fetcher: typeof fetch = async (input, init) => {
      assert.equal(new Headers(init?.headers).get('apikey'), 'sb_secret_test');
      assert.equal(new Headers(init?.headers).has('Authorization'), false);
      const url = new URL(String(input)), args = init?.body ? JSON.parse(String(init.body)) : {};
      if (url.pathname.endsWith('/rpc/write_app_record')) {
        const result = await db.query('select public.write_app_record($1,$2,$3,$4,$5) as result', [args.p_namespace, args.p_key, args.p_payload, args.p_only_if_new, args.p_expected_version]);
        return Response.json(result.rows[0].result);
      }
      if (url.pathname.endsWith('/rpc/list_app_records')) {
        // Simulate PostgREST limiting results below the requested page size.
        const result = await db.query('select * from public.list_app_records($1,$2,$3,$4)', [args.p_namespace, args.p_prefix, args.p_after, 2]);
        return Response.json(result.rows);
      }
      const ns = url.searchParams.get('namespace')!.slice(3), key = url.searchParams.get('record_key')!.slice(3);
      if (init?.method === 'DELETE') {
        await db.query('delete from public.app_records where namespace=$1 and record_key=$2', [ns, key]);
        return new Response(null, { status: 204 });
      }
      const result = await db.query('select payload,version from public.app_records where namespace=$1 and record_key=$2', [ns, key]);
      return Response.json(result.rows);
    };
    const store = new DatabaseStore('sellio-allegro', fetcher);
    const claims = await Promise.all(Array.from({ length: 10 }, () => store.setJSON('account:owner', { sealed: 'encrypted' }, { onlyIfNew: true })));
    assert.equal(claims.filter(result => result.modified).length, 1);
    const first = await store.getWithMetadata('account:owner');
    assert.ok(first?.etag);
    assert.equal((await store.setJSON('account:owner', { sealed: 'new' }, { onlyIfMatch: first!.etag })).modified, true);
    assert.equal((await store.setJSON('account:owner', { sealed: 'stale' }, { onlyIfMatch: first!.etag })).modified, false);
    assert.equal((await store.setJSON('account:missing', {}, { onlyIfMatch: first!.etag })).modified, false);
    assert.deepEqual(await store.get('account:owner', { type: 'json' }), { sealed: 'new' });
    assert.equal(await new DatabaseStore('sellio-ebay', fetcher).get('account:owner'), null);
    for (let i = 0; i < 7; i++) await store.setJSON(`account:prefix%_${i}`, { i });
    assert.equal((await store.list({ prefix: 'account:prefix%_' })).blobs.length, 7);
    const pages = []; for await (const page of store.list({ prefix: 'account:prefix%_', paginate: true })) pages.push(page);
    assert.equal(pages.length, 4);
    await store.delete('account:owner');
    assert.equal(await store.get('account:owner'), null);
    for (const role of ['anon', 'authenticated']) {
      await db.exec(`set role ${role}`);
      await assert.rejects(db.query('select * from public.app_records'), /permission denied/);
      await assert.rejects(db.query("select public.write_app_record('sellio-ai','settings:hack','{}')"), /permission denied/);
      await assert.rejects(db.query("select * from public.list_app_records('sellio-ai','','',500)"), /permission denied/);
      await db.exec('reset role');
    }
    await db.exec('set role service_role');
    assert.equal((await db.query('select * from public.app_records')).rows.length, 7);
    await db.exec('reset role');
    await db.exec("insert into public.stores values ('store-row','ps_test','prestashop'),('other-row','ps_other','prestashop')");
    const connector = new DatabaseStore('sellio-connector', fetcher);
    for (const key of ['store:ps_test', 'product:ps_test:1', 'product-override:ps_test:1', 'allegro-draft:owner:ps_test:1', 'product:ps_other:1', 'event:history']) await connector.setJSON(key, {});
    await db.exec("delete from public.stores where id='store-row'");
    assert.deepEqual((await connector.list()).blobs.map(row => row.key).sort(), ['event:history', 'product:ps_other:1']);
    for (const key of ['event:history', 'product:ps_other:1']) await connector.delete(key);
    await db.exec(await readFile(new URL('../supabase/rollback/20261203190000_app_records.sql', import.meta.url), 'utf8'));
    assert.equal((await db.query('select * from public.app_records')).rows.length, 7);
    await assert.rejects(db.query("select public.write_app_record('sellio-ai','settings:x','{}')"), /does not exist/);
  } finally { await db.close(); }
});
