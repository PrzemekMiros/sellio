import test from 'node:test';
import assert from 'node:assert/strict';
import { newAllegroMessage, allegroMessageRecipient } from '../netlify/lib/allegro-message-input.ts';
const valid = { login: ' buyer ', orderId: '5e2a4f40-a5a6-11ef-9992-73b2635ee427', text: ' Dzień dobry ' };
test('recipient is read from the seller order and returns only display fields', async () => {
  const service = { api: async (account: string, path: string) => {
    assert.equal(account, 'seller'); assert.equal(path, `/order/checkout-forms/${valid.orderId}`);
    return Response.json({ buyer: { login: 'buyer', firstName: 'Jan', lastName: 'Nowak', email: 'private@example.test' } });
  } };
  assert.deepEqual(await allegroMessageRecipient(service, 'seller', valid.orderId), { login: 'buyer', name: 'Jan Nowak' });
  await assert.rejects(allegroMessageRecipient(service, 'seller', 'invalid'), /identyfikator/);
});
test('inaccessible orders and missing recipients prevent sending', async () => {
  await assert.rejects(allegroMessageRecipient({ api: async () => Response.json({}, { status: 404 }) }, 'seller', valid.orderId), /Nie znaleziono/);
  await assert.rejects(allegroMessageRecipient({ api: async () => Response.json({ buyer: {} }) }, 'seller', valid.orderId), /loginu/);
});
test('new conversation forwards only validated recipient, order and text', () => {
  assert.deepEqual(newAllegroMessage({ ...valid, accountId: 'other', attachments: ['unexpected'] }), { recipient: { login: 'buyer' }, order: { id: valid.orderId }, text: 'Dzień dobry' });
});
test('new conversation rejects missing or invalid required fields', () => {
  for (const input of [null, {}, { ...valid, login: ' ' }, { ...valid, login: 'bad login' }, { ...valid, orderId: '12345' }, { ...valid, text: ' ' }, { ...valid, text: 'a'.repeat(2001) }]) assert.throws(() => newAllegroMessage(input));
  assert.equal(newAllegroMessage({ ...valid, text: 'a'.repeat(2000) }).text.length, 2000);
});
