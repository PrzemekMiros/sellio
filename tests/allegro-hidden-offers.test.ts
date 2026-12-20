import assert from 'node:assert/strict';
import test from 'node:test';
import { hideEndedOffer, listVisibleOffers } from '../backend/lib/allegro-hidden-offers.ts';
import type { DatabaseStore } from '../backend/lib/database-store.ts';
import type { AllegroOAuth } from '../backend/lib/allegro-oauth.ts';

function fixture(size = 105) {
  const records = new Map<string, any>();
  const rows = Array.from({ length: size }, (_, index) => ({ id: String(index + 1), name: `Oferta ${index + 1}`, external: { id: `SKU-${index + 1}` }, publication: { status: 'ENDED' } }));
  const calls: string[] = [], lists: string[] = [];
  const store = {
    setJSON: async (key: string, value: any) => { records.set(key, value); },
    get: async (key: string) => records.get(key),
    delete: async (key: string) => { records.delete(key); },
    list: async ({ prefix }: { prefix: string }) => {
      lists.push(prefix);
      return { blobs: [...records.keys()].filter(key => key.startsWith(prefix)).map(key => ({ key })) };
    },
  } as unknown as DatabaseStore;
  const service = { api: async (_account: string, path: string, init?: RequestInit) => {
    calls.push(path);
    assert.ok(!init?.method || init.method === 'GET', 'Must never write to Allegro');
    const url = new URL(path, 'https://provider.test'), query = url.searchParams;
    if (url.pathname === '/sale/offers') {
      const ids = query.getAll('offer.id'), signatures = query.getAll('external.id');
      const filtered = rows.filter(row => (!query.get('publication.status') || row.publication.status === query.get('publication.status'))
        && (!ids.length || ids.includes(row.id))
        && (!signatures.length || signatures.includes(row.external.id))
        && (!query.get('name') || row.name === query.get('name')));
      const offset = Number(query.get('offset')) || 0, limit = Number(query.get('limit')) || 50;
      return Response.json({ offers: filtered.slice(offset, offset + limit), totalCount: filtered.length });
    }
    const row = rows.find(row => path.endsWith(`/${row.id}`));
    return Response.json(row || {}, { status: row ? 200 : 404 });
  } } as unknown as AllegroOAuth;
  const list = (params = '', account = 'owner') => listVisibleOffers(store, service, account, new Request(`https://example.test/offers?counts=true&status=ENDED&${params}`));
  return { rows, records, store, service, list, calls, lists };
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
  const visible = await listVisibleOffers(f.store, f.service, 'owner', new Request('https://example.test/offers?status=ACTIVE'));
  assert.equal(visible.offers[0].id, '1');
});

test('failed persistence is reported instead of pretending the offer was removed', async () => {
  const f = fixture();
  f.store.setJSON = async () => { throw new Error('Storage unavailable'); };
  await assert.rejects(hideEndedOffer(f.store, f.service, 'owner', '1'), /Storage unavailable/);
  assert.equal((await f.list()).totalCount, 105);
});

for (const size of [1000, 10000]) {
  for (const [hidden, pending] of [[false, false], [true, false], [true, true]]) {
    test(`bounded first page: ${size} offers, hidden=${hidden}, pending=${pending}`, async () => {
      const f = fixture(size);
      if (hidden) f.records.set('allegro-hidden-ended:owner:1', { id: '1' });
      if (pending) f.records.set('allegro-pending:owner:1010101', { id: '1010101', offer: { id: '1010101' } });
      const request = new Request('https://example.test/offers?status=ENDED&limit=50');
      const result = await listVisibleOffers(f.store, f.service, 'owner', request);
      assert.equal(result.offers.length, 50);
      assert.equal(result.offers[0].id, hidden ? '2' : '1');
      assert.equal(result.totalCount, size - Number(hidden));
      assert.equal(f.lists.filter(prefix => prefix.startsWith('allegro-pending:')).length, 1);
      assert.ok(f.calls.length <= 1 + Number(hidden) + Number(pending), f.calls.join('\n'));
      console.log(JSON.stringify({ size, hidden, pending, apiReads: f.calls.length }));
      f.calls.length = 0;
      await listVisibleOffers(f.store, f.service, 'owner', request);
      assert.ok(f.calls.length <= 1 + Number(pending), 'hidden count read is cached separately');
    });
  }
}

