import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('eBay deletion migration removes matching legacy/indexed profiles atomically and blocks resurrection',async()=>{
  const db=await PGlite.create();
  const subject='a'.repeat(64), other='b'.repeat(64);
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role;
      create table stores(external_id text,provider text);`);
    await db.exec(await readFile(new URL('../supabase/migrations/20261203190000_app_records.sql',import.meta.url),'utf8'));
    const write=async(key,payload,namespace='sellio-ebay')=>db.query('select write_app_record($1,$2,$3::jsonb)',[namespace,key,JSON.stringify(payload)]);
    await write('account:legacy',{sealed:'legacy-ciphertext'});
    const version=(await db.query("select version from app_records where record_key='account:legacy'")).rows[0].version;
    await db.exec(await readFile(new URL('../supabase/migrations/20261220200000_ebay_account_deletion.sql',import.meta.url),'utf8'));
    await write('account:new',{sealed:'ciphertext',subjectHash:subject});
    await write('account:other',{sealed:'other-ciphertext',subjectHash:other});
    await write('state:one',{userId:'legacy'});await write('state:other',{userId:'other'});
    await write('account:legacy',{untouched:'allegro'},'sellio-allegro');
    const erase=()=>db.query('select erase_ebay_marketplace_account($1,$2::jsonb)',[subject,JSON.stringify([{key:'account:legacy',version}])]);
    // Inject a deletion failure and prove rollback includes the tombstone.
    await db.exec(`create function refuse_test_delete() returns trigger language plpgsql as $$begin raise exception 'test failure';end;$$;
      create trigger refuse_test_delete before delete on app_records for each row execute function refuse_test_delete();`);
    await assert.rejects(erase());
    assert.equal((await db.query('select count(*)::int as n from ebay_deleted_subjects')).rows[0].n,0);
    await db.exec('drop trigger refuse_test_delete on app_records');
    await erase();await erase();
    const rows=(await db.query('select namespace,record_key from app_records order by namespace,record_key')).rows;
    assert.deepEqual(rows,[{namespace:'sellio-allegro',record_key:'account:legacy'},{namespace:'sellio-ebay',record_key:'account:other'},{namespace:'sellio-ebay',record_key:'state:other'}]);
    await assert.rejects(write('account:legacy',{sealed:'stale-refresh',subjectHash:subject}),/ebay_account_deleted/);
    await assert.rejects(write('account:legacy',{sealed:'old-code'}),/ebay_subject_required/);
    // Same owner can still connect a different eBay account.
    await write('account:legacy',{sealed:'different-seller',subjectHash:other});
    await erase();
    assert.equal((await db.query("select count(*)::int as n from app_records where namespace='sellio-ebay' and record_key='account:legacy'")).rows[0].n,1);
    const permissions=(await db.query("select has_function_privilege('authenticated','erase_ebay_marketplace_account(text,jsonb)','execute') as browser,has_function_privilege('service_role','erase_ebay_marketplace_account(text,jsonb)','execute') as server")).rows[0];
    assert.deepEqual(permissions,{browser:false,server:true});
  } finally {await db.close();}
});
