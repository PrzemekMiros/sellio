import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('activity RLS shares company history without cross-company reads, forged authors or peer deletion', async () => {
  const db = new PGlite();
  const a = '00000000-0000-4000-8000-000000000001';
  const b = '00000000-0000-4000-8000-000000000002';
  const c = '00000000-0000-4000-8000-000000000003';
  const x = '10000000-0000-4000-8000-000000000001';
  const y = '10000000-0000-4000-8000-000000000002';
  const migration = async name => db.exec(await readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8'));
  try {
    await db.exec(`create role authenticated; create role anon;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create table organizations(id uuid primary key);
      create table organization_members(organization_id uuid, user_id uuid);
      create function is_organization_member(org uuid) returns boolean language sql stable security definer as
        $$select exists(select 1 from organization_members where organization_id=org and user_id=auth.uid())$$;
      grant usage on schema auth to authenticated;
      insert into auth.users values('${a}'),('${b}'),('${c}');
      insert into organizations values('${x}'),('${y}');
      insert into organization_members values('${x}','${a}'),('${x}','${b}'),('${y}','${b}'),('${y}','${c}');`);
    await migration('20261213190000_activity_events.sql');
    await db.exec(`insert into activity_events(user_id,event_id,module,type,status,action) values
      ('${a}','legacy-a','System','user','OK','A'),('${b}','ambiguous','System','user','OK','B');`);
    await migration('20261222180000_activity_organization.sql');
    const legacy = await db.query('select event_id,organization_id from activity_events order by event_id');
    assert.deepEqual(legacy.rows, [{ event_id: 'ambiguous', organization_id: null }, { event_id: 'legacy-a', organization_id: x }]);
    await db.exec(`insert into activity_events(user_id,organization_id,event_id,module,type,status,action) values
      ('${b}','${x}','shared','System','user','OK','B'),('${c}','${y}','foreign','System','user','OK','C');
      set role authenticated; set request.jwt.claim.sub='${a}';`);
    assert.deepEqual((await db.query('select event_id from activity_events order by event_id')).rows.map(r => r.event_id), ['legacy-a', 'shared']);
    const insert = (user, org, id) => db.exec(`insert into activity_events(user_id,organization_id,event_id,module,type,status,action) values('${user}','${org}','${id}','System','user','OK','Test')`);
    await assert.rejects(insert(a, y, 'cross-company'), /row-level security/);
    await assert.rejects(insert(b, x, 'forged-author'), /row-level security/);
    await insert(a, x, 'own');
    assert.equal((await db.query("delete from activity_events where event_id='shared' returning event_id")).rows.length, 0);
    assert.equal((await db.query("delete from activity_events where event_id='own' returning event_id")).rows.length, 1);
    await db.exec(`reset role; delete from organization_members where user_id='${a}'; set role authenticated;`);
    assert.equal((await db.query('select * from activity_events')).rows.length, 0);
  } finally { await db.close(); }
});
