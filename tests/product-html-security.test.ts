import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeProductHtml, MAX_PRODUCT_HTML_LENGTH } from '../src/lib/sanitize-product-html.ts';
import { productUpdate } from '../backend/lib/product-update.ts';

const attacks = [
  '<img src="https://example.com/x" onerror="alert(1)"><script>alert(1)</script>',
  '<a href="jav&#x09;ascript:alert(1)">x</a><a href="data:text/html,test">y</a>',
  '<svg><a xlink:href="javascript:alert(1)">x</a></svg><math><mtext><img src=x onerror=alert(1)></mtext></math>',
  '<iframe srcdoc="<img src=x onerror=alert(1)>"></iframe><object data="data:text/html,test"></object>',
  '<form id="product-editor"><input name="action" autofocus onfocus="alert(1)"></form>',
  '<span style="background:url(javascript:alert(1));position:fixed;inset:0">x</span>',
  '<textarea></textarea/><img src=x onerror=alert(1)>',
  '<xmp></xmp/><img src=x onerror=alert(1)>',
];
for (const [index, attack] of attacks.entries()) test(`untrusted product HTML attack ${index} is removed`, () => {
  const clean = sanitizeProductHtml(attack);
  assert.doesNotMatch(clean, /onerror|onfocus|javascript:|srcdoc|<script|<svg|<math|<form|<input|<iframe|<object|position:|background:|id=/i);
  assert.equal(sanitizeProductHtml(clean), clean);
  for (const field of ['description', 'short_description', 'description_additional_1', 'description_additional_2', 'description_additional_3', 'description_additional_4']) {
    assert.equal(productUpdate({ [field]: attack })[field], clean || null);
  }
});
test('editor semantic formatting, tables and safe alignment survive', () => {
  const source = '<h2>Title</h2><p style="text-align: center"><strong>Bold</strong> <em>Italic</em></p><ul><li>Item</li></ul><table><tbody><tr><td colspan="2">Cell</td></tr></tbody></table>';
  assert.equal(sanitizeProductHtml(source), source);
  assert.match(sanitizeProductHtml('<a href="https://example.com" target="_blank">Link</a>'), /rel="noopener noreferrer"/);
});
test('oversized descriptions are rejected before parsing', () => {
  assert.throws(() => productUpdate({ description: 'a'.repeat(MAX_PRODUCT_HTML_LENGTH + 1) }), /zbyt długie/);
});
