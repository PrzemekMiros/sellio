import assert from 'node:assert/strict';
import test from 'node:test';
import { offerPayload, offerContentForProduct } from '../backend/lib/allegro-offers.ts';
import { searchAllegroCategories, searchAllegroProducts, loadAllegroParameters } from '../backend/lib/allegro-catalog.ts';
import { normalizeDraft, missingParameters, parameterError, parameterField } from '../src/lib/allegro-drafts.ts';
import { normalizeAllegroTemplate, templateForProduct } from '../src/lib/allegro-templates.ts';
import type { AllegroOAuth } from '../backend/lib/allegro-oauth.ts';

const draft = {
  productId: 'wc-42', title: 'Lampa robocza LED 12V', price: '149.9', quantity: 3,
  categoryId: '12345', ean: '5901234567890', description: '<p>Mocna & trwała</p>\nDruga linia',
  images: ['https://example.com/lampa.jpg'], condition: 'new', shippingRatesId: 'shipping-1',
  returnPolicyId: 'return-1', warrantyId: 'warranty-1', handlingTime: 'PT24H', responsibleProducerName: 'ACME Polska'
};

test('category requirements include dedicated fields and distinguish catalog products', () => {
  const defs = [
    { id: '1', name: 'Producent', type: 'dictionary', requiredForProduct: true },
    { id: '224017', name: 'Kod producenta', type: 'string', requiredForProduct: true },
    { id: '2', name: 'EAN (GTIN)', type: 'string', requiredForProduct: true },
    { id: '11323', name: 'Stan', type: 'dictionary', required: true },
    { id: '3', name: 'Kolor', type: 'string', required: true },
  ];
  assert.deepEqual(missingParameters({ ...draft, ean: '', manufacturer: ' ' }, defs).map(parameterField),
    ['manufacturer', 'manufacturerCode', 'ean', 'parameter-3']);
  assert.deepEqual(missingParameters({ ...draft, allegroProductId: 'catalog' }, defs).map(parameterField), ['parameter-3']);
  const ready = { ...draft, manufacturer: 'ACME', manufacturerCode: 'ABC', parameterCategoryId: draft.categoryId,
    parameters: [{ id: '3', name: 'Kolor', product: false, values: ['zielony'] }] };
  assert.deepEqual(missingParameters(ready, defs), []);
  assert.equal(missingParameters({ ...ready, categoryId: '4321' }, defs).length, 1);
});

test('invalid optional parameters are rejected before publication and empty optional values are allowed', () => {
  const definition = { id: '98', name: 'Szerokość', type: 'float', restrictions: { min: 0, max: 20, precision: 2 } };
  const check = (values: string[], def = definition) => parameterError({
    ...draft, parameterCategoryId: draft.categoryId, parameters: [{ id: '98', name: 'Szerokość', product: true, values }],
  }, def);
  assert.equal(check([]), undefined);
  assert.equal(check(['0.25']), undefined);
  assert.match(check(['3x'])!, /liczbę/);
  assert.match(check(['1.25'], { ...definition, type: 'integer' })!, /całkowitą/);
  assert.match(check(['-1'])!, /Minimalna/);
  assert.match(check(['21'])!, /Maksymalna/);
  assert.match(check(['2.123'])!, /przecinku/);
  const text = { ...definition, type: 'string', restrictions: { ...definition.restrictions, minLength: 2, maxLength: 4, allowedNumberOfValues: 2 } };
  assert.match(check(['x'], text)!, /Minimalna/);
  assert.match(check(['abcde'], text)!, /Maksymalna/);
  assert.match(check(['abc','xyz','123'], text)!, /liczba wartości/);
  assert.equal(check(['abc','xyz'], text), undefined);
});

