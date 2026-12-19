import assert from 'node:assert/strict';
import { runOperation } from '../backend/lib/operation-jobs.ts';
import { contentVersion } from '../backend/lib/allegro-management.ts';

// Uses a disposable real PostgreSQL database; only provider HTTP is simulated.
export async function testOperations(sql, user, otherUser) {
  const literal = value => `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`;
  const rpc = (name, args) => sql(`select ${name}(${Object.entries(args).map(([key, value]) => `${key}=>${value === null ? 'null' : typeof value === 'object' ? literal(value) : typeof value === 'number' ? value : `'${String(value).replaceAll("'", "''")}'`}`).join(',')});`);
  const enqueue = (kind, target, key, input) => JSON.parse(rpc('enqueue_operation', { p_user: user, p_owner: user, p_kind: kind, p_target: target, p_operation: key, p_input: input, p_seller: '123' }));
  const claim = () => JSON.parse(sql("select row_to_json(j) from claim_job(array['allegro.offer.publish','allegro.offer.sync','catalog.sync']) j; ") || 'null');
  const read = id => JSON.parse(sql(`select row_to_json(j) from jobs j where id='${id}';`));
  const savedFetch = globalThis.fetch;
  const savedEnv = { SUPABASE_URL: process.env.SUPABASE_URL, SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY };
  process.env.SUPABASE_URL = 'https://queue.test'; process.env.SUPABASE_SECRET_KEY = 'sb_secret_fixture';
  let catalogPages = [];
  let catalogCategories = [];
  globalThis.fetch = async (url, init = {}) => {
    const parsed = new URL(url);
    if (parsed.hostname === 'catalog.test') {
      assert.equal(new Headers(init.headers).get('X-Sellio-Catalog-Token'), 'private-token');
      const page = Number(parsed.searchParams.get('page')); catalogPages.push(page);
      catalogCategories = parsed.searchParams.getAll('category_ids[]');
      return Response.json([{ id: String(page), name: `Product ${page}` }], { headers: { 'x-wp-totalpages': '2' } });
    }
    if (parsed.pathname.endsWith('/job_inputs')) {
      const id = parsed.searchParams.get('job_id').slice(3);
      return Response.json([{ input: JSON.parse(sql(`select input from job_inputs where job_id='${id}';`)) }]);
    }
    const name = parsed.pathname.split('/').at(-1);
    const result = rpc(name, JSON.parse(init.body));
    if (name === 'operation_job_guard') return Response.json(true);
    return result ? new Response(result, { headers: { 'content-type': 'application/json' } }) : new Response(null, { status: 204 });
  };
  try {
    const publicationKey = `allegro-publication:${user}:fixture:1`;
    const body = { name: 'Fixture', external: { id: 'sku' }, publication: { status: 'ACTIVE' } };
    const input = { publicationKey, productId: '1', previousPublication: null, body };
    const job = enqueue('allegro.offer.publish', publicationKey, 'publish-1', input);
    assert.equal(enqueue('allegro.offer.publish', publicationKey, 'double-click', input).id, job.id);
    assert.throws(() => rpc('enqueue_operation', { p_user: otherUser, p_owner: user, p_kind: 'catalog.sync', p_target: 'foreign', p_operation: 'foreign', p_input: {} }));
    assert.throws(() => sql('set role authenticated; select * from job_inputs;'));
    assert.equal(JSON.stringify(read(job.id).payload).includes('Fixture'), false);
    let writes = 0;
    const provider = { status: async () => ({ connected: true, account: { id: '123' } }), api: async (_account, path, init = {}) => {
      if (init.method === 'POST') { writes++; throw new Error('Connection lost after provider accepted write'); }
      assert.equal(path, '/sale/product-offers/555'); return Response.json({ ...body, id: '555' });
    } };
    await runOperation(claim(), () => {}, provider);
    assert.equal(read(job.id).status, 'unknown'); assert.equal(writes, 1);
    assert.equal(rpc('retry_job', { p_id: job.id, p_user: user }), 'f');
    assert.equal(rpc('reconcile_operation', { p_id: job.id, p_user: otherUser, p_offer: '555' }), 'f');
    assert.equal(rpc('reconcile_operation', { p_id: job.id, p_user: user, p_offer: '555' }), 't');
    await runOperation(claim(), () => {}, provider);
    assert.equal(read(job.id).status, 'succeeded'); assert.equal(writes, 1, 'reconciliation must never POST again');
    assert.equal(JSON.parse(sql(`select payload from app_records where record_key='${publicationKey}';`)).offerId, '555');

    const remote = { name: 'Old name', publication: { status: 'ACTIVE' } };
    const sync = enqueue('allegro.offer.sync', 'offer:666', 'sync-1', { offerId: '666', version: contentVersion(remote), body: { name: 'New name' } });
    const interrupted = claim();
    rpc('operation_checkpoint', { p_id: interrupted.id, p_token: interrupted.lease_token, p_checkpoint: { sent: true } });
    sql(`update jobs set lease_until=now()-interval '1 second' where id='${sync.id}';`);
    assert.equal(claim(), null); assert.equal(read(sync.id).status, 'unknown', 'expired dispatched work is not replayed');
    assert.throws(() => rpc('operation_checkpoint', { p_id: sync.id, p_token: interrupted.lease_token, p_checkpoint: {} }));
    rpc('reconcile_operation', { p_id: sync.id, p_user: user });
    await runOperation(claim(), () => {}, { ...provider, api: async (_account, _path, init = {}) => { assert.equal(init.method, undefined); return Response.json({ name: 'New name' }); } });
    assert.equal(read(sync.id).status, 'succeeded');

    const pending = enqueue('allegro.offer.sync', 'offer:888', 'sync-pending', { offerId: '888', version: contentVersion(remote), body: { images: ['https://source.test/image.jpg'] } });
    let patched = 0, polls = 0;
    const asyncProvider = { ...provider, api: async (_account, path, init = {}) => {
      if (init.method === 'PATCH') { patched++; return new Response(null, { status: 202, headers: { location: 'https://api.allegro.pl/sale/product-offers/888/operations/op-1' } }); }
      if (path.endsWith('/operations/op-1')) return ++polls === 1 ? Response.json({}, { status: 202 }) : new Response(null, { status: 303 });
      return Response.json(patched ? { id: '888', images: ['https://allegro.test/normalized.jpg'] } : remote);
    } };
    await runOperation(claim(), () => {}, asyncProvider);
    assert.equal(read(pending.id).status, 'retry_wait'); assert.equal(read(pending.id).retry_safe, false);
    sql(`update jobs set next_attempt_at=now() where id='${pending.id}';`);
    await runOperation(claim(), () => {}, asyncProvider);
    assert.equal(read(pending.id).status, 'succeeded'); assert.equal(patched, 1, 'polling resumes without PATCH');

    const stale = enqueue('allegro.offer.sync', 'offer:889', 'sync-stale', { offerId: '889', version: contentVersion(remote), body: { name: 'New name' } });
    await runOperation(claim(), () => {}, { ...provider, api: async (_account, _path, init = {}) => {
      assert.equal(init.method, undefined); return Response.json({ name: 'Changed by another operator' });
    } });
    assert.equal(read(stale.id).status, 'failed');

    const limited = enqueue('allegro.offer.sync', 'offer:777', 'sync-limit', { offerId: '777', version: contentVersion(remote), body: { name: 'New name' } });
    await runOperation(claim(), () => {}, { ...provider, api: async (_account, _path, init = {}) => init.method === 'PATCH' ? Response.json({}, { status: 429, headers: { 'retry-after': '7200' } }) : Response.json(remote) });
    assert.equal(read(limited.id).status, 'retry_wait'); assert.equal(read(limited.id).retry_safe, true);
    assert.ok(Date.parse(read(limited.id).next_attempt_at) > Date.now() + 7190_000);

    sql(`select write_app_record('sellio-connector','store:fixture','{"owner_id":"${user}","metadata":{}}');
      select write_app_record('sellio-connector','product:fixture:stale','{"id":"stale"}');`);
    const catalog = enqueue('catalog.sync', 'catalog:fixture', 'catalog-1', { storeId: 'fixture', platform: 'woocommerce', catalogToken: 'private-token', catalogUrl: 'https://catalog.test/products', categoryIds: [], scope: '*', incremental: false, startedAt: new Date().toISOString() });
    await runOperation(claim(), () => {}, provider);
    assert.equal(read(catalog.id).status, 'retry_wait');
    assert.equal(sql("select count(*) from app_records where record_key='product:fixture:stale';"), '1', 'partial snapshot must not delete existing products');
    await runOperation(claim(), () => {}, provider);
    assert.deepEqual(catalogPages, [1, 2], 'resume reads only the next uncommitted page');
    assert.equal(read(catalog.id).status, 'succeeded'); assert.equal(read(catalog.id).progress, 2);
    assert.equal(sql("select count(*) from app_records where record_key='product:fixture:stale';"), '0');
    assert.equal(read(catalog.id).result.removed, 1);

    sql("select write_app_record('sellio-connector','product:fixture:outside','{\"id\":\"outside\"}');");
    const filtered = enqueue('catalog.sync', 'catalog:fixture', 'catalog-filtered', { storeId: 'fixture', platform: 'prestashop', catalogToken: 'private-token', catalogUrl: 'https://catalog.test/products', categoryIds: ['3', '7'], scope: '3,7', incremental: false, startedAt: new Date().toISOString() });
    await runOperation(claim(), () => {}, provider); await runOperation(claim(), () => {}, provider);
    assert.deepEqual(catalogCategories, ['3', '7']); assert.equal(read(filtered.id).status, 'succeeded');
    assert.equal(sql("select count(*) from app_records where record_key='product:fixture:outside';"), '1');

    const rejectedKey = `allegro-publication:${user}:fixture:rejected`;
    const rejectedInput = { ...input, publicationKey: rejectedKey };
    const rejected = enqueue('allegro.offer.publish', rejectedKey, 'reject-1', rejectedInput);
    await runOperation(claim(), () => {}, { ...provider, api: async () => Response.json({}, { status: 422 }) });
    assert.equal(read(rejected.id).status, 'failed'); assert.equal(read(rejected.id).retry_safe, true);
    const marker = JSON.parse(sql(`select payload from app_records where record_key='${rejectedKey}';`));
    const corrected = enqueue('allegro.offer.publish', rejectedKey, 'correct-1', { ...rejectedInput, expectedPublication: marker, body: { ...body, name: 'Corrected' } });
    assert.equal(read(corrected.id).status, 'queued');
    assert.equal(rpc('retry_job', { p_id: rejected.id, p_user: user }), 'f', 'superseded snapshot must never publish later');
    console.log('Operation jobs: real PostgreSQL enqueue, fencing, uncertain writes, read-only reconciliation, rate limits and catalog resume passed.');
  } finally {
    globalThis.fetch = savedFetch;
    for (const [key, value] of Object.entries(savedEnv)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
}
