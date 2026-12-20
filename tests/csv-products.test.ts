import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseProductCSV, csvCatalogProduct } from '../src/lib/csv-products.ts';

test('WooCommerce maps localized export and falls back to stable product ID', () => {
  const result = parseProductCSV('Identyfikator;SKU;Nazwa;Kategoria;Cena;Stan magazynowy;Obrazki;Opis\n42;;Kubek;Akcesoria;12,90;3;"https://example.com/a.jpg, https://example.com/b.jpg";<p>Opis</p>', 'woocommerce');
  assert.equal(result.errors.length, 0);
  assert.deepEqual([result.rows[0].product.sku, result.rows[0].product.category, result.rows[0].product.regular_price, result.rows[0].product.stock_quantity, result.rows[0].product.image, result.rows[0].product.description], ['woocommerce-42', 'Akcesoria', '12.90', 3, 'https://example.com/a.jpg', '<p>Opis</p>']);
});

test('PrestaShop prioritizes gross retail price and actual stock over legacy fields', () => {
  const result = parseProductCSV('id_product;reference;nazwa_pl;price;cena_detaliczna_brutto;quantity;stan_magazynowy;url_zdjecia\n1;ABC;Produkt;10.123456;12.45;0;5;https://example.com/a.jpg\n1;ABC;Produkt;10.123456;12.45;0;5;https://example.com/b.jpg', 'prestashop');
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].product.regular_price, '12.45');
  assert.equal(result.rows[0].product.stock_quantity, 5);
  assert.equal(result.errors.length, 0);
  assert.equal(result.rows[0].product.images.length, 2);
});

test('Custom columns require explicit valid mapping and retain leading SKU zeroes', () => {
  const source = 'Kod;Tytuł;Kwota\n001;Lampa;19,99';
  assert.throws(() => parseProductCSV(source), /sku/);
  const result = parseProductCSV(source, 'custom', { sku: 0, name: 1, regular_price: 2 });
  assert.equal(result.rows[0].product.sku, '001');
  assert.equal(result.rows[0].product.regular_price, '19.99');
  assert.throws(() => parseProductCSV(source, 'custom', { sku: 0, name: 0 }), /kolumn/);
});
test('CSV accepts BOM, Polish headings, decimal commas and quoted multiline fields', () => {
  const parsed = parseProductCSV('\uFEFFsku;nazwa;cena;stan;opis\r\n001;"Lampa; LED";12,50;0;"Pierwsza\nDruga ""linia"""');
  assert.equal(parsed.rows[0].product.sku, '001');
  assert.equal(parsed.rows[0].product.regular_price, '12.50');
  assert.equal(parsed.rows[0].product.stock_quantity, 0);
  assert.equal(parsed.rows[0].product.description, 'Pierwsza\nDruga "linia"');
});
test('CSV reports invalid rows and duplicates while preserving valid products', () => {
  const result = parseProductCSV('sku,name,price\na,First,2\nb,Invalid,-1\na,Duplicate,3\nc,Last,4');
  assert.deepEqual(result.rows.map(row => row.product.sku), ['a', 'c']);
  assert.deepEqual(result.errors.map(row => row.status), ['error', 'skipped']);
  assert.throws(() => parseProductCSV('sku,name\na,"broken'), /cudzysłów/);
  assert.throws(() => parseProductCSV('name,price\nA,2'), /sku/);
});
test('CSV descriptions stay plain text and unsafe image schemes are rejected', () => {
  const result = parseProductCSV('sku\tname\topis\na\tProduct\t<script>alert(1)</script>');
  assert.equal(csvCatalogProduct(result.rows[0].product, 'id').description, '');
  assert.equal(parseProductCSV('sku;name;image\na;Product;javascript:alert(1)').errors.length, 1);
});
test('CSV category is exposed in the catalog product', () => {
  const result = parseProductCSV('sku;name;kategoria\nA-1;Produkt;Motoryzacja');
  const product = csvCatalogProduct(result.rows[0].product, 'id');
  assert.deepEqual(product.categories, [{ id: 'csv-category-id', name: 'Motoryzacja' }]);
});
