import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allegroCommerceContext, ebayContextOrders } from '../backend/lib/message-commerce-context.ts';

const id = '11111111-1111-1111-1111-111111111111';
const order = (login: string, orderId = id) => ({ id: orderId, buyer: { login }, fulfillment: { status: 'SENT' }, summary: { totalToPay: { amount: '120.00', currency: 'PLN' } }, lineItems: [{ offer: { id: '123', name: 'Produkt', external: { id: 'SKU-01' } }, quantity: 2, price: { amount: '60.00', currency: 'PLN' } }] });
test('Allegro uses the verified thread buyer and links orders and products without writing', async () => {
  const calls: string[] = [];
  const result = await allegroCommerceContext({ api: async (owner: string, path: string, init?: RequestInit) => {
    assert.equal(owner, 'owner'); assert.ok(!init?.method || init.method === 'GET'); calls.push(path);
    if (path === '/messaging/threads/thread-1') return Response.json({ id: 'thread-1', interlocutor: { login: 'Buyer' } });
    if (path.includes('/messages?')) return Response.json({ messages: [{ relatesTo: { order: { id }, offer: { id: '123' } } }] });
    if (path.startsWith('/order/checkout-forms?')) return Response.json({ checkoutForms: [order('buyer'), order('foreign', 'foreign-order')], totalCount: 2 });
    return Response.json({ id: '123', name: 'Produkt z rozmowy', images: ['https://example.com/image.jpg'] });
  } }, 'owner', 'thread-1', 0);
  assert.equal(result.orders.length, 1); assert.equal(result.orders[0].related, true);
  assert.equal(result.orders[0].products[0].quantity, 2);
  assert.equal(result.products[0].name, 'Produkt z rozmowy');
  assert.ok(calls.some(path => path.includes('buyer.login=Buyer')));
  assert.equal(result.nextOffset, null);
});

test('Allegro keeps inaccessible order warnings distinct from no purchases and never includes a different buyer', async () => {
  const service = { api: async (_owner: string, path: string) => {
    if (path === '/messaging/threads/t') return Response.json({ id: 't', interlocutor: { login: 'buyer' } });
    if (path.includes('/messages?')) return Response.json({ messages: [{ relatesTo: { order: { id } } }] });
    if (path.includes('checkout-forms?')) return Response.json({}, { status: 403 });
    return Response.json(order('another-buyer'));
  } };
  const result = await allegroCommerceContext(service, 'owner', 't', 0);
  assert.equal(result.orders.length, 0); assert.equal(result.warnings.length, 2);
  await assert.rejects(allegroCommerceContext({ api: async () => Response.json({}, { status: 404 }) }, 'owner', 'foreign', 0));
});

test('eBay filters by exact buyer, does not assume the conversation identifies an order, and minimizes fields', () => {
  const sample = { orderId: '12-345', buyer: { username: 'Buyer', taxAddress: 'private' }, orderFulfillmentStatus: 'FULFILLED', lineItems: [{ legacyItemId: '123', title: 'Produkt', quantity: 3, sku: 'SKU' }] };
  const result = ebayContextOrders({ orders: [sample, { ...sample, buyer: { username: 'buyer2' } }], total: 2 }, 'buyer');
  assert.equal(result.length, 1); assert.equal(result[0].related, false);
  assert.equal(result[0].products[0].quantity, 3);
  assert.ok(!JSON.stringify(result).includes('private'));
  assert.throws(() => ebayContextOrders({}, 'buyer'));
});
