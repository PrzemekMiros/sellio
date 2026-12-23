import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFilteredMessagePager } from '../src/lib/filtered-message-pages.ts';

test('filtered pages fill across provider batches, preserve order and cache backward navigation', async () => {
  const items = Array.from({ length: 65 }, (_, i) => ({ id: String(i), match: i % 3 === 0 }));
  const calls: number[] = [];
  const read = createFilteredMessagePager(20, async offset => {
    calls.push(offset);
    return { items: items.slice(offset, offset + 20), nextOffset: offset + 20, hasMore: offset + 20 < items.length };
  }, async item => item.match);
  const first = await read(0);
  assert.equal(first.threads.length, 20);
  assert.equal(first.hasMore, true);
  assert.equal(first.threads.at(-1)?.id, '57');
  assert.equal(await read.countPages(() => false), 2);
  const last = await read(1);
  assert.deepEqual(last.threads.map(item => item.id), ['60', '63']);
  assert.equal(last.hasMore, false);
  assert.deepEqual(await read(0), first);
  assert.deepEqual(calls, [0, 20, 40, 60]);
});

test('failed scans can retry without losing matches or duplicating conversations', async () => {
  let fail = true;
  const read = createFilteredMessagePager(2, async offset => {
    if (offset === 2 && fail) { fail = false; throw new Error('Temporary error'); }
    return { items: offset === 0 ? [{ id: 'a' }, { id: 'b' }] : [{ id: 'b' }, { id: 'c' }], nextOffset: offset + 2, hasMore: offset === 0 };
  }, async () => true);
  await assert.rejects(read(0), /Temporary/);
  assert.deepEqual((await read(0)).threads.map(item => item.id), ['a', 'b']);
  assert.deepEqual(await read(1), { threads: [{ id: 'c' }], hasMore: false });
});

test('an exact full final page and no matches do not advertise another page', async () => {
  for (const match of [true, false]) {
    const read = createFilteredMessagePager(2, async () => ({ items: [{ id: 'a' }, { id: 'b' }], nextOffset: 2, hasMore: false }), async () => match);
    assert.deepEqual(await read(0), { threads: match ? [{ id: 'a' }, { id: 'b' }] : [], hasMore: false });
    assert.equal(await read.countPages(() => false), match ? 1 : 0);
  }
});

test('cancelled background counting stops status checks and a later retry succeeds', async () => {
  let cancelled = false;
  let checks = 0;
  const read = createFilteredMessagePager(2, async () => {
    cancelled = true;
    return { items: [{ id: 'a' }], nextOffset: 1, hasMore: false };
  }, async () => { checks++; return true; });
  await assert.rejects(read.countPages(() => cancelled), /przerwane/);
  assert.equal(checks, 0);
  assert.equal(await read.countPages(() => false), 1);
  assert.equal(checks, 1);
});

test('lookahead stops after confirming another page and resumes inside the final batch', async () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({ id: String(i) }));
  let fetches = 0;
  const checked: string[] = [];
  const read = createFilteredMessagePager(2, async () => {
    fetches++;
    return { items: rows, nextOffset: 10, hasMore: false };
  }, async row => { checked.push(row.id); return true; }, 3);
  assert.deepEqual((await read(0)).threads, rows.slice(0, 2));
  assert.deepEqual(checked, ['0', '1', '2']);
  assert.equal(await read.countPages(() => false), 5);
  assert.deepEqual((await read(4)).threads, rows.slice(8));
  assert.deepEqual(checked, rows.map(row => row.id));
  assert.equal(fetches, 1);
});

test('parallel status checks are bounded and preserve provider order', async () => {
  let active = 0, maximum = 0;
  const items = Array.from({ length: 10 }, (_, index) => ({ id: String(index) }));
  const read = createFilteredMessagePager(20, async () => ({ items, nextOffset: 10, hasMore: false }), async item => {
    maximum = Math.max(maximum, ++active);
    await new Promise(resolve => setTimeout(resolve, (10 - Number(item.id)) * 2));
    active--;
    return true;
  }, 3);
  assert.deepEqual((await read(0)).threads, items);
  assert.equal(maximum, 3);
});
