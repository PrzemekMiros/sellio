import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchesProductFilters, productFilterValue } from '../src/lib/product-filters.ts';

test('store category and manufacturer filters combine on the same product', () => {
  const product = { categories: [{ id: '4', name: 'Lampy' }, { id: '5', name: 'Salon' }], manufacturer: { id: '7', name: 'Acme' } };
  assert.equal(matchesProductFilters(product, { categories: 'Lampy', manufacturer: 'Acme' }), true);
  assert.equal(matchesProductFilters(product, { categories: 'Salon', manufacturer: 'Other' }), false);
  assert.equal(matchesProductFilters(product, { categories: 'Lamp' }), false);
});

test('WooCommerce brands and manufacturer attributes supply values, not attribute labels', () => {
  assert.deepEqual(productFilterValue({ brands: [{ id: 2, name: 'Acme' }] }, 'manufacturer'), ['Acme']);
  const product = { manufacturer: '', attributes: [{ name: 'pa_producent', options: ['Acme'] }, { name: 'Kolor', options: ['Czerwony'] }] };
  assert.deepEqual(productFilterValue(product, 'manufacturer'), ['Acme']);
  assert.equal(matchesProductFilters(product, { manufacturer: 'Acme' }), true);
  assert.equal(matchesProductFilters(product, { manufacturer: 'pa_producent' }), false);
  assert.deepEqual(productFilterValue({}, 'manufacturer'), []);
});
