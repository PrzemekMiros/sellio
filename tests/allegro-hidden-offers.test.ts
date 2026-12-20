import assert from 'node:assert/strict';
import test from 'node:test';
import { hideEndedOffer, listVisibleOffers } from '../backend/lib/allegro-hidden-offers.ts';
import type { DatabaseStore } from '../backend/lib/database-store.ts';
import type { AllegroOAuth } from '../backend/lib/allegro-oauth.ts';

function fixture() {
  const records = new Map<string, any>();
  const rows = Array.from({ length: 105 }, (_, index) => ({ id: String(index + 1), name: `Oferta ${index + 1}`, publication: { status: 'ENDED' } }));
  const store = {
    setJSON: async (key: string, value: any) => { records.set(key, value); },
    list: async ({ prefix }: { prefix: string }) => ({ blobs: [...records.keys()].filter(key => key.startsWith(prefix)).map(key => ({ key })) }),
  } as unknown as DatabaseStore;
  const service = { api: async (_account: string, path: string, init?: RequestInit) => {
    assert.ok(!init?.method || init.method === 'GET', 'Must never write to Allegro');
    const row = rows.find(row => path.endsWith(`/${row.id}`));
    return Response.json(row || {}, { status: row ? 200 : 404 });
  } } as unknown as AllegroOAuth;
  const load = async (_store: DatabaseStore, _service: AllegroOAuth, _account: string, request: Request) => {
    const query = new URL(request.url).searchParams;
    const filtered = rows.filter(row => (!query.get('status') || row.publication.status === query.get('status')) && (!query.get('phrase') || row.name === query.get('phrase')));
    const offset = Number(query.get('offset')) || 0, limit = Number(query.get('limit')) || 50;
    return { offers: filtered.slice(offset, offset + limit), totalCount: filtered.length,
      ...(query.get('counts') === 'true' ? { statusCounts: { ENDED: rows.filter(row => row.publication.status === 'ENDED').length } } : {}) };
  };
  const list = (params = '', account = 'owner') => listVisibleOffers(store, service, account, new Request(`https://example.test/offers?counts=true&status=ENDED&${params}`), load);
  return { rows, records, store, service, list };
}

test('ended removal persists, is idempotent and only affects the owning account', async () => {
  const f = fixture();
  await hideEndedOffer(f.store, f.service, 'owner', '1');
  await hideEndedOffer(f.store, f.service, 'owner', '1');
  assert.equal(f.records.size, 1);
  const result = await f.list();
  assert.equal(result.totalCount, 104);
  assert.equal(result.statusCounts?.ENDED, 104);
  assert.equal(result.offers[0].id, '2');
  assert.equal(result.offers.length, 50);
  assert.equal((await f.list('', 'other-owner')).totalCount, 105);
  assert.equal((await f.list()).totalCount, 104);
});

test('filtering before pagination keeps pages full and counts independent of the search', async () => {
  const f = fixture();
  for (const id of ['1', '50', '101']) await hideEndedOffer(f.store, f.service, 'owner', id);
  const first = await f.list('limit=100');
  const second = await f.list('offset=100&limit=100');
  assert.equal(first.offers.length, 100);
  assert.deepEqual(second.offers.map((row: any) => row.id), ['104', '105']);
  const search = await f.list('phrase=Oferta%201');
  assert.equal(search.totalCount, 0);
  assert.equal(search.statusCounts?.ENDED, 102);
});

test('active or missing offers cannot be removed; reactivated offers are visible', async () => {
  const f = fixture();
  await hideEndedOffer(f.store, f.service, 'owner', '1');
  f.rows[0].publication.status = 'ACTIVE';
  await assert.rejects(hideEndedOffer(f.store, f.service, 'owner', '1'), { status: 409 });
  await assert.rejects(hideEndedOffer(f.store, f.service, 'owner', '999'), { status: 404 });
  const all = await f.list();
  assert.equal(all.statusCounts?.ENDED, 104);
  const visible = await listVisibleOffers(f.store, f.service, 'owner', new Request('https://example.test/offers?status=ACTIVE'), async () => ({ offers: [f.rows[0]], totalCount: 1 }));
  assert.equal(visible.offers[0].id, '1');
});

test('failed persistence is reported instead of pretending the offer was removed', async () => {
  const f = fixture();
  f.store.setJSON = async () => { throw new Error('Storage unavailable'); };
  await assert.rejects(hideEndedOffer(f.store, f.service, 'owner', '1'), /Storage unavailable/);
  assert.equal((await f.list()).totalCount, 105);
});
