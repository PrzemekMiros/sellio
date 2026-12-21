import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadEbayOffers } from '../src/lib/ebay-offer-loader.ts';

const page = (offset: number, total: number) => ({ offers: [{ id: `${offset}`, listingId: `${offset}` }], nextOffset: offset + 200, total, environment: 'production' });

test('5528 listings stream before Inventory completes with at most three concurrent Trading pages', async () => {
  const controller = new AbortController();
  let release!: () => void;
  const inventory = new Promise<void>(resolve => { release = resolve; });
  let active = 0, peak = 0, reads = 0, updates = 0;
  let last: { id: string }[] = [];
  const loading = loadEbayOffers(async (source, offset) => {
    if (source === 'inventory') { await inventory; return { ...page(0, 0), offers: [] }; }
    active++; peak = Math.max(peak, active); reads++;
    await new Promise(resolve => setImmediate(resolve));
    active--;
    return page(offset, 5528);
  }, rows => { updates++; last = rows; }, controller.signal);
  while (reads < 28 || active) await new Promise(resolve => setImmediate(resolve));
  assert.ok(updates > 0);
  assert.equal(peak, 3);
  assert.equal(last.length, 28);
  release();
  assert.deepEqual(await loading, []);
  assert.deepEqual(last.map(row => row.id), Array.from({ length: 28 }, (_, i) => `${i * 200}`));
});

test('Inventory failure preserves Trading pages and deduplicates with deterministic Trading priority', async () => {
  let last: { id: string }[] = [];
  const warnings = await loadEbayOffers(async (source, offset) => {
    if (source === 'inventory') {
      if (offset) throw new Error('HTTP 503');
      return { ...page(0, 201), offers: [{ id: 'duplicate', listingId: '0' }, { id: 'draft', listingId: 'draft' }] };
    }
    return page(offset, 201);
  }, rows => { last = rows; }, new AbortController().signal);
  assert.deepEqual(last.map(row => row.id), ['0', '200', 'draft']);
  assert.match(warnings.join(), /Inventory: HTTP 503/);
});

test('aborting ignores late responses and does not schedule more pages', async () => {
  const controller = new AbortController();
  let updates = 0, reads = 0;
  await loadEbayOffers(async () => { reads++; controller.abort(); return page(0, 5528); }, () => { updates++; }, controller.signal);
  assert.equal(updates, 0);
  assert.equal(reads, 1);
});

test('non advancing Inventory pagination is reported instead of looping', async () => {
  const warnings = await loadEbayOffers(async source => source === 'inventory'
    ? { ...page(0, 5), nextOffset: 0 }
    : { ...page(0, 0), offers: [] }, () => {}, new AbortController().signal);
  assert.match(warnings.join(), /Inventory/);
});
