import test from 'node:test';
import { OfferImageError, prepareOperationImages } from '../backend/lib/allegro-operation-images.ts';
import assert from 'node:assert/strict';
import { offerRejectionCode, offerJobMessages, offerValidationCode } from '../src/lib/allegro-job-errors.ts';

test('validation only exposes recognized fields', async () => {
  const response = Response.json({ errors: [{ path: 'productSet[0].product.parameters[1]', message: 'private' }] }, { status: 422 });
  const code = await offerRejectionCode(response);
  assert.equal(code, 'offer_invalid_parameters');
  assert.match(offerJobMessages[code], /parametry/);
  assert.equal(offerValidationCode([{ path: 'private' }]), 'offer_invalid');
  assert.equal(await offerRejectionCode(new Response('html', { status: 400 })), 'offer_invalid');
});

test('image, access and transient failures remain distinct', async () => {
  await assert.rejects(prepareOperationImages({ images: ['invalid'] }, async url => url), OfferImageError);
  for (const [status, expected] of [[401, 'offer_unauthorized'], [403, 'offer_forbidden'], [429, undefined], [503, undefined]] as const) {
    assert.equal(await offerRejectionCode(new Response(null, { status })), expected);
  }
});
