import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

process.env.PUBLIC_SUPABASE_URL = 'https://db.example';
process.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';

const calls: Array<{ url: string; init: RequestInit }> = [];
let rows: unknown[] = [];
mock.method(globalThis, 'fetch', async (input: string | URL | Request, init: RequestInit = {}) => {
  calls.push({ url: String(input), init });
  return Response.json(rows);
});

const { activityCutoff, pruneActivity, readActivity, writeActivity, deleteUserActivity } = await import('../backend/lib/activity-history.ts');
const request = new Request('https://app.example/v1/admin/activity', { headers: { Authorization: 'Bearer user-token' } });
const now = Date.parse('2026-12-13T16:00:00Z');

test('seven days is an exact UTC duration', () => {
  assert.equal(activityCutoff(now), '2026-12-06T16:00:00.000Z');
});

test('cleanup targets only expired activity events', async () => {
  await pruneActivity(request, now);
  const { url, init } = calls.at(-1)!;
  const query = new URL(url).searchParams;
  assert.equal(init.method, 'DELETE');
  assert.equal(new URL(url).pathname, '/rest/v1/activity_events');
  assert.equal(query.get('created_at'), 'lt.2026-12-06T16:00:00.000Z');
  assert.equal((init.headers as Headers).get('Authorization'), 'Bearer user-token');
});

test('history pages use database timestamps and map event_id to the API id', async () => {
  rows = [{ user_id: 'alice', event_id: 'z', created_at: '2026-12-13T15:00:00Z', module: 'Produkty', type: 'user', status: 'OK', action: 'Zapisano', user_email: 'admin@example.com' }, { user_id: 'bob', event_id: 'a', created_at: '2026-12-13T14:00:00Z', module: 'System', type: 'system', status: 'OK', action: 'Test' }];
  const result = await readActivity(request, 'org-a', 250, 250, now);
  assert.equal(result.nextOffset, 252);
  assert.equal(result.retentionDays, 7);
  assert.equal(result.events[0].id, 'alice:z');
  assert.equal(result.events[0].user_email, 'admin@example.com');
  const query = new URL(calls.at(-1)!.url).searchParams;
  assert.equal(query.get('created_at'), 'gte.2026-12-06T16:00:00.000Z');
  assert.equal(query.get('organization_id'), 'eq.org-a');
  assert.equal(query.get('user_id'), null);
  assert.equal(query.get('order'), 'created_at.desc,event_id.desc,user_id.desc');
  rows = [];
  assert.equal((await readActivity(request, 'org-a', 250, 252, now)).nextOffset, null);
});

test('history remains readable when cleanup cannot delete expired rows', async () => {
  mock.restoreAll();
  mock.method(globalThis, 'fetch', async (input: string | URL | Request, init: RequestInit = {}) => {
    calls.push({ url: String(input), init });
    if (init.method === 'DELETE') return new Response('forbidden', { status: 403 });
    return Response.json([{ user_id: 'alice', event_id: 'kept', created_at: '2026-12-13T15:00:00Z', module: 'System', type: 'system', status: 'OK', action: 'Test' }]);
  });
  const result = await readActivity(request, 'org-a', 250, 0, now);
  assert.equal(result.events[0].id, 'alice:kept');
});

test('writes carry the resolved company and clearing only targets this author in this company', async () => {
  mock.restoreAll();
  mock.method(globalThis, 'fetch', async (input: string | URL | Request, init: RequestInit = {}) => {
    calls.push({ url: String(input), init });
    return new Response(null, { status: 204 });
  });
  await writeActivity(request, 'alice', 'org-a', { id: 'event', created_at: new Date(now).toISOString(), action: 'Test', module: 'System', type: 'user', status: 'OK' });
  const body = JSON.parse(String(calls.at(-1)!.init.body));
  assert.equal(body.organization_id, 'org-a');
  assert.equal(body.user_id, 'alice');
  await deleteUserActivity(request, 'alice', 'org-a');
  const query = new URL(calls.at(-1)!.url).searchParams;
  assert.equal(query.get('organization_id'), 'eq.org-a');
  assert.equal(query.get('user_id'), 'eq.alice');
});
