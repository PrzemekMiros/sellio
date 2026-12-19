import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failurePolicy } from '../backend/lib/job-runner.ts';
import { AllegroError } from '../backend/lib/allegro-oauth.ts';
import { jobRPC } from '../backend/lib/jobs.ts';

test('a successful void RPC is not retried as a JSON parsing failure', async t => {
  const original = process.env.SUPABASE_URL;
  const originalKey = process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_URL = 'https://database.invalid';
  process.env.SUPABASE_SECRET_KEY = 'sb_secret_test';
  t.after(() => {
    if (original === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = original;
    if (originalKey === undefined) delete process.env.SUPABASE_SECRET_KEY; else process.env.SUPABASE_SECRET_KEY = originalKey;
  });
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return calls === 1 ? new Response(null, { status: 204 }) : Response.json(true);
  });
  assert.equal(await jobRPC('write_job_record', {}), undefined);
  assert.equal(await jobRPC('checkpoint_job', {}), true);
  assert.equal(calls, 2);
});

test('Retry-After is a minimum delay, including long provider cooldowns', () => {
  const error = Object.assign(new AllegroError('rate limit', 429), { retryAfter: 7200 });
  const policy = failurePolicy(error, { retry_safe: true, attempts: 2 });
  assert.equal(policy.status, 'retry_wait');
  assert.equal(policy.delay, 7200);
});
test('unsafe timed-out writes are never automatically repeated', () => {
  assert.equal(failurePolicy(new Error('timeout'), { retry_safe: false, attempts: 1 }).status, 'unknown');
});
test('revoked provider permissions require attention, not retry loops', () => {
  assert.equal(failurePolicy(new AllegroError('denied', 403), { retry_safe: true, attempts: 1 }).status, 'failed');
});
