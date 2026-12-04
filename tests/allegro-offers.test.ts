import assert from 'node:assert/strict';
import test from 'node:test';
import { offerPayload } from '../netlify/lib/allegro-offers.ts';
import { searchAllegroProducts } from '../netlify/lib/allegro-catalog.ts';
import type { AllegroOAuth } from '../netlify/lib/allegro-oauth.ts';

const draft = {
  productId: 'wc-42', title: 'Lampa robocza LED 12V', price: '149.9', quantity: 3,
  categoryId: '12345', ean: '5901234567890', description: '<p>Mocna & trwała</p>\nDruga linia',
  images: ['https://example.com/lampa.jpg'], condition: 'new', shippingRatesId: 'shipping-1',
  returnPolicyId: 'return-1', warrantyId: 'warranty-1', handlingTime: 'PT24H'
};

test('builds an active Allegro product offer without leaking local identifiers', () => {
  const payload: any = offerPayload(draft, 'owner-secret', 'store-secret');
  assert.equal(payload.publication.status, 'ACTIVE');
  assert.equal(payload.sellingMode.price.amount, '149.90');
  assert.equal(payload.productSet[0].product.idType, 'GTIN');
  assert.equal(payload.productSet[0].product.id, draft.ean);
  assert.equal(payload.productSet[0].product.parameters, undefined);
  assert.deepEqual(payload.parameters, [{ name: 'Stan', values: ['Nowy'] }]);
  assert.match(payload.description.sections[0].items[0].content, /^<p>.*<\/p><p>.*<\/p>$/);
  assert.doesNotMatch(JSON.stringify(payload), /owner-secret|store-secret/);
});

test('rejects invalid title lengths instead of silently truncating the offer', () => {
  for (const title of ['Lampa', 'x'.repeat(76)]) {
    assert.throws(() => offerPayload({ ...draft, title }, 'owner', 'store'), /12–75/);
  }
});

test('requires delivery and after-sales settings before publication', () => {
  assert.throws(() => offerPayload({ ...draft, shippingRatesId: '', warrantyId: '' }, 'owner', 'store'), /cennik wysyłki, warunki reklamacji/);
});

test('explicit catalog selection takes precedence over an ambiguous GTIN', () => {
  const payload = offerPayload({ ...draft, allegroProductId: '12345678-1234-1234-1234-123456789012' }, 'owner', 'store');
  assert.deepEqual(payload.productSet[0].product, { id: '12345678-1234-1234-1234-123456789012' });
});

test('catalog search encodes the phrase and uses only the authorized account', async () => {
  const service = { api: async (owner: string, path: string) => {
    assert.equal(owner, 'authorized-owner');
    const url = new URL(path, 'https://api.allegro.pl');
    assert.equal(url.pathname, '/sale/products');
    assert.equal(url.searchParams.get('phrase'), '5901234567890');
    assert.equal(url.searchParams.get('mode'), 'GTIN');
    return Response.json({ products: [{ id: 'id-1', name: 'Lampa', category: { id: '123' }, extra: 'discard' }, {}] });
  } } as unknown as AllegroOAuth;
  assert.deepEqual(await searchAllegroProducts(service, 'authorized-owner', '5901234567890', 'GTIN'), {
    products: [{ id: 'id-1', name: 'Lampa', categoryId: '123' }],
  });
  await assert.rejects(() => searchAllegroProducts(service, 'authorized-owner', '', 'GTIN'), /Podaj/);
});
