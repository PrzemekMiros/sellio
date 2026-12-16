import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AllegroRateLimit, retryAfterSeconds } from '../netlify/lib/allegro-rate-limit.ts';

function fixture() {
  const rows = new Map<string, { data: any; etag: string }>(); let version = 0; let now = 100_000;
  const store = {
    getWithMetadata: async (key: string) => rows.has(key) ? { ...structuredClone(rows.get(key)!), metadata: {} } : null,
    setJSON: async (key: string, data: any, options: { onlyIfNew?: boolean; onlyIfMatch?: string } = {}) => {
      const current = rows.get(key);
      if ((options.onlyIfNew && current) || (options.onlyIfMatch && options.onlyIfMatch !== current?.etag)) return { modified: false };
      const etag = String(++version); rows.set(key, { data, etag }); return { modified: true, etag };
    },
  };
  return { store, client: () => new AllegroRateLimit(store, 'app-1', () => now), advance: (ms: number) => { now += ms; } };
}
test('shared burst budget is enforced across independent instances and refills', async () => {
  const f = fixture();
  for (let index = 0; index < 100; index++) await f.client().take();
  await assert.rejects(f.client().take(), { retryAfter: 1 });
  f.advance(1000); await f.client().take();
});
test('concurrent CAS cannot overspend the final shared slot', async () => {
  const f = fixture();
  for (let index = 0; index < 99; index++) await f.client().take();
  const results = await Promise.allSettled(Array.from({ length: 10 }, () => f.client().take()));
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
});
test('429 cooldown survives instances and shorter responses never shorten it', async () => {
  const f = fixture();
  await f.client().cooldown('120'); await f.client().cooldown('10');
  await assert.rejects(f.client().take(), { retryAfter: 120 });
  f.advance(119000); await assert.rejects(f.client().take(), { retryAfter: 1 });
  f.advance(1000); await f.client().take();
});
test('Retry-After supports seconds and HTTP dates, missing or invalid values default to 60s', () => {
  assert.equal(retryAfterSeconds('30', 0), 30);
  assert.equal(retryAfterSeconds('Thu, 01 Jan 1970 00:02:00 GMT', 0), 120);
  for (const header of [null, '', 'bad', '-1', '0']) assert.equal(retryAfterSeconds(header, 0), 60);
});
test('database failure never allows an uncounted request', async () => {
  const f = fixture(); f.store.getWithMetadata = async () => { throw new Error('offline'); };
  await assert.rejects(f.client().take(), /offline/);
});