test('invalid dictionary choices and reversed ranges identify the field to correct', () => {
  const params = { ...draft, parameterCategoryId: draft.categoryId, parameters: [
    { id: '1', name: 'Rozmiar', product: true, rangeValue: { from: '10', to: '2' } },
    { id: '2', name: 'Producent części', product: true, valuesIds: ['obsolete'] },
  ] };
  assert.match(parameterError(params, { id: '1', name: 'Rozmiar', type: 'float', restrictions: { range: true } })!, /większa/);
  assert.match(parameterError(params, { id: '2', name: 'Producent części', type: 'dictionary',
    dictionary: [{ id: 'current', value: 'ACME' }] })!, /aktualnej listy/);
});

test('partial ranges and missing custom dictionary values block publication', () => {
  const defs = [
    { id: '1', name: 'Zakres', type: 'float', restrictions: { range: true }, required: true },
    { id: '2', name: 'Model', type: 'dictionary', options: { customValuesEnabled: true, ambiguousValueId: 'other' }, required: true },
  ];
  const checked = { ...draft, parameterCategoryId: draft.categoryId, parameters: [
    { id: '1', name: 'Zakres', product: true, rangeValue: { from: '0', to: '' } },
    { id: '2', name: 'Model', product: true, valuesIds: ['other'], values: [' '] },
  ] };
  assert.equal(missingParameters(checked, defs).length, 2);
  checked.parameters[0].rangeValue!.to = '4';
  checked.parameters[1].values = ['X'];
  assert.deepEqual(missingParameters(checked, defs), []);
});

test('template price uses the available product price and Polish currency formatting', () => {
  const template = normalizeAllegroTemplate({ id: 'template-price', name: 'Price', sections: [{ type: 'product', fields: ['price'] }] });
  for (const price of ['', null, undefined, '0', 'invalid']) {
    const content = offerContentForProduct(template, { name: 'Namiot', price, regular_price: '9200,00' });
    assert.match(content.description.sections[0].items[0].content!, /Cena: 9200,00[\s\u00a0]zł/);
  }
  const textTemplate = normalizeAllegroTemplate({ id: 'template-tag', name: 'Price tag', sections: [{ type: 'text', content: 'Cena: [cena]' }] });
  const missing = offerContentForProduct(textTemplate, { name: 'Namiot', price: '' });
  assert.doesNotMatch(JSON.stringify(missing), /0[.,]00/);
  const published = offerPayload({ ...draft, price: '9200', offerTemplate: template }, 'owner', 'store');
  assert.match(published.description.sections[0].items[0].content!, /9200,00[\s\u00a0]zł/);
  assert.equal(published.sellingMode.price.amount, '9200.00');
});

test('automatically selects the category template, then the default, then the first active template', () => {
  const fallback = normalizeAllegroTemplate({ id: 'template-default', name: 'Domyślny', status: 'active', isDefault: true, sections: [{ type: 'text', content: 'Fallback', width: 'full' }] });
  const category = normalizeAllegroTemplate({ id: 'template-category', name: 'Kategoria', status: 'active', categoryAssignments: [{ storeId: 'store', categoryId: 'cat-1', categoryName: 'Kategoria 1' }], sections: [{ type: 'text', content: 'Category', width: 'full' }] });
  const product = { categories: [{ id: 'cat-1' }] };
  assert.equal(templateForProduct([fallback, category], product, 'store')?.id, 'template-category');
  assert.equal(templateForProduct([fallback, category], { categories: [{ id: 'other' }] }, 'store')?.id, 'template-default');
  assert.equal(templateForProduct([category], { categories: [{ id: 'other' }] }, 'store')?.id, 'template-category');
  assert.equal(templateForProduct([fallback, category], { ...product, allegro_template_id: fallback.id }, 'store')?.id, fallback.id);
  assert.throws(() => templateForProduct([fallback, category], { allegro_template_id: 'deleted' }, 'store'), /nieaktywny/);
});

