import test from 'node:test';
import assert from 'node:assert/strict';
import { newAllegroMessage } from '../netlify/lib/allegro-message-input.ts';
const valid = { login: ' buyer ', orderId: '5e2a4f40-a5a6-11ef-9992-73b2635ee427', text: ' Dzień dobry ' };
test('new conversation forwards only validated recipient, order and text', () => {
  assert.deepEqual(newAllegroMessage({ ...valid, accountId: 'other', attachments: ['unexpected'] }), { recipient: { login: 'buyer' }, order: { id: valid.orderId }, text: 'Dzień dobry' });
});
test('new conversation rejects missing or invalid required fields', () => {
  for (const input of [null, {}, { ...valid, login: ' ' }, { ...valid, login: 'bad login' }, { ...valid, orderId: '12345' }, { ...valid, text: ' ' }, { ...valid, text: 'a'.repeat(2001) }]) assert.throws(() => newAllegroMessage(input));
  assert.equal(newAllegroMessage({ ...valid, text: 'a'.repeat(2000) }).text.length, 2000);
});
