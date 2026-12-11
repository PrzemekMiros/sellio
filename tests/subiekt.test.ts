import test from 'node:test';
import assert from 'node:assert/strict';
import { subiektProducts } from '../netlify/lib/subiekt.ts';
const product = { id: '12', name: 'Towar', sku: 'SKU', price: 12.3, stock: 0, currency: 'PLN', active: true };
test('preserves stable source IDs, gross price and zero inventory', () => {
  const [row] = subiektProducts({ version: 1, products: [product] });
  assert.equal(row.id, '12'); assert.equal(row.price, '12.30'); assert.equal(row.stock_quantity, 0); assert.equal(row.stock_status, 'outofstock');
  assert.equal(subiektProducts({ version: 1, products: [{ ...product, active: false, stock: -2 }] })[0].status, 'draft');
});
test('rejects invalid batches before persistence', () => {
  for (const products of [[product, product], [{ ...product, price: null }], [{ ...product, stock: NaN }], [{ ...product, id: '../owner' }], [{ ...product, currency: 'EUR' }], Array(101).fill(product)]) {
    assert.throws(() => subiektProducts({ version: 1, products }));
  }
});