test('selected template renders product data and images while SKU becomes the seller reference', () => {
  const offerTemplate = normalizeAllegroTemplate({ id: 'template-1', name: 'Test', status: 'active', sections: [
    { type: 'text', heading: 'Opis', content: 'Treść szablonu', width: 'half' },
    { type: 'image', imageSource: 'main', width: 'half' },
    { type: 'product', fields: ['name', 'sku'], width: 'full' },
  ] });
  const saved = normalizeDraft({ ...draft, sku: 'LED-001', offerTemplate });
  const payload = offerPayload(normalizeDraft(JSON.parse(JSON.stringify(saved))), 'owner', 'store');
  assert.equal(payload.external.id, 'LED-001');
  assert.equal(payload.description.sections[0].items.length, 2);
  assert.equal(payload.description.sections[0].items[1].type, 'IMAGE');
  assert.match(JSON.stringify(payload.description), /Treść szablonu/);
  assert.match(JSON.stringify(payload.description), /LED-001/);
  assert.deepEqual(payload.images, draft.images);
  assert.equal(saved.description, draft.description);
  assert.throws(() => offerPayload({ ...saved, offerTemplate: { ...offerTemplate, sections: [] } }, 'owner', 'store'), /nie zawiera treści/);
});

test('adjacent text and product blocks preserve content without a two-TEXT section', () => {
  const offerTemplate = normalizeAllegroTemplate({ id: 'template-layout', name: 'Layout', sections: [
    { type: 'text', content: 'First block', width: 'half' },
    { type: 'product', fields: ['name'], width: 'half' },
    { type: 'image', imageSource: 'main', width: 'half' },
    { type: 'image', imageSource: 'main', width: 'half' },
    { type: 'text', content: 'Last block', width: 'half' },
  ] });
  const payload = offerPayload(normalizeDraft({ ...draft, offerTemplate }), 'owner', 'store');
  assert.deepEqual(payload.description.sections.map(section => section.items.map(item => item.type)), [
    ['TEXT'], ['TEXT', 'IMAGE'], ['IMAGE', 'TEXT'],
  ]);
  const content = payload.description.sections.flatMap(section => section.items).filter(item => item.type === 'TEXT').map(item => item.content);
  assert.deepEqual(content, ['<p>First block</p>', `<p>Produkt: ${draft.title}</p>`, '<p>Last block</p>']);
});

test('numbered template images survive persistence and select individual gallery photos', () => {
  const images = Array.from({ length: 8 }, (_, index) => `https://example.com/photo-${index}.jpg`);
  const offerTemplate = normalizeAllegroTemplate({ id: 'template-images', name: 'Images', sections:
    ['main', ...Array.from({ length: 7 }, (_, index) => `image_${index + 1}`)].map(imageSource => ({ type: 'image', imageSource }))
  });
  const restored = normalizeDraft(JSON.parse(JSON.stringify({ ...draft, images, offerTemplate })));
  const payload = offerPayload(restored, 'owner', 'store');
  assert.deepEqual(payload.description.sections.flatMap(section => section.items.map(item => item.url)), [images[0], ...images.slice(0, 7)]);
  const missing = offerPayload({ ...restored, images: images.slice(0, 2) }, 'owner', 'store');
  assert.deepEqual(missing.description.sections.flatMap(section => section.items.map(item => item.url)), [images[0], ...images.slice(0, 2)]);
});

test('manufacturer parameters survive draft persistence and go to the product, not the offer', () => {
  const saved = normalizeDraft({ ...draft, parameterCategoryId: draft.categoryId, parameters: [
    { id: '248811', name: 'Producent', product: true, valuesIds: ['248811_1'] },
    { id: '224017', name: 'Kod producenta', product: true, values: ['  LED-001  '] },
    { id: '123', name: 'Parametr oferty', product: false, values: ['wartość'] },
  ] });
  const restored = normalizeDraft(JSON.parse(JSON.stringify(saved)));
  for (const ean of [draft.ean, '']) {
    const payload = offerPayload({ ...restored, ean }, 'owner', 'store');
    assert.deepEqual(payload.productSet[0].product.parameters, [
      { id: '248811', valuesIds: ['248811_1'] }, { id: '224017', values: ['LED-001'] },
    ]);
    assert.deepEqual(payload.parameters[0], { id: '123', values: ['wartość'] });
  }
  assert.throws(() => normalizeDraft({ ...saved, categoryId: '999' }), /aktualnej kategorii/);
  assert.throws(() => normalizeDraft({ ...saved, parameters: [{ ...saved.parameters![0], values: [123] }] }), /Nieprawidłowa wartość/);
  assert.deepEqual(normalizeDraft(draft).parameters, []);
});

