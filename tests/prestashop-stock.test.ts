import test from 'node:test';
import assert from 'node:assert/strict';
import { prestaStock } from '../backend/lib/prestashop-stock.ts';
const metadata = { catalog_url: 'https://shop.example/module/allsellioconnector/api', catalog_token: 'secret' };
test('writes the selected variant with the previously read quantity', async () => {
  const result = await prestaStock(metadata, '12:34', { quantity: 3, expected_quantity: 5 }, (async (input, init) => {
    const url = new URL(String(input)); assert.equal(url.searchParams.get('id'), '12'); assert.equal(url.searchParams.get('attribute_id'), '34');
    assert.deepEqual(JSON.parse(String(init?.body)), { quantity: 3, expected_quantity: 5 });
    return Response.json({ quantity: 3 });
  }) as typeof fetch);
  assert.deepEqual(result, { conflict: false, quantity: 3 });
});
test('reports source conflict without retrying or overwriting', async () => {
  let calls = 0;
  const result = await prestaStock(metadata, '12', { quantity: 9, expected_quantity: 5 }, (async () => { calls++; return Response.json({ quantity: 2 }, { status: 409 }); }) as typeof fetch);
  assert.equal(result.conflict, true); assert.equal(result.quantity, 2); assert.equal(calls, 1);
});
test('rejects missing expected quantity and never retries uncertain writes', async () => {
  let calls = 0;
  const fetcher = (async () => { calls++; throw new Error('timeout'); }) as typeof fetch;
  await assert.rejects(prestaStock(metadata, '12', { quantity: 2, expected_quantity: undefined as any }, fetcher));
  assert.equal(calls, 0);
  await assert.rejects(prestaStock(metadata, '12', { quantity: 2, expected_quantity: 5 }, fetcher));
  assert.equal(calls, 1);
});
