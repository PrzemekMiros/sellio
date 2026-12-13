import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

const calls: Array<{ path: string; init: RequestInit }> = [];
let rows: unknown[] = [];
mock.module('../netlify/lib/database-store.ts', { namedExports: {
  databaseRequest: async (path: string, init: RequestInit = {}) => {
    calls.push({ path, init });
    return Response.json(rows);
  },
} });
const { activityCutoff, pruneActivity, readActivity } = await import('../netlify/lib/activity-history.ts');
const now = Date.parse('2026-12-13T16:00:00Z');

test('seven days is an exact UTC duration', () => {
  assert.equal(activityCutoff(now), '2026-12-06T16:00:00.000Z');
});
test('cleanup is namespace-scoped, uses strict cutoff and optionally restricts owner', async () => {
  await pruneActivity('owner-1', now);
  const { path, init } = calls.at(-1)!;
  const query = new URL(path, 'https://db.example').searchParams;
  assert.equal(init.method, 'DELETE');
  assert.equal(query.get('namespace'), 'eq.sellio-activity');
  assert.equal(query.get('record_key'), 'like.user:owner-1:event:*');
  assert.equal(query.get('created_at'), 'lt.2026-12-06T16:00:00.000Z');
  await pruneActivity(undefined, now);
  assert.equal(new URL(calls.at(-1)!.path, 'https://db.example').searchParams.has('record_key'), false);
});
test('history pages use database time rather than arbitrary client ids and tolerate row caps', async () => {
  rows = [{ payload: { id: 'z' } }, { payload: { id: 'a' } }];
  const result = await readActivity('owner-1', 250, 250, now);
  assert.equal(result.nextOffset, 252);
  assert.equal(result.retentionDays, 7);
  const query = new URL(calls.at(-1)!.path, 'https://db.example').searchParams;
  assert.equal(query.get('created_at'), 'gte.2026-12-06T16:00:00.000Z');
  assert.equal(query.get('order'), 'created_at.desc,record_key.desc');
  assert.equal(query.get('record_key'), 'like.user:owner-1:event:*');
  rows = [];
  assert.equal((await readActivity('owner-1', 250, 252, now)).nextOffset, null);
});
test('owner cannot inject wildcards into tenant scope', async () => {
  const count = calls.length;
  await assert.rejects(() => readActivity('*', 250, 0, now));
  await assert.rejects(() => pruneActivity('owner_%', now));
  assert.equal(calls.length, count);
});
