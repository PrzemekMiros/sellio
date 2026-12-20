import assert from 'node:assert/strict';
import test from 'node:test';
import { completePrestaShopPage } from '../backend/lib/prestashop-catalog.ts';
import { matchesOperation } from '../backend/lib/operation-jobs.ts';

test('gallery verification compares counts, order and canonical URL identity', () => {
  assert.equal(matchesOperation({images:['https://shop.invalid/a.jpg']},{images:[{url:'https://SHOP.invalid:443/a.jpg'}]}),true);
  for (const images of [[],['https://shop.invalid/b.jpg'],['https://shop.invalid/a.jpg','https://shop.invalid/b.jpg'],['https://cdn.invalid/a.jpg']]) {
    assert.equal(matchesOperation({images:['https://shop.invalid/a.jpg']},{images}),false);
  }
  assert.equal(matchesOperation({images:['https://shop.invalid/a.jpg','https://shop.invalid/b.jpg']},{images:['https://shop.invalid/b.jpg','https://shop.invalid/a.jpg']}),false);
});

test('PrestaShop manifests reject partial, foreign, duplicate and undeclared combinations', () => {
  const parent={id:'42',type:'variable',combination_ids:['7']};
  const variant={id:'42:7',type:'variation',product_id:'42',variation_id:'7'};
  assert.equal(completePrestaShopPage([parent,variant]),true);
  assert.equal(completePrestaShopPage([{id:'42',type:'simple',combination_ids:[]}]),true);
  for(const rows of [[parent],[variant],[parent,{...variant,product_id:'7'}],[{...parent,combination_ids:['7','7']},variant],[{...parent,combination_ids:[]},variant],[{id:'42',type:'simple'}]]) {
    assert.equal(completePrestaShopPage(rows),false);
  }
});