test('category parameters are fetched with the resolved account and invalid categories never reach Allegro', async () => {
  const parameters = [{ id: '224017', name: 'Kod producenta', type: 'string', requiredForProduct: true, options: { describesProduct: true } }];
  let calls = 0;
  const service = { api: async (owner: string, path: string) => {
    calls++; assert.equal(owner, 'owner'); assert.equal(path, '/sale/categories/12345/parameters');
    return Response.json({ parameters });
  } } as unknown as AllegroOAuth;
  assert.deepEqual(await loadAllegroParameters(service, 'owner', '12345'), { parameters });
  await assert.rejects(() => loadAllegroParameters(service, 'owner', '../me'), /kategori/);
  assert.equal(calls, 1);
});

test('responsible person is optional and separate from the GPSR producer', () => {
  const saved = normalizeDraft({ ...draft, responsiblePersonId: 'person-1' });
  const product = offerPayload(saved, 'owner', 'store').productSet[0];
  assert.deepEqual(product.responsiblePerson, { id: 'person-1' });
  assert.equal(product.responsibleProducer?.name, draft.responsibleProducerName);
  assert.equal(offerPayload(draft, 'owner', 'store').productSet[0].responsiblePerson, undefined);
});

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

test('template tags resolve to product data without treating product text as HTML', () => {
  const offerTemplate = normalizeAllegroTemplate({ id: 'template-tags', name: 'Tagi', sections: [{ type: 'text', heading: '[nazwa_oferty]', content: '[opis]\n[sku]\n[ean]', width: 'full' }] });
  const payload = offerPayload({ ...draft, sku: 'LED-42', offerTemplate }, 'owner', 'store');
  const content = JSON.stringify(payload.description);
  assert.match(content, /Lampa robocza/);
  assert.match(content, /LED-42/);
  assert.match(content, /5901234567890/);
  assert.doesNotMatch(content, /\[opis\]|\[nazwa_oferty\]/);
});

test('missing GPSR producer is caught before publication even when the manufacturer parameter is filled', () => {
  for (const responsibleProducerName of [undefined, '', '   ']) {
    assert.throws(() => offerPayload({ ...draft, manufacturer: 'ACME', responsibleProducerName }, 'owner', 'store'), /Producent odpowiedzialny \(GPSR\)/);
  }
});

test('GPSR producer accepts 50 characters and rejects longer saved names without truncation', () => {
  const responsibleProducerName = 'ą'.repeat(50);
  assert.equal(normalizeDraft({ ...draft, responsibleProducerName }).responsibleProducerName, responsibleProducerName);
  assert.equal(offerPayload({ ...draft, responsibleProducerName }, 'owner', 'store').productSet[0].responsibleProducer?.name, responsibleProducerName);
  assert.throws(() => normalizeDraft({ ...draft, responsibleProducerName: responsibleProducerName + 'a' }), /50 znaków/);
  assert.throws(() => offerPayload({ ...draft, responsibleProducerName: responsibleProducerName + 'a' }, 'owner', 'store'), /50 znaków/);
});

test('explicit catalog selection takes precedence over an ambiguous GTIN', () => {
  const payload = offerPayload({ ...draft, allegroProductId: '12345678-1234-1234-1234-123456789012' }, 'owner', 'store');
  assert.deepEqual(payload.productSet[0].product, { id: '12345678-1234-1234-1234-123456789012' });
});