test('hidden and queued rows share one pagination pass and do not subtract twice', async () => {
  const f = fixture(1000);
  for (const id of ['1', '50', '51', '100', '999']) f.records.set(`allegro-hidden-ended:owner:${id}`, { id });
  f.records.set('allegro-pending:owner:50', { id: '50', offer: f.rows[49] });
  const all: string[] = [];
  for (let offset = 0; offset < 1000; offset += 50) {
    const page = await listVisibleOffers(f.store, f.service, 'owner', new Request(`https://example.test/offers?status=ENDED&offset=${offset}&limit=50`));
    assert.equal(page.totalCount, 995);
    all.push(...page.offers.map((row: any) => row.id));
  }
  assert.equal(new Set(all).size, 995);
  assert.equal(all.length, 995);
  assert.deepEqual(all, f.rows.filter(row => !['1', '50', '51', '100', '999'].includes(row.id)).map(row => row.id));
  const ended = await f.list();
  assert.equal(ended.statusCounts.ENDED, 995);
  assert.equal(ended.statusCounts.ACTIVATING, 1);
});

test('a hidden offer outside the first page adjusts totals without a catalog scan', async () => {
  const f = fixture(10000);
  f.records.set('allegro-hidden-ended:owner:9999', { id: '9999' });
  const page = await listVisibleOffers(f.store, f.service, 'owner', new Request('https://example.test/offers?status=ENDED'));
  assert.equal(page.totalCount, 9999);
  assert.equal(page.offers[0].id, '1');
  assert.equal(f.calls.length, 2);
});

test('hidden counters honor phrase, exact SKU filters, missing and reactivated offers', async () => {
  const f = fixture();
  for (const id of ['1', '2', '99999']) f.records.set(`allegro-hidden-ended:owner:${id}`, { id });
  f.rows[1].publication.status = 'ACTIVE';
  assert.equal((await f.list('phrase=Oferta%201')).totalCount, 0);
  assert.equal((await f.list('external.id=SKU-1')).totalCount, 0);
  assert.equal((await f.list('external.id=SKU-3')).totalCount, 1);
  const page = await f.list();
  assert.equal(page.totalCount, 103);
  assert.equal(page.statusCounts.ENDED, 103);
  f.calls.length = 0;
  await f.list();
  assert.equal(f.calls.length, 1, 'warm badges and hidden counts do not rescan the seller catalog');
});

test('hidden count failures do not cache a false count or reveal hidden rows', async () => {
  const f = fixture();
  f.records.set('allegro-hidden-ended:owner:1', { id: '1' });
  const api = f.service.api.bind(f.service);
  f.service.api = async () => Response.json({}, { status: 503 });
  await assert.rejects(f.list());
  f.service.api = api;
  assert.equal((await f.list()).totalCount, 104);
});

test('a small search matching both title and SKU counts each offer once', async () => {
  const f = fixture();
  f.rows[0].name = 'SKU-1';
  f.records.set('allegro-hidden-ended:owner:1', { id: '1' });
  const result = await f.list('phrase=SKU-1');
  assert.equal(result.offers.length, 0);
  assert.equal(result.totalCount, 0);
  assert.equal((await f.list('phrase=1')).totalCount, 0);
});

test('many hidden IDs are batched and the reader stops after filling the page', async () => {
  const f = fixture(1000);
  for (let id = 1; id <= 250; id++) f.records.set(`allegro-hidden-ended:owner:${id}`, { id: String(id) });
  const page = await listVisibleOffers(f.store, f.service, 'owner', new Request('https://example.test/offers?status=ENDED&limit=50'));
  assert.equal(page.totalCount, 750);
  assert.deepEqual(page.offers.map((row: any) => row.id), Array.from({ length: 50 }, (_, i) => String(i + 251)));
  assert.equal(f.calls.filter(path => path.includes('offer.id=')).length, 3);
  assert.equal(f.calls.filter(path => !path.includes('offer.id=')).length, 3);
});

