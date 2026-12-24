import { execFileSync, spawn } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { testOperations } from '../tests/operation-jobs-postgres.mjs';

const container = `sellnexo-jobs-test-${randomUUID()}`;
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const sql = input => execFileSync('docker', ['exec', '-i', container, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At'], { input, encoding: 'utf8' }).trim();
const row = query => JSON.parse(sql(`select row_to_json(t) from (${query}) t;`).split('\n')[0]);
const userA = '00000000-0000-4000-8000-000000000001';
const userB = '00000000-0000-4000-8000-000000000002';
const orgA = '10000000-0000-4000-8000-000000000001';
const orgB = '10000000-0000-4000-8000-000000000002';
const claim = () => row("select * from claim_job(array['orders.allegro.import'])");
const enqueue = (user, key, seller = '123') => JSON.parse(sql(`select enqueue_order_import('${user}','${user}','${seller}','${key}')`));
async function ready() {
  for (let i = 0; i < 60; i++) {
    // The image starts a temporary Unix-socket-only server during initdb.
    // Wait for TCP so migrations cannot race that server's shutdown.
    try { docker('exec', container, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'); return; } catch { await new Promise(resolve => setTimeout(resolve, 500)); }
  }
  throw new Error('PostgreSQL startup timed out');
}
try {
  docker('run', '-d', '--name', container, '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', 'postgres:17-alpine');
  await ready();
  docker('exec', container, 'createdb', '-U', 'postgres', 'migrations_check');
  const migrationSQL = input => execFileSync('docker', ['exec', '-i', container, 'psql', '-U', 'postgres', '-d', 'migrations_check', '-v', 'ON_ERROR_STOP=1'], { input, stdio: ['pipe', 'pipe', 'pipe'] });
  // Supabase owns auth, storage and roles; exercise every application migration in order.
  sql('create role anon; create role authenticated; create role service_role bypassrls;');
  migrationSQL(`create schema auth; create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create schema storage;
    create table storage.buckets(id text primary key, name text not null unique, public boolean default false,
      file_size_limit bigint, allowed_mime_types text[]);`);
  for (const migration of readdirSync(new URL('../supabase/migrations/', import.meta.url)).filter(name => name.endsWith('.sql')).sort()) {
    try { migrationSQL(readFileSync(new URL(`../supabase/migrations/${migration}`, import.meta.url), 'utf8')); }
    catch (error) { throw new Error(`Migration failed: ${migration}`, { cause: error }); }
  }
  migrationSQL(`grant usage on schema auth to authenticated;
    grant select,insert,update,delete on public.products,public.stores,public.organization_members to authenticated;
    insert into auth.users(id,email) values('${userA}','a@example.invalid'),('${userB}','b@example.invalid');
    insert into products(organization_id,woo_product_id,name)
      select organization_id,'product-' || user_id,'Fixture' from organization_members;
    set role authenticated; set request.jwt.claim.sub='${userA}';
    do $$ begin
      if (select count(*) from products) <> 1 then raise exception 'cross_tenant_read'; end if;
      update products set name='forbidden' where woo_product_id='product-${userB}';
      if found then raise exception 'cross_tenant_update'; end if;
    end $$;`);
  assert.throws(() => migrationSQL(`select set_config('test.foreign_org',(select organization_id::text from organization_members where user_id='${userB}'),false);
    set role authenticated; set request.jwt.claim.sub='${userA}';
    insert into products(organization_id,woo_product_id,name)
    values(current_setting('test.foreign_org')::uuid,'foreign-write','Forbidden');`));
  sql(`create schema auth;
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated;
    create table auth.users(id uuid primary key);
    create table organizations(id uuid primary key);
    create table organization_members(organization_id uuid references organizations on delete cascade, user_id uuid references auth.users on delete cascade, role text);
    grant select on organization_members to authenticated, service_role;
    create table stores(id uuid primary key, external_id text, provider text, organization_id uuid references organizations);
    create function is_organization_member(org uuid) returns boolean language sql as $$ select exists(select 1 from organization_members where organization_id=org and user_id=auth.uid()) $$;
    create function is_organization_admin(org uuid) returns boolean language sql as $$ select exists(select 1 from organization_members where organization_id=org and user_id=auth.uid() and role in ('owner','admin')) $$;
    insert into auth.users values('${userA}'),('${userB}');
    insert into organizations values('${orgA}'),('${orgB}');
    insert into organization_members values('${orgA}','${userA}','owner'),('${orgB}','${userB}','owner');`);
  for (const migration of ['20261203190000_app_records.sql', '20261217120000_durable_jobs.sql', '20261217190000_operation_jobs.sql', '20261220010000_audit_operation_integrity.sql', '20261220040000_order_event_checkpoint.sql', '20261220060000_tenant_roles.sql', '20261220120000_retest_integrity.sql', '20261224120000_prestashop_incremental.sql']) {
    sql(readFileSync(new URL(`../supabase/migrations/${migration}`, import.meta.url), 'utf8'));
  }
  const first = enqueue(userA, 'operation-1');
  assert.equal(enqueue(userA, 'operation-1').id, first.id, 'same operation is deduplicated');
  assert.equal(enqueue(userA, 'double-click').id, first.id, 'active integration is deduplicated');
  const second = enqueue(userB, 'operation-1');
  const a = claim();
  assert.equal(a.id, first.id);
  const b = claim();
  assert.equal(b.id, second.id, 'another tenant is not starved');
  assert.equal(sql("select count(*) from claim_job(array['orders.allegro.import'])"), '0', 'cannot claim running work');
  const orderKey = `order:${userA}:123:order-1`;
  sql(`select write_job_record('${a.id}','${a.lease_token}','${orderKey}','{"id":"order-1"}');`);
  // Kill/restart the database itself: queue and already committed order survive.
  docker('restart', container);
  await ready();
  assert.equal(sql('select count(*) from jobs'), '2');
  assert.equal(sql('select count(*) from app_records'), '1');
  sql(`update jobs set lease_until=now()-interval '1 second' where id='${a.id}';`);
  const resumed = claim();
  assert.equal(resumed.id, first.id);
  assert.notEqual(resumed.lease_token, a.lease_token);
  assert.equal(resumed.attempts, 2);
  assert.throws(() => sql(`select write_job_record('${a.id}','${a.lease_token}','${orderKey}','{"id":"stale"}');`), 'stale worker cannot commit');
  sql(`select write_job_record('${resumed.id}','${resumed.lease_token}','${orderKey}','{"id":"order-1"}');`);
  assert.equal(sql('select count(*) from app_records'), '1', 'replay does not duplicate orders');
  assert.throws(() => sql(`select write_job_record('${resumed.id}','${resumed.lease_token}','order:${userB}:123:order-2','{}');`), 'cross tenant write denied');
  assert.equal(sql(`select finish_job('${a.id}','${a.lease_token}','succeeded')`), 'f');
  assert.equal(sql(`select finish_job('${resumed.id}','${resumed.lease_token}','retry_wait','rate_limited',120)`), 't');
  assert.equal(sql("select count(*) from claim_job(array['orders.allegro.import'])"), '0', 'Retry-After postpones claim');
  assert.equal(sql(`select retry_job('${first.id}','${userB}')`), 'f', 'other tenant cannot retry');
  const visible = sql(`set role authenticated; set request.jwt.claim.sub='${userB}'; select count(*) from jobs;`);
  assert.equal(visible.split('\n').at(-1), '1', 'RLS hides other tenants');
  assert.throws(() => sql(`set role authenticated; update jobs set status='succeeded';`), 'browser cannot mutate jobs');
  assert.throws(() => sql(`set role authenticated; select * from claim_job(array['orders.allegro.import']);`), 'browser cannot claim jobs');
  sql(`update jobs set retry_safe=false, lease_until=now()-interval '1 second' where id='${b.id}';`);
  sql("select * from claim_job(array['orders.allegro.import']);");
  assert.equal(sql(`select status from jobs where id='${b.id}'`), 'unknown', 'uncertain remote writes are not replayed');
  assert.equal(sql(`select retry_job('${b.id}','${userB}')`), 'f');
  // Concurrent claim requests: only one wins.
  sql(`update jobs set next_attempt_at=now() where id='${a.id}';`);
  const concurrent = () => new Promise((resolve, reject) => {
    const child = spawn('docker', ['exec', container, 'psql', '-U', 'postgres', '-Atc', "select id from claim_job(array['orders.allegro.import'])"]);
    let output = ''; child.stdout.on('data', chunk => { output += chunk; });
    child.on('error', reject); child.on('close', code => code === 0 ? resolve(output.trim()) : reject(new Error('claim failed')));
  });
  const claims = await Promise.all([concurrent(), concurrent(), concurrent()]);
  assert.equal(claims.filter(Boolean).length, 1);
  sql(`update jobs set status='succeeded', lease_token=null, lease_until=null where status='running';`);
  const restartJob = enqueue(userA, 'real-worker-restart', '456');
  const runChild = (mode, expected) => {
    const child = spawn(process.execPath, ['--experimental-strip-types', '--experimental-test-module-mocks', 'tests/fixtures/job-worker-child.ts', container, mode], { stdio: ['ignore', 'pipe', 'pipe'] });
    const ready = new Promise((resolve, reject) => {
      let output = '';
      const timeout = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`Worker fixture timeout: ${output}`)); }, 30_000);
      child.stdout.on('data', chunk => { output += chunk; if (output.includes(expected)) { clearTimeout(timeout); resolve(); } });
      child.stderr.on('data', chunk => { output += chunk; });
      child.on('error', error => { clearTimeout(timeout); reject(error); });
      child.on('exit', code => { clearTimeout(timeout); if (!output.includes(expected)) reject(new Error(`Worker exited ${code}: ${output}`)); });
    });
    return { child, ready, exited: new Promise(resolve => child.on('exit', resolve)) };
  };
  const interrupted = runChild('pause', 'fixture_ready_for_kill');
  await interrupted.ready;
  interrupted.child.kill('SIGKILL');
  await interrupted.exited;
  assert.equal(sql(`select status from jobs where id='${restartJob.id}'`), 'running');
  // Accelerate only the 90-second lease timeout in this isolated test.
  sql(`update jobs set lease_until=now()-interval '1 second' where id='${restartJob.id}';`);
  const restarted = runChild('resume', 'job_finished');
  await restarted.ready;
  restarted.child.kill('SIGTERM');
  await restarted.exited;
  assert.equal(sql(`select status from jobs where id='${restartJob.id}'`), 'succeeded');
  assert.equal(sql(`select attempts from jobs where id='${restartJob.id}'`), '1', 'a committed page resets the failure budget');
  assert.equal(sql(`select count(*) from app_records where record_key='order:${userA}:456:process-restart-order'`), '1');
  // Backup restoration rehearsal into a separate database, including RLS/schema/data.
  const dump = docker('exec', container, 'pg_dump', '-U', 'postgres', '--no-owner', 'postgres');
  docker('exec', container, 'createdb', '-U', 'postgres', 'restore_check');
  execFileSync('docker', ['exec', '-i', container, 'psql', '-U', 'postgres', '-d', 'restore_check', '-v', 'ON_ERROR_STOP=1'], { input: dump, stdio: ['pipe', 'pipe', 'pipe'] });
  assert.equal(docker('exec', container, 'psql', '-U', 'postgres', '-d', 'restore_check', '-Atc', 'select count(*) from jobs'), '3');
  await testOperations(sql, userA, userB);
  console.log('PostgreSQL: migration, deduplication, database restart, worker SIGKILL/restart, fencing, concurrent claims, tenant isolation, Retry-After, unknown outcome and backup restore passed.');
} finally {
  // Remove only the uniquely named disposable container created by this test.
  try { docker('rm', '-f', container); } catch { /* startup may have failed */ }
}
