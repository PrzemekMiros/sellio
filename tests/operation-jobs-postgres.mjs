import { createHash } from 'node:crypto';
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
  let catalogMode = 'valid';
  let catalogPages = [];
  let catalogCategories = [];
  globalThis.fetch = async (url, init = {}) => {
    const parsed = new URL(url);
    if (parsed.hostname === 'catalog.test') {
      assert.equal(new Headers(init.headers).get('X-Sellio-Catalog-Token'), 'private-token');
      const page = Number(parsed.searchParams.get('page')); catalogPages.push(page);
      catalogCategories = parsed.searchParams.getAll('category_ids[]');
      if (catalogMode === 'missing') return Response.json([{ id: 'bad' }]);
      if (catalogMode === 'variants') return Response.json([
        { id: '42', type: 'variable', combination_ids: ['7', '8'] },
        { id: '42:7', product_id: '42', variation_id: '7', type: 'variation' },
        { id: '42:8', product_id: '42', variation_id: '8', type: 'variation' },
      ], { headers: { 'x-wp-totalpages': '1', 'x-wp-total': '1' } });
      if (catalogMode === '101') return Response.json([{ id: '10001' }], { headers: { 'x-wp-totalpages': '101', 'x-wp-total': '10001' } });
      if (catalogMode === 'empty') return Response.json([], { headers: { 'x-wp-totalpages': '0', 'x-wp-total': '0' } });
      if (catalogMode === 'truncated') return Response.json([], { headers: { 'x-wp-totalpages': '2', 'x-wp-total': '101' } });
      return Response.json(Array.from({length: page === 1 ? 100 : 1}, (_,i) => ({ id: String((page-1)*100+i+1), name: `Product ${page}-${i}`, type: 'simple', combination_ids: [] })), { headers: { 'x-wp-totalpages': '2', 'x-wp-total': '101' } });
    }
    if (parsed.pathname.endsWith('/integration_product_sync')) return Response.json([{ enabled: catalogMode !== 'disabled' }]);
    if (parsed.pathname.endsWith('/app_records')) {
      const key = parsed.searchParams.get('record_key').slice(3);
      return Response.json(JSON.parse(sql(`select coalesce(json_agg(t),'[]') from (select payload,version from app_records where record_key='${key}') t;`)));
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
    let uploads = 0;
    let patched = 0, polls = 0;
    const asyncProvider = { ...provider, api: async (_account, path, init = {}) => {
      if (path === '/sale/images') { uploads++; return Response.json({ location: 'https://a.allegroimg.com/uploaded.jpg' }, { status: 201 }); }
      if (init.method === 'PATCH') { assert.deepEqual(JSON.parse(init.body).images, ['https://a.allegroimg.com/uploaded.jpg']); patched++; return new Response(null, { status: 202, headers: { location: 'https://api.allegro.pl/sale/product-offers/888/operations/op-1' } }); }
      if (path.endsWith('/operations/op-1')) return ++polls === 1 ? Response.json({}, { status: 202 }) : new Response(null, { status: 303 });
      return Response.json(patched ? { id: '888', images: [{ url: 'https://a.allegroimg.com/uploaded.jpg' }] } : remote);
    } };
    await runOperation(claim(), () => {}, asyncProvider);
    assert.equal(read(pending.id).status, 'retry_wait'); assert.equal(read(pending.id).retry_safe, false);
    sql(`update jobs set next_attempt_at=now() where id='${pending.id}';`);
    await runOperation(claim(), () => {}, asyncProvider);
    assert.equal(read(pending.id).status, 'succeeded'); assert.equal(patched, 1, 'polling resumes without PATCH');
    assert.equal(uploads, 1, 'polling reuses the saved upload');

    // A completed provider operation does not prove that a different gallery is correct.
    const gallery = enqueue('allegro.offer.sync', 'offer:887', 'sync-unconfirmed-gallery', { offerId: '887', version: contentVersion(remote), body: { images: ['https://source.test/image.jpg'] } });
    let galleryWrites = 0;
    const staleGalleryProvider = { ...provider, api: async (_account, path, init = {}) => {
      if (path === '/sale/images') return Response.json({ location: 'https://a.allegroimg.com/uploaded.jpg' }, { status: 201 });
      if (init.method === 'PATCH') { galleryWrites++; return new Response(null, { status: 202, headers: { location: '/sale/product-offers/887/operations/gallery' } }); }
      if (path.endsWith('/operations/gallery')) return new Response(null, { status: 303 });
      return Response.json(galleryWrites ? { id: '887', images: ['https://allegro.test/normalized.jpg'] } : remote);
    } };
    await runOperation(claim(), () => {}, staleGalleryProvider);
    assert.equal(read(gallery.id).status, 'retry_wait');
    assert.equal(read(gallery.id).retry_safe, false);
    sql(`update jobs set next_attempt_at=now(), attempts=max_attempts-1 where id='${gallery.id}';`);
    await runOperation(claim(), () => {}, staleGalleryProvider);
    assert.equal(read(gallery.id).status, 'unknown', 'unproven image mapping must not succeed after the read budget');
    assert.equal(galleryWrites, 1, 'gallery verification must never repeat PATCH');

    const stale = enqueue('allegro.offer.sync', 'offer:889', 'sync-stale', { offerId: '889', version: contentVersion(remote), body: { name: 'New name' } });
    await runOperation(claim(), () => {}, { ...provider, api: async (_account, _path, init = {}) => {
      assert.equal(init.method, undefined); return Response.json({ name: 'Changed by another operator' });
    } });
    assert.equal(read(stale.id).status, 'failed');

    const limited = enqueue('allegro.offer.sync', 'offer:777', 'sync-limit', { offerId: '777', version: contentVersion(remote), body: { name: 'New name' } });
    await runOperation(claim(), () => {}, { ...provider, api: async (_account, _path, init = {}) => init.method === 'PATCH' ? Response.json({}, { status: 429, headers: { 'retry-after': '7200' } }) : Response.json(remote) });
    assert.equal(read(limited.id).status, 'retry_wait'); assert.equal(read(limited.id).retry_safe, true);
    assert.ok(Date.parse(read(limited.id).next_attempt_at) > Date.now() + 7190_000);

    sql(`insert into stores(id,external_id,provider,organization_id) select gen_random_uuid(),'fixture','woocommerce',organization_id from organization_members where user_id='${user}';
      select write_app_record('sellio-connector','store:fixture','{"owner_id":"${user}","metadata":{"catalog_token":"private-token"}}');
      select write_app_record('sellio-connector','product:fixture:stale','{"id":"stale"}');`);
    const catalog = enqueue('catalog.sync', 'catalog:fixture', 'catalog-1', { storeId: 'fixture', platform: 'woocommerce', credentialVersion: createHash('sha256').update('private-token').digest('hex'), catalogUrl: 'https://catalog.test/products', categoryIds: [], scope: '*', incremental: false, startedAt: new Date().toISOString() });
    await runOperation(claim(), () => {}, provider);
    assert.equal(read(catalog.id).status, 'retry_wait');
    assert.equal(sql("select count(*) from app_records where record_key='product:fixture:1';"), '0', 'staging must not publish partial products');
    assert.equal(sql("select count(*) from app_records where record_key='product:fixture:stale';"), '1', 'partial snapshot must not delete existing products');
    await runOperation(claim(), () => {}, provider);
    assert.deepEqual(catalogPages, [1, 2], 'resume reads only the next uncommitted page');
    assert.equal(read(catalog.id).status, 'succeeded'); assert.equal(read(catalog.id).progress, 101);
    assert.equal(sql("select count(*) from app_records where record_key='product:fixture:stale';"), '0');
    assert.equal(read(catalog.id).result.removed, 1);

    const stopped = enqueue('catalog.sync', 'catalog:fixture', 'catalog-disabled-midway', { storeId: 'fixture', platform: 'woocommerce', credentialVersion: createHash('sha256').update('private-token').digest('hex'), catalogUrl: 'https://catalog.test/products', categoryIds: [], scope: '*', incremental: false, startedAt: new Date().toISOString() });
    await runOperation(claim(), () => {}, provider);
    const readsBeforeStop = catalogPages.length;
    catalogMode = 'disabled';
    await runOperation(claim(), () => {}, provider);
    assert.equal(read(stopped.id).status, 'failed');
    assert.equal(read(stopped.id).error_code, 'product_sync_disabled');
    assert.equal(catalogPages.length, readsBeforeStop, 'disabled import never fetches the next page');
    assert.equal(sql("select count(*) from app_records where record_key like 'product:fixture:%';"), '101', 'existing complete catalog is preserved');
    const blockedOffer = enqueue('allegro.offer.sync', 'offer:999', 'disabled-offer', { offerId: '999', body: { name: 'Blocked' } });
    await runOperation(claim(), () => {}, { ...provider, api: async () => { throw new Error('disabled offer must not reach provider'); } });
    assert.equal(read(blockedOffer.id).status, 'failed');
    assert.equal(read(blockedOffer.id).error_code, 'product_sync_disabled');
    catalogMode = 'valid';

    sql("select write_app_record('sellio-connector','product:fixture:outside','{\"id\":\"outside\"}');");
    const filtered = enqueue('catalog.sync', 'catalog:fixture', 'catalog-filtered', { storeId: 'fixture', platform: 'prestashop', credentialVersion: createHash('sha256').update('private-token').digest('hex'), catalogUrl: 'https://catalog.test/products', categoryIds: ['3', '7'], scope: '3,7', incremental: false, startedAt: new Date().toISOString() });
    await runOperation(claim(), () => {}, provider); await runOperation(claim(), () => {}, provider);
    assert.deepEqual(catalogCategories, ['3', '7']); assert.equal(read(filtered.id).status, 'succeeded');
    assert.equal(sql("select count(*) from app_records where record_key='product:fixture:outside';"), '1');

    for (const mode of ['missing', 'truncated']) {
      catalogMode = mode;
      const failed = enqueue('catalog.sync', 'catalog:fixture', `catalog-${mode}`, { storeId: 'fixture', platform: 'woocommerce', credentialVersion: createHash('sha256').update('private-token').digest('hex'), catalogUrl: 'https://catalog.test/products', categoryIds: [], scope: '*', incremental: false, startedAt: new Date().toISOString() });
      await runOperation(claim(), () => {}, provider);
      assert.equal(read(failed.id).status, 'failed');
      assert.equal(sql("select count(*) from app_records where record_key like 'product:fixture:%';"), '102', 'invalid snapshot leaves live catalog intact');
    }
    catalogMode = 'empty';
    const empty = enqueue('catalog.sync', 'catalog:fixture', 'catalog-empty', { storeId: 'fixture', platform: 'woocommerce', credentialVersion: createHash('sha256').update('private-token').digest('hex'), catalogUrl: 'https://catalog.test/products', categoryIds: [], scope: '*', incremental: false, startedAt: new Date().toISOString() });
    await runOperation(claim(), () => {}, provider);
    assert.equal(read(empty.id).status, 'succeeded');
    assert.equal(sql("select count(*) from app_records where record_key like 'product:fixture:%';"), '0', 'verified zero is a complete snapshot');
    catalogMode = 'variants';
    const variantsInput = { storeId: 'fixture', platform: 'prestashop', credentialVersion: createHash('sha256').update('private-token').digest('hex'), catalogUrl: 'https://catalog.test/products', categoryIds: [], scope: '*', incremental: false, startedAt: new Date().toISOString() };
    const variants = enqueue('catalog.sync', 'catalog:fixture', 'catalog-variants', variantsInput);
    await runOperation(claim(), () => {}, provider);
    assert.equal(read(variants.id).status, 'succeeded'); assert.equal(read(variants.id).progress, 3);
    const incremental = async key => {
      const job = enqueue('catalog.sync', 'catalog:fixture', key, { ...variantsInput, incremental: true });
      await runOperation(claim(), () => {}, provider);
      const completed = read(job.id);
      assert.equal(completed.status, 'succeeded');
      assert.equal(completed.result.mode, 'incremental');
      assert.equal(completed.result.removed, 0);
      return completed.result.imported;
    };
    const parentTime = () => sql("select payload->>'imported_at' from app_records where record_key='product:fixture:42'");
    const originalTime = parentTime();
    assert.equal(await incremental('unchanged'), 0);
    sql("update app_records set payload=payload || '{\"stock_quantity\":5}'::jsonb where record_key='product:fixture:42:7'; delete from app_records where record_key='product:fixture:42:8'; select write_app_record('sellio-connector','product:fixture:other','{}'::jsonb);");
    assert.equal(await incremental('changed'), 2);
    assert.equal(parentTime(), originalTime);
    assert.equal(sql("select count(*) from app_records where record_key like 'product:fixture:%'"), '4');
    assert.equal(await incremental('unchanged-again'), 0);
    catalogMode = '101';
    const large = enqueue('catalog.sync', 'catalog:fixture', 'catalog-101', { ...variantsInput, platform: 'woocommerce' });
    sql(`insert into catalog_import_items(job_id,product_id,payload) select '${large.id}',n::text,jsonb_build_object('id',n::text) from generate_series(1,10000) n;
      update jobs set checkpoint=jsonb_build_object('page',101,'pages',101,'total',10001,'imported',10000,'seen',(select jsonb_agg(n::text) from generate_series(1,10000) n),'parents',(select jsonb_agg(n::text) from generate_series(1,10000) n)) where id='${large.id}';`);
    await runOperation(claim(), () => {}, provider);
    assert.equal(catalogPages.at(-1), 101); assert.equal(read(large.id).status, 'succeeded');
    assert.equal(sql("select count(*) from app_records where record_key like 'product:fixture:%';"), '10001');
    let amount = '80.00', priceWrites = 0;
    for (const [index, desired] of ['100.00', '80.00', '100.00'].entries()) {
      const before = { sellingMode: { price: { amount, currency: 'PLN' } } };
      const change = { sellingMode: { price: { amount: desired, currency: 'PLN' } } };
      const command = { offerId: '901', version: contentVersion(before), body: change };
      const priceJob = enqueue('allegro.offer.sync', 'offer:901', `price-${index}`, command);
      assert.throws(() => enqueue('allegro.offer.sync', 'offer:901', `price-conflict-${index}`, { ...command, body: { name: 'different' } }));
      await runOperation(claim(), () => {}, { ...provider, api: async (_account, _path, init = {}) => {
        if (init.method === 'PATCH') { priceWrites++; amount = desired; }
        return Response.json({ id: '901', sellingMode: { price: { amount, currency: 'PLN' } } });
      } });
      assert.equal(read(priceJob.id).status, 'succeeded');
      assert.equal(enqueue('allegro.offer.sync', 'offer:901', `price-${index}`, command).id, priceJob.id);
    }
    assert.equal(priceWrites, 3, 'a new command must execute even when its payload repeats an older command');

    const wrongPrice = { sellingMode: { price: { amount: '80.00', currency: 'PLN' } } };
    const unconfirmed = enqueue('allegro.offer.sync', 'offer:902', 'unconfirmed-price', { offerId: '902', version: contentVersion(wrongPrice), body: { sellingMode: { price: { amount: '100.00', currency: 'PLN' } } } });
    let unconfirmedWrites = 0;
    await runOperation(claim(), () => {}, { ...provider, api: async (_account, path, init = {}) => {
      if (init.method === 'PATCH') { unconfirmedWrites++; return Response.json({}, { status: 202, headers: { location: '/sale/product-offers/902/operations/receipt' } }); }
      if (path.includes('/operations/')) return new Response(null, { status: 303 });
      return Response.json(wrongPrice);
    } });
    assert.notEqual(read(unconfirmed.id).status, 'succeeded', 'a 303 receipt cannot confirm an unchanged price');
    assert.equal(unconfirmedWrites, 1);

    const rejectedKey = `allegro-publication:${user}:fixture:rejected`;
    const rejectedInput = { ...input, publicationKey: rejectedKey };
    const rejected = enqueue('allegro.offer.publish', rejectedKey, 'reject-1', rejectedInput);
    await runOperation(claim(), () => {}, { ...provider, api: async () => Response.json({}, { status: 422 }) });
    assert.equal(read(rejected.id).status, 'failed'); assert.equal(read(rejected.id).retry_safe, true);
    assert.equal(read(rejected.id).error_code, 'offer_invalid');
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
