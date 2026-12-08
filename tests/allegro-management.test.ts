import test from 'node:test';
import assert from 'node:assert/strict';
import { contentPatch, contentVersion, manageOffers } from '../netlify/lib/allegro-management.ts';
import type { AllegroOAuth } from '../netlify/lib/allegro-oauth.ts';
const content = { images: ['https://example.com/a.jpg'], description: { sections: [{ items: [{ type: 'TEXT', content: '<h2>Opis</h2><p><b>Treść</b></p>' }] }] } };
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
