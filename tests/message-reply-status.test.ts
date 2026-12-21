import { test } from 'node:test';
import assert from 'node:assert/strict';
import { messageNeedsReply } from '../src/lib/message-reply-status.ts';

test('reply status follows the latest author regardless of message order', () => {
  const buyer = { createdAt: '2026-12-21T10:00:00Z', author: { login: 'Buyer' } };
  const seller = { createdAt: '2026-12-21T11:00:00Z', author: { login: 'shop' } };
  assert.equal(messageNeedsReply([buyer], 'buyer'), true);
  assert.equal(messageNeedsReply([buyer, seller], 'buyer'), false);
  assert.equal(messageNeedsReply([seller, buyer], 'buyer'), false);
  assert.equal(messageNeedsReply([seller, { ...buyer, createdAt: '2026-12-21T12:00:00Z' }], 'buyer'), true);
  assert.equal(messageNeedsReply([], 'buyer'), undefined);
  assert.equal(messageNeedsReply([{ ...buyer, author: {} }], 'buyer'), undefined);
});
