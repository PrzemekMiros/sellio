import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMessageListCache } from '../src/lib/message-list-cache.ts';

test('coalesces requests, expires, bounds memory and isolates mailboxes', async () => {
  let time = 0, calls = 0;
  const cache = createMessageListCache<number>(60, 2, () => time);
  const fetch = async () => ++calls;
  assert.deepEqual(await Promise.all([cache.read('page0', fetch), cache.read('page0', fetch)]), [1, 1]);
  time = 59;
  assert.equal(await cache.read('page0', fetch), 1);
  time = 60;
  assert.equal(await cache.read('page0', fetch), 2);
  await cache.read('page1', fetch);
  await cache.read('page2', fetch);
  assert.equal(await cache.read('page0', fetch), 5);
  cache.clear();
  assert.equal(await cache.read('page0', fetch), 6);
  assert.equal(await createMessageListCache<number>().read('page0', fetch), 7);
});

test('failures are retryable and old in-flight work cannot replace invalidated data', async () => {
  const cache = createMessageListCache<string>();
  await assert.rejects(cache.read('a', async () => { throw new Error('offline'); }));
  let finish!: (value: string) => void;
  const old = cache.read('a', () => new Promise(resolve => { finish = resolve; }));
  await Promise.resolve();
  cache.clear();
  assert.equal(await cache.read('a', async () => 'fresh'), 'fresh');
  finish('old');
  await old;
  assert.equal(await cache.read('a', async () => 'unexpected'), 'fresh');
});
