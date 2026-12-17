import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const container = `sellnexo-inventory-test-${randomUUID()}`;
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const sql = input => execFileSync('docker', ['exec', '-i', container, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At'], { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const a=randomUUID(), b=randomUUID(), org=randomUUID(), foreign=randomUUID(), item=randomUUID();
try {
  docker('run','-d','--name',container,'-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:17-alpine');
  let ready=false;
  for(let i=0;i<60;i++) { try { docker('exec',container,'pg_isready','-h','127.0.0.1','-U','postgres'); ready=true; break; } catch { await new Promise(resolve=>setTimeout(resolve,500)); } }
  assert.ok(ready,'PostgreSQL must start');
  sql(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create table organizations(id uuid primary key);
    create table organization_members(organization_id uuid,user_id uuid,role text);
    insert into organizations values('${org}'),('${foreign}');
    insert into organization_members values('${org}','${a}','owner'),('${foreign}','${b}','owner');
    grant usage on schema auth to authenticated;
    grant select on organization_members to authenticated,service_role;`);
  sql(readFileSync(new URL('../supabase/migrations/20261217230000_inventory_reservations.sql',import.meta.url),'utf8'));
  sql(`insert into inventory_items(id,organization_id,source_kind,source_ref,name,on_hand,safety_stock)
    values('${item}','${org}','sellnexo','fixture','Fixture',3,1)`);
  const reserve=(actor,key,quantity=1)=>`select reserve_inventory('${actor}','${item}',${quantity},'${key}');`;
  const one=JSON.parse(sql(reserve(a,'order-one')));
  assert.equal(JSON.parse(sql(reserve(a,'order-one'))).id,one.id,'retry returns same reservation');
  assert.equal(sql(`select available from inventory_items where id='${item}'`),'1');
  assert.throws(()=>sql(reserve(a,'order-one',2)), 'same operation cannot change quantity');
  assert.throws(()=>sql(reserve(b,'foreign')), 'other company cannot reserve');
  assert.throws(()=>sql(reserve(a,'negative',-1)));
  const concurrent=key=>new Promise((resolve,reject)=>{
    const child=spawn('docker',['exec','-i',container,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-At']);
    child.stdin.end(reserve(a,key)); let output=''; child.stdout.on('data',chunk=>output+=chunk);
    child.stderr.resume(); child.on('error',reject); child.on('close',code=>resolve({code,output}));
  });
  const attempts=await Promise.all(['last-one','last-two','last-three'].map(concurrent));
  assert.equal(attempts.filter(result=>result.code===0).length,1,'only one buyer gets last available unit');
  assert.equal(sql(`select available||':'||reserved from inventory_items where id='${item}'`),'0:2');
  const resolve=(id,status,actor=a)=>`select resolve_inventory_reservation('${actor}','${id}','${status}')`;
  sql(resolve(one.id,'released')); sql(resolve(one.id,'released'));
  assert.equal(sql(`select on_hand||':'||reserved||':'||available from inventory_items where id='${item}'`),'3:1:1','release exactly once');
  assert.throws(()=>sql(resolve(one.id,'committed')),'cannot resurrect closed reservation');
  const winner=JSON.parse(attempts.find(result=>result.code===0).output);
  assert.throws(()=>sql(resolve(winner.id,'released',b)));
  docker('restart',container);
  for(let i=0;i<60;i++) { try { docker('exec',container,'pg_isready','-h','127.0.0.1','-U','postgres'); break; } catch { await new Promise(resolve=>setTimeout(resolve,500)); } }
  assert.equal(sql(`select reserved from inventory_items where id='${item}'`),'1','restart never expires uncertain reservations');
  sql(resolve(winner.id,'committed')); sql(resolve(winner.id,'committed'));
  assert.equal(sql(`select on_hand||':'||reserved||':'||available from inventory_items where id='${item}'`),'2:0:1','commit decrements physical stock exactly once');
  const version=sql(`select version from inventory_items where id='${item}'`);
  sql(`select adjust_inventory('${a}','${item}',${version},4,1)`);
  assert.throws(()=>sql(`select adjust_inventory('${a}','${item}',${version},5,1)`),'stale edits rejected');
  const held=JSON.parse(sql(reserve(a,'shortage',3)));
  const current=sql(`select version from inventory_items where id='${item}'`);
  sql(`select adjust_inventory('${a}','${item}',${current},1,1)`);
  assert.equal(sql(`select available||':'||reserved from inventory_items where id='${item}'`),'0:3','shortage preserves reservations and stops selling');
  assert.throws(()=>sql(resolve(held.id,'committed')),'shortage cannot be silently consumed');
  assert.equal(sql(`set role authenticated; set request.jwt.claim.sub='${b}'; select count(*) from inventory_items;`).split('\n').at(-1),'0');
  assert.equal(sql(`set role authenticated; set request.jwt.claim.sub='${b}'; select count(*) from inventory_reservations;`).split('\n').at(-1),'0');
  assert.throws(()=>sql(`set role authenticated; ${reserve(a,'browser-spoof')}`),'browser cannot spoof caller');
  assert.throws(()=>sql(`set role authenticated; update inventory_items set on_hand=999;`),'browser cannot bypass reservation accounting');
  sql(`update inventory_items set source_kind='prestashop' where id='${item}'`);
  assert.throws(()=>sql(`select adjust_inventory('${a}','${item}',${current},8,0)`),'external source protected');
  console.log('Inventory PostgreSQL: concurrency, idempotency, restart, shortage, source protection and tenant isolation passed.');
} finally { try { docker('rm','-f',container); } catch {} }
