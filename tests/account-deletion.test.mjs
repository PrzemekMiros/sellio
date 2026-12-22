import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('account cleanup SQL removes all seller histories atomically and preserves other tenants', async () => {
  const db = await PGlite.create();
  try {
    // Minimal Auth/tenant FK fixture. Run the real application migrations, no remote DB.
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      create table auth.users(id uuid primary key, email text);
      create table public.organizations(id uuid primary key, name text);
      create table public.organization_members(organization_id uuid references public.organizations on delete cascade, user_id uuid references auth.users on delete cascade, role text);
      create table public.stores(id uuid default gen_random_uuid() primary key, organization_id uuid references public.organizations on delete cascade, provider text, name text, external_id text);
    `);
    for (const migration of ['20261203190000_app_records.sql', '20261206210000_account_deletion.sql', '20261213170000_activity_history.sql', '20261216230000_account_marketplace_cleanup.sql', '20261220030000_account_cleanup_complete.sql', '20261220160000_hidden_offers_cleanup.sql', '20261222200000_company_ai_settings.sql']) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${migration}`, import.meta.url), 'utf8'));
    }
    assert.equal((await db.query('select public.account_deletion_ready_v4() as ready')).rows[0].ready, true);
    await db.exec('alter table auth.users disable trigger account_marketplace_cleanup_before_delete');
    assert.equal((await db.query('select public.account_deletion_ready_v4() as ready')).rows[0].ready, false);
    await db.exec('alter table auth.users enable trigger account_marketplace_cleanup_before_delete');
    await db.exec(await readFile(new URL('./account-deletion.sql', import.meta.url), 'utf8'));
    await db.exec(`
      insert into auth.users(id,email) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','member@example.test');
      insert into organizations(id,name) values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','Company AI'), ('cccccccc-cccc-cccc-cccc-cccccccccccc','Other AI');
      insert into organization_members values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','member');
      insert into app_records(namespace,record_key,payload) values
        ('sellio-ai','settings:organization:bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','{}'),
        ('sellio-ai','responder:organization:bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','{}'),
        ('sellio-ai','responder:organization:cccccccc-cccc-cccc-cccc-cccccccccccc','{}');
    `);
    assert.equal(Number((await db.query("select records from audit_orphan_records() where kind='ai_owner_missing'")).rows[0].records), 0);
    await db.exec("delete from auth.users where id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'");
    assert.equal((await db.query("select record_key from app_records where record_key like '%:organization:%'")).rows.length, 3);
    await db.exec("delete from organizations where id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'");
    assert.deepEqual((await db.query("select record_key from app_records where record_key like '%:organization:%'")).rows, [{ record_key: 'responder:organization:cccccccc-cccc-cccc-cccc-cccccccccccc' }]);
    const permissions = await db.query(`select has_function_privilege('authenticated', 'public.account_deletion_ready_v4()', 'execute') as browser, has_function_privilege('service_role', 'public.account_deletion_ready_v4()', 'execute') as server`);
    assert.deepEqual(permissions.rows, [{ browser: false, server: true }]);
  } finally { await db.close(); }
});
