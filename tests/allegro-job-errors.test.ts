import test from 'node:test';
import { OfferImageError, prepareOperationImages } from '../backend/lib/allegro-operation-images.ts';
import assert from 'node:assert/strict';
import { offerRejectionCode, offerJobMessages, offerValidationCode } from '../src/lib/allegro-job-errors.ts';
import { invalidOfferParameters } from '../backend/lib/allegro-parameter-errors.ts';
import { publicJob, type Job } from '../backend/lib/jobs.ts';
import { runOperation } from '../backend/lib/operation-jobs.ts';
import type { AllegroOAuth } from '../backend/lib/allegro-oauth.ts';

const definitions = [{ id: '45', name: 'Producent części' }, { id: '98', name: 'Rozmiar' }, { id: '11323', name: 'Stan' }];
const body = { parameters: [{ name: 'Stan' }], productSet: [{ product: { parameters: [{ id: '45', values: ['private'] }] } }] };

test('matches product and offer arrays, missing IDs and named parameters without exposing raw errors', () => {
  assert.deepEqual(invalidOfferParameters([
    { path: 'productSet[0].product.parameters[0].values[0]' },
    { path: 'parameters', message: 'Missing required parameters: 98, 999' },
    { path: '/parameters/0' },
    { path: 'parameters', userMessage: 'Parameter `45:private` is invalid' },
  ], body, definitions), definitions);
  assert.deepEqual(invalidOfferParameters([{ path: 'parameters', message: 'private value 45' },
    { path: 'parameters[999]' }, { path: 'description' }], body, definitions), []);
});

test('worker retains safe parameter metadata after a rejection and never repeats the write', async t => {
  const env = { ...process.env };
  process.env.SUPABASE_URL = 'https://database.invalid';
  process.env.SUPABASE_SECRET_KEY = 'sb_secret_test';
  t.after(() => { process.env = env; });
  const job = { id: 'example', kind: 'allegro.offer.publish', payload: { accountId: 'owner', sellerId: 'seller' }, checkpoint: {} } as Job;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.includes('/job_inputs?')) return Response.json([{ input: { body, parameterDefinitions: definitions } }]);
    if (url.includes('/integration_product_sync?')) return Response.json([{ enabled: true }]);
    const args = JSON.parse(String(init.body));
    if (url.endsWith('operation_checkpoint')) job.checkpoint = args.p_checkpoint;
    if (url.endsWith('finish_operation')) { job.status = args.p_status; job.error_code = args.p_error; }
    return new Response(null, {status:204});
  });
  let writes = 0;
  const provider = {
    status: async () => ({ connected: true, account: { id: 'seller' } }),
    api: async () => {
      writes++;
      return Response.json({ errors: [{ path: 'productSet[0].product.parameters[0]', userMessage: 'private' }] }, {status:422});
    },
  } as unknown as AllegroOAuth;
  await runOperation(job, () => {}, provider);
  assert.equal(writes, 1);
  assert.equal(job.status, 'failed');
  assert.deepEqual(publicJob(job).invalidParameters, [definitions[0]]);
  assert.doesNotMatch(JSON.stringify(job.checkpoint), /private/);
});

test('validation only exposes recognized fields', async () => {
  const response = Response.json({ errors: [{ path: 'productSet[0].product.parameters[1]', message: 'private' }] }, { status: 422 });
  const code = await offerRejectionCode(response);
  assert.equal(code, 'offer_invalid_parameters');
  assert.match(offerJobMessages[code], /parametry/);
  assert.equal(offerValidationCode([{ path: 'private' }]), 'offer_invalid');
  assert.equal(await offerRejectionCode(new Response('html', { status: 400 })), 'offer_invalid');
});

test('image, access and transient failures remain distinct', async () => {
  await assert.rejects(prepareOperationImages({ images: ['invalid'] }, async url => url), OfferImageError);
  for (const [status, expected] of [[401, 'offer_unauthorized'], [403, 'offer_forbidden'], [429, undefined], [503, undefined]] as const) {
    assert.equal(await offerRejectionCode(new Response(null, { status })), expected);
  }
});
