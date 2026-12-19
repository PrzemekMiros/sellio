import test from 'node:test';
import assert from 'node:assert/strict';
import { removeAllegroOffer } from '../backend/lib/allegro-management.ts';
import type { AllegroOAuth } from '../backend/lib/allegro-oauth.ts';

for (const action of ['end', 'delete-draft'] as const) {
  for (const outcome of ['success', 'pending', 'rejected', 'timeout']) {
    test(`${action}: ${outcome}, exact target and no write retries`, async () => {
      const writes: any[] = [];
      const service = { api: async (account: string, path: string, init?: RequestInit) => {
        assert.equal(account, 'owner');
        if (!init) {
          assert.equal(path, '/sale/product-offers/123');
          return Response.json({ publication: { status: action === 'end' ? 'ACTIVE' : 'INACTIVE' } });
        }
        writes.push({ path, ...init });
        if (outcome === 'timeout') throw new Error('timeout');
        if (outcome === 'rejected') return Response.json({ errors: [{ userMessage: 'Rejected' }] }, { status: 422 });
        return new Response(null, { status: outcome === 'pending' ? 202 : 204 });
      } } as unknown as AllegroOAuth;
      const run = () => removeAllegroOffer(service, 'owner', '123', action);
      if (['rejected', 'timeout'].includes(outcome)) await assert.rejects(run, /Rejected|timeout/);
      else assert.deepEqual(await run(), { pending: outcome === 'pending' });
      assert.deepEqual(writes, [action === 'end'
        ? { path: '/sale/product-offers/123', method: 'PATCH', body: JSON.stringify({ publication: { status: 'ENDED' } }) }
        : { path: '/sale/offers/123', method: 'DELETE' }]);
    });
  }
}

test('changed statuses and previously published drafts are blocked without writes', async () => {
  for (const [action, publication] of [
    ['end', { status: 'INACTIVE' }],
    ['delete-draft', { status: 'ACTIVE' }],
    ['delete-draft', { status: 'ENDED' }],
    ['delete-draft', { status: 'INACTIVE', startedAt: '2026-01-01' }],
  ] as const) {
    const service = { api: async (_account: string, _path: string, init?: RequestInit) => {
      assert.equal(init, undefined);
      return Response.json({ publication });
    } } as unknown as AllegroOAuth;
    await assert.rejects(() => removeAllegroOffer(service, 'owner', '123', action));
  }
});

test('already ended offer succeeds without another write', async () => {
  const service = { api: async (_account: string, _path: string, init?: RequestInit) => {
    assert.equal(init, undefined);
    return Response.json({ publication: { status: 'ENDED' } });
  } } as unknown as AllegroOAuth;
  assert.deepEqual(await removeAllegroOffer(service, 'owner', '123', 'end'), { pending: false });
});