test('category search returns paths and limits numeric lookups to leaf categories', async () => {
  const service = { api: async (owner: string, path: string) => {
    assert.equal(owner, 'owner');
    if (path === '/sale/categories/12') return Response.json({ id: '12', name: 'Ogród', leaf: false });
    if (path === '/sale/categories/34') return Response.json({ id: '34', name: 'Lampy', leaf: true });
    assert.equal(path, '/sale/matching-categories?name=lampy+%26+LED');
    return Response.json({ matchingCategories: [{ id: '34', name: 'Lampy', parent: {
      name: 'Ogród', parent: { name: 'Dom' },
    } }, {}] });
  } } as unknown as AllegroOAuth;
  assert.deepEqual((await searchAllegroCategories(service, 'owner', 'lampy & LED')).categories,
    [{ id: '34', name: 'Lampy', path: 'Dom › Ogród' }]);
  assert.deepEqual((await searchAllegroCategories(service, 'owner', '12')).categories, []);
  assert.deepEqual((await searchAllegroCategories(service, 'owner', '34')).categories,
    [{ id: '34', name: 'Lampy', path: '' }]);
  await assert.rejects(() => searchAllegroCategories(service, 'owner', ' '), /Podaj/);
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

test('manual manufacturer fields persist and publish by name without category metadata or duplicates', () => {
  const saved = normalizeDraft({ ...draft, manufacturer: ' ACME ', manufacturerCode: ' AC-001 ' });
  const payload = offerPayload(normalizeDraft(JSON.parse(JSON.stringify(saved))), 'owner', 'store');
  assert.deepEqual(payload.productSet[0].product.parameters, [
    { name: 'Producent', values: ['ACME'] }, { name: 'Kod producenta', values: ['AC-001'] },
  ]);
  const withOldParameters = offerPayload({ ...saved, parameters: [
    { id: '248811', name: 'Producent', product: true, valuesIds: ['248811_1'] },
    { id: '224017', name: 'Kod producenta', product: true, values: ['OLD'] },
  ] }, 'owner', 'store');
  assert.deepEqual(withOldParameters.productSet[0].product.parameters, payload.productSet[0].product.parameters);
});

for (const status of [403, 404, 429, 503]) {
  test(`category failure preserves the upstream status ${status} and category for diagnosis`, async () => {
    const service = { api: async () => Response.json({ errors: [{ code: 'CATEGORY_ERROR' }] }, { status }) } as unknown as AllegroOAuth;
    await assert.rejects(() => loadAllegroParameters(service, 'owner', '12345'), (error: any) => {
      assert.equal(error.upstreamStatus, status);
      assert.match(error.message, new RegExp(`HTTP ${status}`));
      assert.match(error.message, /12345/);
      return true;
    });
  });
}

test('GPSR text and responsible producer survive saving and reach each product', () => {
  const saved = normalizeDraft({ ...draft, safetyInformation: '  Uwaga: odłącz zasilanie.\nPrzechowuj w suchym miejscu.  ', responsibleProducerName: ' ACME Polska ' });
  const restored = normalizeDraft(JSON.parse(JSON.stringify(saved)));
  const item = offerPayload(restored, 'owner', 'store').productSet[0];
  assert.deepEqual(item.safetyInformation, { type: 'TEXT', description: 'Uwaga: odłącz zasilanie.\nPrzechowuj w suchym miejscu.' });
  assert.deepEqual(item.responsibleProducer, { type: 'NAME', name: 'ACME Polska' });
  assert.equal(offerPayload(draft, 'owner', 'store').productSet[0].safetyInformation, undefined);
  assert.throws(() => normalizeDraft({ ...draft, safetyInformation: 'x'.repeat(5001) }), /safetyInformation/);
  assert.throws(() => normalizeDraft({ ...draft, responsibleProducerName: 123 }), /responsibleProducerName/);
  assert.equal(normalizeDraft({ ...draft, safetyInformation: 'x'.repeat(5000) }).safetyInformation?.length, 5000);
});
