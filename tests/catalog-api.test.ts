import { test, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
const calls: Array<{path:string; body:any}> = [];
let legacyMatches = true;
mock.module('../backend/lib/app-store.ts', { namedExports: { getStore: () => ({
  get: async (key: string) => key === 'store:owned' ? { owner_id:'user', metadata:{} } : { owner_id:'other', metadata:{} },
}) } });
mock.module('../backend/lib/database-store.ts', { namedExports: { databaseRequest: async (path:string, init:RequestInit) => {
  const query = new URL(path, 'https://db.example.invalid');
  if (query.pathname === '/organization_members') {
    if (query.searchParams.get('user_id') === 'eq.user') return Response.json([{organization_id:'org',role:'owner'}]);
    if (query.searchParams.get('organization_id') === 'eq.org') return Response.json([{user_id:'user',role:'owner'}]);
    return Response.json([]);
  }
  if (query.pathname === '/stores') {
    return Response.json(query.searchParams.get('organization_id') === 'eq.org' && query.searchParams.get('external_id') === 'eq.owned' ? [{id:'owned'}] : []);
  }
  calls.push({path,body:JSON.parse(String(init.body))});
  if (path === 'rpc/catalog_matches') return Response.json(legacyMatches);
  return Response.json(path.endsWith('catalog_page') ? {products:[],total:120,facets:{}} : {product:{id:'1',description:'Full'}});
} } });
process.env.PUBLIC_SUPABASE_URL = 'https://db.example.invalid';
process.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'test';
const {default:handler} = await import('../backend/handlers/admin.mts');
beforeEach(() => {
  calls.length=0;
  mock.method(globalThis,'fetch',async (url:string|URL) => Response.json(String(url).includes('/auth/v1/user') ? {id:'user'} : []));
});
const request = (path:string) => handler(new Request('https://example.invalid'+path,{headers:{Authorization:'Bearer test'}}));
test('one RPC receives validated global pagination and filters',async () => {
  const params=new URLSearchParams({stores:JSON.stringify(['owned']),offset:'50',limit:'50',search:'sku',sort:'price',direction:'desc',filters:JSON.stringify({price_min:5})});
  const response=await request('/v1/admin/catalog/products?'+params);
  assert.equal(response.status,200); assert.equal(calls.length,1);
  assert.equal(calls[0].body.p_offset,50); assert.equal(calls[0].body.p_desc,true);
  assert.deepEqual(calls[0].body.p_filters,{price_min:5});
});
test('issue filters reject a legacy matcher and recover after the migration', async () => {
  const filters = { issue: 'weight', sku: 'ABC' };
  const path = '/v1/admin/catalog/products?' + new URLSearchParams({ stores: '["owned"]', filters: JSON.stringify(filters) });
  const unavailable = await request(path);
  assert.equal(unavailable.status, 503);
  assert.match((await unavailable.json()).error, /catalog_quality/);
  assert.deepEqual(calls.slice(), [{ path: 'rpc/catalog_matches', body: { p: { sku: 'present' }, f: { issue: 'sku' } } }]);
  legacyMatches = false;
  assert.equal((await request(path)).status, 200);
  assert.equal((await request(path + '&offset=50')).status, 200);
  assert.deepEqual(calls.slice(1).map(call => call.path), ['rpc/catalog_matches', 'rpc/catalog_page', 'rpc/catalog_page']);
  assert.deepEqual(calls.at(-1)?.body.p_filters, filters);
});
test('denies foreign stores before database query',async () => {
  const response=await request('/v1/admin/catalog/products?'+new URLSearchParams({stores:JSON.stringify(['owned','foreign'])}));
  assert.equal(response.status,403); assert.equal(calls.length,0);
});
test('rejects invalid pagination and malformed filters',async () => {
  const invalidCases: Record<string, string>[] = [{limit:'2000'}, {offset:'-1'}, {filters:'[]'}, {filters:'broken'}];
  for (const extra of invalidCases) {
    const response=await request('/v1/admin/catalog/products?'+new URLSearchParams({stores:JSON.stringify(['owned']),...extra}));
    assert.equal(response.status,400);
  }
  assert.equal(calls.length,0);
});
test('details use one scoped RPC and reject foreign store',async () => {
  assert.equal((await request('/v1/admin/wordpress/stores/owned/products/1')).status,200);
  assert.equal(calls.length,1); assert.deepEqual(calls[0].body,{p_store:'owned',p_id:'1'});
  assert.equal((await request('/v1/admin/wordpress/stores/foreign/products/1')).status,404);
  assert.equal(calls.length,1);
});
