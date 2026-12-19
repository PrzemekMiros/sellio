import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyPackingCommand, basketFor, initialPackingState, normalizePackingOrder, pickingList } from '../src/lib/packing.ts';
import { packingResponse } from '../backend/lib/packing.ts';
import type { DatabaseStore } from '../backend/lib/database-store.ts';
const order = normalizePackingOrder({ id: 'one', number: '101', status: 'processing', customer_note: 'Prezent', items: [{ id: 'item', sku: 'SKU', name: 'Kubek', quantity: 2, shelf: 'A-2' }] });
const command = (state: ReturnType<typeof initialPackingState>, action: string, extra = {}) => applyPackingCommand(state, [order], { action, revision: state.revision, session: 'station-1', orderId: 'one', ...extra }, 'owner', 1000);
test('packing requires every unit, note acknowledgement, basket scan and frees basket only after completion', () => {
  let state = initialPackingState();
  state = command(state, 'addBasket', { name: 'A' });
  state = command(state, 'assign', { orderIds: ['one'] });
  state = command(state, 'settings', { enabled: true });
  state = command(state, 'claim');
  const complete = { snapshot: order.snapshot, counts: { [order.items[0].id]: 2 }, notesRead: true, basketScanned: true };
  assert.throws(() => command(state, 'complete', { ...complete, counts: {} }), /wszystkie/);
  assert.throws(() => command(state, 'complete', { ...complete, notesRead: false }), /uwag/);
  assert.throws(() => command(state, 'complete', { ...complete, basketScanned: false }), /koszyk/);
  state = command(state, 'complete', complete);
  assert.equal(state.records.one.status, 'packed'); assert.equal(basketFor(state, 'one'), undefined);
  assert.throws(() => command(state, 'complete', complete), /dostępne/);
});
test('conflicts, another station, expired sessions and changed order are rejected', () => {
  const state = command(initialPackingState(), 'claim');
  assert.throws(() => command(state, 'claim', { revision: 0 }), /zmieniły/);
  assert.throws(() => command(state, 'claim', { session: 'station-2' }), /inne stanowisko/);
  assert.throws(() => command(state, 'complete', { snapshot: 'stale' }), /zmieniło/);
  assert.throws(() => applyPackingCommand(state, [order], { action: 'complete', orderId: 'one', session: 'station-1', revision: state.revision }, 'owner', 1_000_000), /wygasła/);
});
test('held orders retain baskets and cannot be packed until resumed; unavailable orders are blocked', () => {
  let state = command(initialPackingState(), 'addBasket', { name: 'A' });
  state = command(state, 'assign', { orderIds: ['one'] });
  state = command(state, 'hold', { note: 'Brakuje kubka' });
  assert.equal(basketFor(state, 'one'), 'A');
  assert.throws(() => command(state, 'claim'), /przywróć/);
  state = command(state, 'resume'); assert.equal(state.records.one, undefined);
  assert.throws(() => applyPackingCommand(state, [{ ...order, eligible: false }], { action: 'claim', orderId: 'one', revision: state.revision }, 'owner'), /dostępne/);
});
test('picking aggregates matching variants, sorts shelves naturally and keeps variants separate', () => {
  const second = normalizePackingOrder({ id: 'two', status: 'processing', items: [{ sku: 'SKU', name: 'Kubek', quantity: 3, shelf: 'A-2' }, { sku: 'OTHER', quantity: 1, shelf: 'A-10' }] });
  const rows = pickingList([second, order], initialPackingState());
  assert.equal(rows[0].quantity, 5); assert.equal(rows[0].item.shelf, 'A-2'); assert.equal(rows[1].item.shelf, 'A-10');
  for (const status of ['cancelled', 'SENT', 'on-hold', 'unknown', 'completed']) assert.equal(normalizePackingOrder({ id: 'x', status, items: [{ quantity: 1 }] }).eligible, false);
  assert.equal(normalizePackingOrder({ id: 'x', status: 'processing', items: [{ quantity: -1 }] }).eligible, false);
});
test('server uses conditional persistence and reports simultaneous writes without success', async () => {
  let conditions: unknown;
  const store = { getWithMetadata: async () => ({ data: initialPackingState(), etag: 'version-1' }), setJSON: async (_key: string, _state: unknown, options: unknown) => { conditions = options; return { modified: false }; } } as unknown as DatabaseStore;
  const response = await packingResponse(new Request('https://example.test', { method: 'POST', body: JSON.stringify({ action: 'addBasket', name: 'A', revision: 0 }) }), store, 'packing:owned', 'owner', async () => []);
  assert.equal(response.status, 409); assert.deepEqual(conditions, { onlyIfMatch: 'version-1' });
});
test('custom numeric shop statuses must be explicitly selected; terminal statuses stay blocked', () => {
  const raw = { id: 'presta-1', status: '3', status_name: 'Przygotowanie', items: [{ quantity: 1 }] };
  assert.equal(normalizePackingOrder(raw).eligible, false);
  let state = initialPackingState();
  state = command(state, 'statuses', { statuses: ['3'] });
  assert.equal(normalizePackingOrder(raw, state.readyStatuses).eligible, true);
  assert.throws(() => command(state, 'statuses', { statuses: ['cancelled'] }), /poprawne statusy/);
});
