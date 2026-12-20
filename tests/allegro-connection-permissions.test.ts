import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';

mock.module('../backend/lib/app-store.ts', { namedExports: { getStore: () => ({}) } });
const { AllegroOAuth } = await import('../backend/lib/allegro-oauth.ts');
const { default: handler } = await import('../backend/handlers/admin.mts');
let actor = 'member';
let role = 'member';
let mutations: string[];
beforeEach(() => {
  actor = 'member'; role = 'member'; mutations = [];
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key';
  process.env.PUBLIC_SUPABASE_URL = 'https://database.example.invalid';
  process.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'test-publishable-key';
  mock.method(globalThis, 'fetch', async (input: string | URL) => {
    const url = new URL(input);
    if (url.pathname === '/auth/v1/user') return Response.json({ id: actor });
    if (url.pathname === '/rest/v1/organization_members') return Response.json(url.searchParams.has('user_id')
      ? [{ organization_id: 'team', role: actor === 'owner' ? 'owner' : role }]
      : [{ user_id: 'owner', role: 'owner' }, { user_id: 'member', role }]);
    throw new Error('Unexpected network request');
  });
  mock.method(AllegroOAuth.prototype, 'status', async (id: string) => ({ connected: id === 'owner', account: id === 'owner' ? { id: 'seller', login: 'Test' } : null }));
  mock.method(AllegroOAuth.prototype, 'start', async (id: string) => { mutations.push(`start:${id}`); return { url: 'https://allegro.pl/auth/oauth/authorize', cookie: 'test-cookie' }; });
  mock.method(AllegroOAuth.prototype, 'disconnect', async (id: string) => { mutations.push(`disconnect:${id}`); return { disconnected: true }; });
});
afterEach(() => mock.restoreAll());

for (const [path, method, operation] of [['connection', 'DELETE', 'disconnect'], ['connect', 'POST', 'start']]) {
  for (const memberRole of ['member', 'admin']) test(`${memberRole} cannot ${operation} another user's shared Allegro connection`, async () => {
    role = memberRole;
    const result = await handler(new Request(`https://sellnexo.pl/v1/admin/allegro/${path}`, { method, headers: { authorization: 'Bearer fixture' } }));
    assert.equal(result.status, 403);
    assert.deepEqual(mutations, []);
    assert.equal(result.headers.get('set-cookie'), null);
  });
  test(`connection owner can ${operation} their Allegro connection`, async () => {
    actor = 'owner';
    const result = await handler(new Request(`https://sellnexo.pl/v1/admin/allegro/${path}`, { method, headers: { authorization: 'Bearer fixture' } }));
    assert.equal(result.status, 200);
    assert.deepEqual(mutations, [`${operation}:owner`]);
  });
}
test('teammates retain read access to the shared connection status', async () => {
  const result = await handler(new Request('https://sellnexo.pl/v1/admin/allegro/status', { headers: { authorization: 'Bearer fixture' } }));
  assert.equal(result.status, 200);
  assert.equal((await result.json()).account.id, 'seller');
  assert.deepEqual(mutations, []);
});
