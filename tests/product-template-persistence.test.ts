import test from 'node:test';
import assert from 'node:assert/strict';
import { productUpdate } from '../backend/lib/product-update.ts';
import { templateForProduct, normalizeAllegroTemplate } from '../src/lib/allegro-templates.ts';
import { offerContentForProduct } from '../backend/lib/allegro-offers.ts';

test('server save preserves grid selection and extra descriptions through reload and offer rendering', () => {
  const fallback = normalizeAllegroTemplate({ id: 'default', name: 'Default', status: 'active', isDefault: true, sections: [{ type: 'text', content: 'WRONG TEMPLATE' }] });
  const grid = normalizeAllegroTemplate({ id: 'grid', name: 'Grid', status: 'active', sections: [0, 1, 2, 3].flatMap(i => [
    { type: 'text', width: 'half', content: i ? `[opis_dodatkowy_${i}]` : '[opis]' },
    { type: 'image', width: 'half', imageSource: `image_${i + 1}` },
  ]) });
  const saved = productUpdate({ allegro_template_id: 'grid', description: '<p>Main</p>', description_additional_1: '<p>One</p>', description_additional_2: '<p>Two</p>', description_additional_3: '<p>Three</p>', unexpected: 'ignored' });
  assert.equal(saved.allegro_template_id, 'grid');
  assert.equal(saved.description_additional_3, '<p>Three</p>');
  assert.equal(saved.unexpected, undefined);
  const reloaded = { id: '2206', images: [1, 2, 3, 4].map(i => ({ url: `https://example.com/${i}.jpg` })), ...JSON.parse(JSON.stringify(saved)) };
  const selected = templateForProduct([fallback, grid], reloaded, 'store');
  assert.equal(selected?.id, 'grid');
  const rendered = offerContentForProduct(selected, reloaded);
  assert.equal(rendered.description.sections.length, 4);
  for (const [i, text] of ['Main', 'One', 'Two', 'Three'].entries()) {
    assert.deepEqual(rendered.description.sections[i].items, [
      { type: 'TEXT', content: `<p>${text}</p>` },
      { type: 'IMAGE', url: `https://example.com/${i + 1}.jpg` },
    ]);
  }
});

test('template data still rejects invalid field types and supports clearing', () => {
  for (const field of ['allegro_template_id', 'description_additional_1', 'description_additional_2', 'description_additional_3', 'description_additional_4']) {
    assert.throws(() => productUpdate({ [field]: {} }));
    assert.deepEqual(productUpdate({ [field]: '' }), { [field]: null });
  }
});
