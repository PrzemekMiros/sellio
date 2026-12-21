import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allAllegroMessagePages } from '../src/lib/allegro-message-pages.ts';

for (const field of ['threads', 'messages'] as const) test(`loads all ${field} across pages and removes overlapping records`, async () => {
  const rows = Array.from({ length: 65 }, (_, i) => ({ id: String(i) }));
  const offsets: number[] = [];
  const result = await allAllegroMessagePages(async offset => {
    offsets.push(offset);
    return { [field]: offset === 20 ? [rows[19], ...rows.slice(20, 39)] : offset === 40 ? rows.slice(39, 59) : offset === 60 ? rows.slice(59) : rows.slice(0, 20) };
  }, field);
  assert.deepEqual(result, rows);
  assert.deepEqual(offsets, [0, 20, 40, 60]);
});

test('a full final page is followed by an empty page, with no arbitrary total limit', async () => {
  const result = await allAllegroMessagePages(async offset => ({ threads: Array.from({ length: offset < 15020 ? 20 : 0 }, (_, i) => ({ id: String(offset + i) })) }), 'threads');
  assert.equal(result.length, 15020);
});

test('failed or malformed later pages and repeating full pages never become a complete inbox', async () => {
  const first = Array.from({ length: 20 }, (_, i) => ({ id: String(i) }));
  await assert.rejects(allAllegroMessagePages(async offset => { if (offset) throw Error('Rate limited'); return { threads: first }; }, 'threads'), /Rate limited/);
  await assert.rejects(allAllegroMessagePages(async offset => offset ? {} : { messages: first }, 'messages'), /nieprawidłową/);
  await assert.rejects(allAllegroMessagePages(async () => ({ threads: first }), 'threads'), /powtarza/);
});

test('background continuation starts after the visible first page and publishes deduplicated snapshots', async () => {
  const first = Array.from({ length: 20 }, (_, i) => ({ id: String(i) }));
  const offsets: number[] = [];
  const snapshots: { id: string }[][] = [];
  const result = await allAllegroMessagePages(async offset => {
    offsets.push(offset);
    return { threads: [first[19], { id: '20' }] };
  }, 'threads', (count, rows) => {
    assert.equal(count, rows.length);
    snapshots.push(rows);
  }, first);
  assert.deepEqual(offsets, [20]);
  assert.deepEqual(result, [...first, { id: '20' }]);
  assert.deepEqual(snapshots, [result]);
  assert.equal(first.length, 20);
});
