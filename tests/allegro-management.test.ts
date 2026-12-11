import test from 'node:test';
import assert from 'node:assert/strict';
import { activateAllegroOffer, contentPatch, contentVersion, manageOffers, repairAllegroOffer } from '../netlify/lib/allegro-management.ts';
import type { AllegroOAuth } from '../netlify/lib/allegro-oauth.ts';
import { normalizeAllegroText, normalizeAllegroDescription } from '../src/lib/allegro-description.ts';
const content = { images: ['https://example.com/a.jpg'], description: { sections: [{ items: [{ type: 'TEXT', content: '<h2>Opis</h2><p><b>Treść</b></p>' }] }] } };
const repairFields = { manufacturerPart: 'Producent', responsibleProducerName: 'Firma', safetyInformation: 'Informacja', productId: '', productCategoryId: '' };

for (const outcome of ['success', 'pending', 'rejected', 'timeout'] as const) {
  test(`activation sends saved description and publication in one write: ${outcome}`, async () => {
    const writes: any[] = [];
    const service = { api: async (account: string, path: string, init?: RequestInit) => {
      assert.equal(account, 'owner');
      assert.equal(path, '/sale/product-offers/123');
      if (!init) return Response.json({ ...content, publication: { status: 'INACTIVE' } });
      writes.push(JSON.parse(String(init.body)));
      if (outcome === 'timeout') throw new Error('timeout');
      if (outcome === 'rejected') return Response.json({ errors: [{ userMessage: 'Opis odrzucony' }] }, { status: 422 });
      if (outcome === 'pending') return new Response(null, { status: 202, headers: { location: 'https://api.allegro.pl/sale/product-offers/123/operations/op-1' } });
      return Response.json({ id: '123' });
    } } as unknown as AllegroOAuth;
    const run = () => activateAllegroOffer(service, 'owner', '123', async () => '<p>Nowy zapisany opis</p>');
    if (outcome === 'timeout' || outcome === 'rejected') await assert.rejects(run, /timeout|Opis odrzucony/);
    else assert.deepEqual(await run(), outcome === 'pending' ? { pending: true, operation: 'op-1' } : { pending: false });
    assert.deepEqual(writes, [{ description: { sections: [{ items: [{ type: 'TEXT', content: '<p>Nowy zapisany opis</p>' }] }] }, publication: { status: 'ACTIVE' } }]);
  });
}

test('activation rejects active offers before loading source or writing', async () => {
  const service = { api: async (_: string, __: string, init?: RequestInit) => {
    assert.equal(init, undefined);
    return Response.json({ publication: { status: 'ACTIVE' } });
  } } as unknown as AllegroOAuth;
  await assert.rejects(activateAllegroOffer(service, 'owner', '123', async () => { assert.fail('Unexpected source read'); }), /tylko szkic/);
});

