import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failurePolicy } from '../netlify/lib/job-runner.ts';
import { AllegroError } from '../netlify/lib/allegro-oauth.ts';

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