test('queue additions and native offers keep stable pagination in the all-status view', async () => {
  const f = fixture(105);
  f.records.set('allegro-hidden-ended:owner:1', { id: '1' });
  f.records.set('allegro-pending:owner:2', { id: '2', offer: f.rows[1] });
  const ids: string[] = [];
  for (let offset = 0; offset < 150; offset += 50) {
    const page = await listVisibleOffers(f.store, f.service, 'owner', new Request(`https://example.test/offers?offset=${offset}&limit=50`));
    assert.equal(page.totalCount, 104);
    ids.push(...page.offers.map((row: any) => row.id));
  }
  assert.deepEqual(ids, f.rows.slice(1).map(row => row.id));
  assert.equal(new Set(ids).size, ids.length);
});

test('new hidden IDs invalidate count keys and simultaneous requests share count reads', async () => {
  const f = fixture(1000);
  f.records.set('allegro-hidden-ended:owner:1', { id: '1' });
  const request = new Request('https://example.test/offers?status=ENDED');
  await Promise.all(Array.from({ length: 5 }, () => listVisibleOffers(f.store, f.service, 'owner', request)));
  assert.equal(f.calls.filter(path => path.includes('offer.id=')).length, 1);
  f.calls.length = 0;
  f.records.set('allegro-hidden-ended:owner:2', { id: '2' });
  const page = await listVisibleOffers(f.store, f.service, 'owner', request);
  assert.equal(page.totalCount, 998);
  assert.equal(page.offers[0].id, '3');
  assert.equal(f.calls.filter(path => path.includes('offer.id=')).length, 1);
});

test('hidden count cache expires and refreshes reactivated offers', async () => {
  const f = fixture();
  f.records.set('allegro-hidden-ended:owner:1', { id: '1' });
  const request = new Request('https://example.test/offers?status=ENDED');
  assert.equal((await listVisibleOffers(f.store, f.service, 'owner', request)).totalCount, 104);
  f.rows[0].publication.status = 'ACTIVE';
  const now = Date.now;
  try {
    const time = now(); Date.now = () => time + 31_000;
    assert.equal((await listVisibleOffers(f.store, f.service, 'owner', request)).totalCount, 104);
  } finally { Date.now = now; }
});

for(const variant of ['overlap','separate','hidden']){
 test('Retest / wyszukiwanie Allegro / '+variant, async()=>{
  const f=fixture(140);
  f.rows.slice(0,120).forEach(r=>r.name='lampy');
  const start=variant==='separate'?120:0;
  f.rows.slice(start,start+20).forEach(r=>r.external.id='lampy');
  if(variant==='hidden')await hideEndedOffer(f.store,f.service,'owner','1');
  const expected=variant==='separate'?140:variant==='hidden'?119:120;
  const ids:string[]=[], totals:number[]=[], sizes:number[]=[];
  for(const offset of [0,50,100]){
   const page=await listVisibleOffers(f.store,f.service,'owner',new Request('https://example.test/offers?status=ENDED&phrase=lampy&limit=50&offset='+offset));
   ids.push(...page.offers.map((r:{id:string})=>r.id));
   totals.push(page.totalCount);
   sizes.push(page.offers.length);
  }
  assert.deepEqual({totals,sizes,unique:new Set(ids).size},{totals:[expected,expected,expected],sizes:[50,50,expected-100],unique:expected});
 });
}
test('Retest / koszt dalszych stron z pustym cache',async()=>{
 for(const offset of [0,5000,9900]){
  const f=fixture(10000);
  await hideEndedOffer(f.store,f.service,'owner','1');
  f.calls.length=0;
  const page=await listVisibleOffers(f.store,f.service,'owner',new Request('https://example.test/offers?status=ENDED&limit=50&offset='+offset));
  console.log({offset,calls:f.calls.length});
  assert.equal(page.offers[0].id,String(offset+2));
 }
});