for (const description of ['', '<script>alert(1)</script>', 'x'.repeat(41000)]) {
  test(`invalid saved description blocks activation (${description.length} characters)`, async () => {
    const service = { api: async (_: string, __: string, init?: RequestInit) => {
      assert.equal(init, undefined);
      return Response.json({ publication: { status: 'INACTIVE' } });
    } } as unknown as AllegroOAuth;
    await assert.rejects(activateAllegroOffer(service, 'owner', '123', async () => description), /Popraw opis produktu/);
  });
}
test('repair updates only product metadata without validating or rewriting description/images', async () => {
  for (const existingContent of [content, { images: [], description: null }]) {
    const current = { ...existingContent, publication: { status: 'INACTIVE' }, category: { id: '123' }, productSet: [{ product: { id: 'product-1', parameters: [] } }] };
    const calls: any[] = [];
    const service = { api: async (...args: any[]) => {
      calls.push(args);
      if (args[1].endsWith('/parameters')) return Response.json({ parameters: [{ id: 'manufacturer', name: 'Producent części', type: 'string' }] });
      if (args[2]?.method === 'PATCH') return Response.json({ id: '123' });
      return Response.json(current);
    } } as unknown as AllegroOAuth;
    assert.deepEqual(await repairAllegroOffer(service, 'owner', '123', { ...repairFields, productId: 'product-1', productCategoryId: '123', version: contentVersion(current) }), { pending: false });
    const writes = calls.filter(call => call[2]?.method === 'PATCH');
    assert.equal(writes.length, 1);
    assert.equal(writes[0][0], 'owner');
    const patch = JSON.parse(writes[0][2].body);
    assert.deepEqual(Object.keys(patch), ['productSet']);
    assert.equal(patch.productSet[0].product.id, 'product-1');
    assert.deepEqual(patch.productSet[0].product.parameters, [{ id: 'manufacturer', values: ['Producent'] }]);
    assert.equal(patch.productSet[0].safetyInformation.description, 'Informacja');
  }
});
test('repair rejects removed description and image fields before contacting Allegro', async () => {
  const service = { api: async () => { assert.fail('Unexpected provider request'); } } as unknown as AllegroOAuth;
  for (const field of ['description','images']) {
    await assert.rejects(repairAllegroOffer(service, 'owner', '123', { ...repairFields, [field]: 'new value', version: 'v1' }), /Nieprawidłowe pola/);
  }
});
test('only content fields allowed; preserve HTML, reject unsafe tags, missing images and duplicates', () => {
  assert.deepEqual(contentPatch(content), content);
  assert.throws(() => contentPatch({ ...content, productSet: [] }));
  assert.throws(() => contentPatch({ ...content, images: [] }));
  assert.throws(() => contentPatch({ ...content, images: [content.images[0], content.images[0]] }));
  assert.throws(() => contentPatch({ ...content, description: { sections: [{ items: [{ type: 'TEXT', content: '<p onclick="alert(1)">x</p>' }] }] } }));
  assert.throws(() => contentPatch({ ...content, description: { sections: [{ items: [{ type: 'IMAGE', url: 'https://other.example/x' }] }] } }));
});
test('updates use connected account, exact content patch and async operation', async () => {
  const calls: any[] = [];
  const service = { api: async (...args: any[]) => { calls.push(args); return args[2]?.method === 'PATCH' ? new Response(null, { status: 202, headers: { location: 'https://api.allegro.pl/sale/product-offers/123/operations/op-1' } }) : Response.json(content); } } as unknown as AllegroOAuth;
  const result = await manageOffers(service, 'owner', new Request('https://local/v1/admin/allegro/offers/123', { method: 'PATCH', body: JSON.stringify({ ...content, version: contentVersion(content) }) }), '123');
  assert.deepEqual(result, { pending: true, operation: 'op-1' });
  assert.equal(calls[0][0], 'owner');
  assert.deepEqual(JSON.parse(calls[1][2].body), content);
});
test('stale content is rejected before PATCH', async () => {
  let count = 0;
  const service = { api: async () => { count++; return Response.json(content); } } as unknown as AllegroOAuth;
  await assert.rejects(manageOffers(service, 'owner', new Request('https://local', { method: 'PATCH', body: JSON.stringify({ ...content, version: 'old' }) }), '123'), /zmieniły/);
  assert.equal(count, 1);
});
test('operation completion uses manual redirects and does not follow provider URLs', async () => {
  const service = { api: async (_: string, path: string, init: RequestInit) => { assert.equal(path, '/sale/product-offers/123/operations/op-1'); assert.equal(init.redirect, 'manual'); return new Response(null, { status: 303 }); } } as unknown as AllegroOAuth;
  assert.deepEqual(await manageOffers(service, 'owner', new Request('https://local'), '123', 'op-1'), { pending: false });
});
test('plain text and fenced specification become valid wrapped HTML without losing dimensions', () => {
  const raw = '✅Specyfikacja:\n```\nMateriał: metal, technorattan\nMaksymalne obciążenie: 120 kg\n```\n\n✅Wymiary:\n```less\nWysokość krzesła: 72 cm\nSzerokość krzesła: 52 cm\nGłębokość krzesła: 61 cm\n\nWysokość siedziska: 43 cm\nSzerokość siedziska: 40 cm\nGłębokość siedziska: 40 cm\n```';
  const normalized = normalizeAllegroText(raw);
  assert.match(normalized, /<h2>✅Specyfikacja:<\/h2>/);
  assert.match(normalized, /<p>Głębokość siedziska: 40 cm<\/p>/);
  assert.doesNotMatch(normalized, /```|less|<pre|<code/);
  assert.equal(normalizeAllegroText(normalized), normalized);
  const patch = contentPatch({ ...content, description: { sections: [{ items: [{ type: 'TEXT', content: raw }] }] } });
  assert.equal(patch.description.sections[0].items[0].content, normalized);
});
test('normalizes pasted HTML code, headings and escaping; rejects malformed or unsafe HTML', () => {
  assert.equal(normalizeAllegroText('<pre><code class="language-less">Materiał: metal\nWysokość: 72 cm</code></pre>'), '<p>Materiał: metal</p><p>Wysokość: 72 cm</p>');
  assert.equal(normalizeAllegroText('<H2><b>Wymiary</b></H2><p>A & B<br>2 < 3</p>'), '<h2>Wymiary</h2><p>A &amp; B</p><p>2 &lt; 3</p>');
  assert.equal(normalizeAllegroText('<p><strong>Mocne</strong> krzesło</p>'), '<p><b>Mocne</b> krzesło</p>');
  assert.throws(() => normalizeAllegroText('<p>Brak zamknięcia'));
  assert.throws(() => normalizeAllegroText('<script>alert(1)</script>'));
  assert.throws(() => normalizeAllegroText('<ul>Tekst bez li</ul>'));
  assert.throws(() => normalizeAllegroDescription({ sections: [{ items: [{ type: 'TEXT', content: '✅'.repeat(14000) }] }] }), /40 000 bajtów/);
});
test('offer listing uses 50 rows, supported status and real counters', async () => {
  const calls: string[] = [];
  const service = { api: async (_: string, path: string) => { calls.push(path); return Response.json({ offers: [], totalCount: 123 }); } } as unknown as AllegroOAuth;
  const result = await manageOffers(service, 'owner', new Request('https://local?status=ACTIVE&counts=true&offset=50'));
  assert.match(calls[0], /limit=50&offset=50&publication.status=ACTIVE/);
  assert.equal(calls.length, 6);
  assert.ok(calls.includes('/sale/offers?limit=100&offset=0&publication.status=INACTIVE'));
  assert.deepEqual(result.statusCounts, { ACTIVE: 123, ENDED: 123, ACTIVATING: 123, INACTIVE: 123, ERROR: 0 });
});
