import test from 'node:test';
import assert from 'node:assert/strict';
import { checkoutFormIdFromEvent, normalizeAllegroOrder } from '../netlify/lib/allegro-orders.ts';

test('normalizes an Allegro checkout form for the shared orders list', () => {
  const order = normalizeAllegroOrder({
    id: '29738e61-7f6a-11e8-ac45-09db60ede9d6',
    updatedAt: '2026-12-09T10:00:00Z',
    buyer: { firstName: 'Jan', lastName: 'Kowalski', email: 'jan@example.com' },
    lineItems: [{ id: 'line-1', boughtAt: '2026-12-09T09:00:00Z', quantity: 2, price: { amount: '49.99', currency: 'PLN' }, offer: { id: 'offer-1', name: 'Plecak', external: { id: 'SKU-1' } } }],
    summary: { totalToPay: { amount: '99.98', currency: 'PLN' } },
    fulfillment: { status: 'READY_FOR_SHIPMENT' },
    delivery: { method: { name: 'Paczkomat' }, address: { firstName: 'Jan', lastName: 'Kowalski', street: 'Długa', streetNumber: '1', zipCode: '00-001', city: 'Warszawa', countryCode: 'PL' } },
  });
  assert.equal(order.source, 'Allegro');
  assert.equal(order.status, 'READY_FOR_SHIPMENT');
  assert.equal(order.total, '99.98');
  assert.equal(order.items[0].name, 'Plecak');
  assert.equal(order.items[0].sku, 'SKU-1');
  assert.ok(order.shipping);
  assert.equal(order.shipping.address_1, 'Długa 1');
});

test('reads the checkout form id from the Allegro event shape', () => {
  assert.equal(checkoutFormIdFromEvent({ id: 'event-1', checkoutForm: { id: 'order-1' } }), 'order-1');
});

test('returns no checkout form id for an unrelated Allegro event', () => {
  assert.equal(checkoutFormIdFromEvent({ id: 'event-1', type: 'FULFILLMENT_STATUS_CHANGED' }), '');
});