test('deep navigation reuses native pages, remains complete and keeps first-page cost bounded', async () => {
  const f=fixture(10000);
  f.records.set('allegro-hidden-ended:owner:1',{id:'1'});
  const ids:string[]=[];
  for(let offset=0;offset<10000;offset+=50) {
    f.calls.length=0;
    const page=await listVisibleOffers(f.store,f.service,'owner',new Request(`https://example.test/offers?status=ENDED&limit=50&offset=${offset}`));
    assert.equal(page.totalCount,9999);
    assert.ok(f.calls.length<=2,`offset=${offset}: ${f.calls.length} API calls`);
    ids.push(...page.offers.map((row:any)=>row.id));
    if([0,5000,9900].includes(offset)) console.log({navigationOffset:offset,calls:f.calls.length});
  }
  assert.deepEqual(ids,f.rows.slice(1).map(row=>row.id));
  f.calls.length=0;
  const page=await listVisibleOffers(f.store,f.service,'owner',new Request('https://example.test/offers?status=ENDED&limit=50&offset=9900'));
  assert.equal(page.offers[0].id,'9902');assert.equal(f.calls.length,1);
});

test('cached pagination resets when the head order or total changes and expires', async () => {
  const f=fixture(1000);
  f.records.set('allegro-hidden-ended:owner:1',{id:'1'});
  const request=new Request('https://example.test/offers?status=ENDED&limit=50&offset=500');
  const expected=()=>f.rows.filter(row=>row.id!=='1'&&row.publication.status==='ENDED').slice(500,550).map(row=>row.id);
  await listVisibleOffers(f.store,f.service,'owner',request);
  // Same count, different order. The changed head invalidates cached later pages.
  f.rows.unshift(f.rows.pop()!);
  assert.deepEqual((await listVisibleOffers(f.store,f.service,'owner',request)).offers.map((row:any)=>row.id),expected());
  f.rows[200].publication.status='ACTIVE';
  assert.deepEqual((await listVisibleOffers(f.store,f.service,'owner',request)).offers.map((row:any)=>row.id),expected());
  // A change entirely outside the head is refreshed after the short TTL.
  [f.rows[520],f.rows[521]]=[f.rows[521],f.rows[520]];
  const now=Date.now;
  try {
    const time=now();Date.now=()=>time+31_000;
    assert.deepEqual((await listVisibleOffers(f.store,f.service,'owner',request)).offers.map((row:any)=>row.id),expected());
  } finally {Date.now=now;}
});

test('search union handles multiple SKU pages, partial overlap, deep offsets and cache scope', async () => {
  const f=fixture(500);
  f.rows.slice(0,300).forEach(row=>row.name='lampy');
  f.rows.slice(200,450).forEach(row=>row.external.id='lampy');
  const ids:string[]=[];
  for(let offset=0;offset<500;offset+=50) {
    const page=await listVisibleOffers(f.store,f.service,'owner',new Request(`https://example.test/offers?status=ENDED&phrase=lampy&limit=50&offset=${offset}`));
    assert.equal(page.totalCount,450);assert.ok(page.offers.length<=50);
    ids.push(...page.offers.map((row:any)=>row.id));
  }
  assert.deepEqual(ids,f.rows.slice(0,450).map(row=>row.id));
  // Exact SKU filter excludes the signature branch, even with its cache warm.
  assert.equal((await f.list('phrase=lampy&external.id=SKU-1')).totalCount,1);
  f.calls.length=0;
  await f.list('phrase=lampy','other-owner');
  assert.ok(f.calls.some(path=>path.includes('external.id=lampy')),'seller scopes must not share search entries');
});

test('a hidden ID that does not match the query does not force scanning from offset zero',async()=>{
  const f=fixture(10000);
  f.records.set('allegro-hidden-ended:owner:missing',{id:'missing'});
  const page=await listVisibleOffers(f.store,f.service,'owner',new Request('https://example.test/offers?status=ENDED&limit=50&offset=9900'));
  assert.equal(page.offers[0].id,'9901');assert.equal(f.calls.length,2);
});
