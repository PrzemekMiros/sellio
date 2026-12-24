import { productSyncEnabled, productSyncMessage } from './product-sync.ts';
import { offerRejectionCode, offerValidationCode } from '../../src/lib/allegro-job-errors.ts';
import { invalidOfferParameters } from './allegro-parameter-errors.ts';
import { createHash, randomUUID } from 'node:crypto';
import { databaseRequest } from './database-store.ts';
import { getStore } from './app-store.ts';
import { jobRPC, publicJob, type Job } from './jobs.ts';
import { AllegroOAuth, AllegroError } from './allegro-oauth.ts';
import { contentVersion } from './allegro-management.ts';
import { inspectPreviousOffer } from './allegro-republication.ts';
import { completePrestaShopPage } from './prestashop-catalog.ts';
import { isAllegroImage, OfferImageError, prepareOperationImages } from './allegro-operation-images.ts';

export async function enqueueOperation(user: string, owner: string, kind: string, target: string, input: Record<string, any>, seller = '', commandId: string = randomUUID()) {
  if (kind.startsWith('allegro.offer.') && !await productSyncEnabled('allegro', owner)) throw new AllegroError(productSyncMessage, 409, 'product_sync_disabled');
  if (!/^[\w.:-]{1,200}$/.test(commandId)) throw new AllegroError('Nieprawidłowy identyfikator polecenia.', 400);
  const operation = createHash('sha256').update(JSON.stringify([kind, owner, seller, target, commandId])).digest('hex');
  try {
    const job = await jobRPC<Job>('enqueue_operation', { p_user: user, p_owner: owner, p_kind: kind,
      p_target: target, p_operation: operation, p_input: input, p_seller: seller });
    return { accepted: true, job: publicJob(job) };
  } catch (error) {
    if (['idempotency_key_conflict', 'operation_in_progress_conflict', 'ambiguous_organization', 'publication_changed'].includes((error as { code?: string })?.code || '')) throw new AllegroError('Istniejące polecenie lub przypisanie firmy nie pasuje do tych danych. Odśwież stan i sprawdź Centrum zadań.', 409);
    throw error;
  }
}

// Match only the fields we sent. Extra provider fields do not invalidate a match.
export function matchesOperation(expected: any, actual: any): boolean {
  if (expected === null || typeof expected !== 'object') return expected === actual;
  if (Array.isArray(expected)) return Array.isArray(actual) && expected.length === actual.length && expected.every((v, i) => matchesOperation(v, actual[i]));
  return actual != null && typeof actual === 'object' && Object.entries(expected).every(([key, value]) => {
    if (key === 'images' && Array.isArray(value)) {
      const identity = (image: any) => {
        try { const url = new URL(typeof image === 'string' ? image : image?.url); url.hash = ''; return url.href; }
        catch { return null; }
      };
      return Array.isArray(actual.images) && value.length === actual.images.length
        && value.every((image, index) => identity(image) !== null && identity(image) === identity(actual.images[index]));
    }
    if (key === 'amount' && typeof expected.currency === 'string') {
      const decimal = (input: unknown) => {
        const text = String(input);
        if (!/^\d+(?:\.\d+)?$/.test(text)) return null;
        const [whole, fraction = ''] = text.split('.');
        return `${whole.replace(/^0+(?=\d)/, '')}.${fraction.replace(/0+$/, '')}`;
      };
      return decimal(value) !== null && decimal(value) === decimal(actual[key]);
    }
    return matchesOperation(value, actual[key]);
  });
}

export async function runOperation(job: Job, guard: () => void, service = new AllegroOAuth()) {
  const records = await (await databaseRequest(`job_inputs?job_id=eq.${job.id}&select=input`)).json();
  const input = records[0]?.input;
  if (!input) throw new Error('Missing private job input');
  let checkpoint: Record<string, any> = { ...job.checkpoint };
  const args = { p_id: job.id, p_token: job.lease_token };
  const save = async (next: Record<string, any>) => {
    guard(); await jobRPC('operation_checkpoint', { ...args, p_checkpoint: next }); checkpoint = next;
  };
  const finish = async (status: string, code: string | null, delay = 0) => {
    guard(); await jobRPC('finish_operation', { ...args, p_status: status, p_error: code, p_delay: delay });
    console.log(JSON.stringify({ operationId: job.id, event: status, code }));
  };
  const complete = async (result: Record<string, any>) => {
    guard(); await jobRPC('complete_operation', { ...args, p_result: result });
    console.log(JSON.stringify({ operationId: job.id, event: 'job_finished' }));
  };
  try {
    if (job.kind === 'catalog.sync') {
      let page = Number(checkpoint.page || 1), pages = Number(checkpoint.pages || 1);
      const seen = new Set<string>(checkpoint.seen || []);
      const seenParents = new Set<string>(checkpoint.parents || []);
      let imported = Number(checkpoint.imported || 0);
      while (page <= pages) {
        guard();
        await jobRPC('operation_job_guard', args);
        const connection = await getStore('sellio-connector').get(`store:${input.storeId}`, { type: 'json' });
        const token = connection?.metadata?.catalog_token;
        if (!await productSyncEnabled(input.platform === 'prestashop' ? 'prestashop' : 'woocommerce', input.storeId)) { await finish('failed', 'product_sync_disabled'); return; }
        if (connection?.owner_id !== job.payload.accountId || typeof token !== 'string'
          || createHash('sha256').update(token).digest('hex') !== input.credentialVersion) throw new AllegroError('Store credentials changed', 409);
        const url = new URL(input.catalogUrl);
        if (input.platform === 'prestashop') {
          url.searchParams.set('action', 'products');
        } else if (input.modifiedAfter) url.searchParams.set('modified_after', input.modifiedAfter);
        for (const id of input.categoryIds || []) url.searchParams.append('category_ids[]', id);
        url.searchParams.set('page', String(page)); url.searchParams.set('per_page', '100');
        const response = await fetch(url, { headers: { 'X-Sellio-Catalog-Token': token }, redirect: 'error', signal: AbortSignal.timeout(15000) });
        if (!response.ok) {
          const error = new AllegroError('Catalog request failed', response.status);
          if (response.status === 429) {
            const value = response.headers.get('retry-after');
            error.retryAfter = value && /^\d+$/.test(value) ? Number(value) : Math.max(60, Math.ceil((Date.parse(value || '') - Date.now()) / 1000) || 60);
          }
          throw error;
        }
        if (input.platform !== 'prestashop' && input.categoryIds?.length && response.headers.get('x-sellio-category-scope') !== input.categoryIds.join(',')) throw new AllegroError('Zaktualizuj wtyczkę WooCommerce: brak potwierdzenia filtrowania kategorii.', 422);
        const products = await response.json();
        if (!Array.isArray(products) || products.some(p => !p || typeof p.id !== 'string' || !p.id)) throw new AllegroError('Invalid catalog', 422);
        if (input.platform === 'prestashop' && !completePrestaShopPage(products)) {
          await finish('failed', 'catalog_variants_unverified'); return;
        }
        const totalHeader = response.headers.get('x-wp-total'), pagesHeader = response.headers.get('x-wp-totalpages');
        if (!/^\d+$/.test(totalHeader || '') || !/^\d+$/.test(pagesHeader || '')) throw new AllegroError('Missing catalog counters', 422);
        const total = Number(totalHeader), declaredPages = Number(pagesHeader);
        if (!Number.isSafeInteger(total) || declaredPages !== Math.ceil(total / 100) || (checkpoint.total !== undefined && checkpoint.total !== total)) throw new AllegroError('Catalog counters changed', 422);
        pages = Math.max(1, declaredPages);
        const parents = new Set(products.map(product => input.platform === 'prestashop' ? String(product.product_id || product.id.split(':')[0]) : product.id));
        if (parents.size !== Math.min(100, Math.max(0, total - (page - 1) * 100))) throw new AllegroError('Incomplete catalog page', 422);
        for (const parent of parents) {
          if (seenParents.has(parent)) throw new AllegroError('Duplicate catalog parent', 422);
          seenParents.add(parent);
        }
        for (const product of products) {
          if (seen.has(product.id)) throw new AllegroError('Duplicate catalog product', 422);
          seen.add(product.id);
        }
        imported += products.length;
        checkpoint = { page: page + 1, pages, total, imported, seen: [...seen], parents: [...seenParents], complete: page === pages };
        if (!await productSyncEnabled(input.platform === 'prestashop' ? 'prestashop' : 'woocommerce', input.storeId)) { await finish('failed', 'product_sync_disabled'); return; }
        guard(); await jobRPC('catalog_job_page', { ...args, p_products: products, p_checkpoint: checkpoint });
        page++;
        // Yield after each committed page so a large catalog cannot monopolize a worker.
        if (page <= pages) { await finish('retry_wait', null); return; }
      }
      await complete({ imported, pages, mode: input.incremental ? 'incremental' : input.platform === 'prestashop' ? 'full_scope' : 'full' });
      return;
    }
    if (!checkpoint.sent && !await productSyncEnabled('allegro', job.payload.accountId)) { await finish('failed', 'product_sync_disabled'); return; }
    const account = await service.status(job.payload.accountId);
    if (!account.connected || account.account?.id !== job.payload.sellerId) {
      await finish(checkpoint.sent ? 'unknown' : 'failed', 'offer_account_changed'); return;
    }
    const api = async (path: string, init: RequestInit = {}) => {
      guard();
      // Revalidate membership and lease immediately before contacting the provider.
      await jobRPC('operation_job_guard', args);
      return service.api(job.payload.accountId, path, init, job.payload.sellerId);
    };
    // Persist each upload before continuing, so a restart reuses known CDN URLs.
    // Legacy sent jobs may upload assets to establish identity, but never resend an offer.
    const imageLocations = new Map<string, string>(checkpoint.imageLocations || []);
    const preparedBody = await prepareOperationImages(input.body, async source => {
      const known = imageLocations.get(source);
      if (known && isAllegroImage(known)) return known;
      const uploaded = await api('/sale/images', { method: 'POST', body: JSON.stringify({ url: source }) });
      if (!uploaded.ok) {
        const error = new OfferImageError('Image upload failed', uploaded.status);
        if (uploaded.status === 429) {
          const value = uploaded.headers.get('retry-after');
          error.retryAfter = value && /^\d+$/.test(value) ? Number(value) : Math.max(60, Math.ceil((Date.parse(value || '') - Date.now()) / 1000) || 60);
        }
        throw error;
      }
      const location = (await uploaded.json()).location;
      if (!isAllegroImage(location)) throw new AllegroError('Invalid uploaded image URL', 502);
      imageLocations.set(source, location);
      await save({ ...checkpoint, imageLocations: [...imageLocations] });
      return location;
    });
    if (!checkpoint.sent) {
      if (job.kind === 'allegro.offer.publish' && input.previousPublication?.offerId) {
        guard();
        const previous = await inspectPreviousOffer(service, job.payload.accountId, input.previousPublication);
        if (!previous.canReplace || previous.sellerId !== job.payload.sellerId) throw new AllegroError('Previous offer changed', 409);
      }
      if (job.kind === 'allegro.offer.sync') {
        const current = await api(`/sale/product-offers/${input.offerId}`);
        if (!current.ok) throw new AllegroError('Cannot read offer', current.status);
        const remote = await current.json();
        if (contentVersion(remote) !== input.version || (input.expectedStatus && remote.publication?.status !== input.expectedStatus)) throw new AllegroError('Offer changed', 409);
      }
      // Commit BEFORE sending. A crash from here onward can only trigger reads.
      await save({ ...checkpoint, sent: true });
      let response: Response;
      try {
        response = await api(job.kind === 'allegro.offer.publish' ? '/sale/product-offers' : `/sale/product-offers/${input.offerId}`,
          { method: job.kind === 'allegro.offer.publish' ? 'POST' : 'PATCH', body: JSON.stringify(preparedBody) });
      } catch (error) {
        // The shared limiter rejects before making an HTTP request.
        if (error instanceof AllegroError && ['rate_limited', 'product_sync_disabled'].includes(error.code)) await save({ ...checkpoint, sent: false });
        throw error;
      }
      if (!response.ok) {
        if (response.status >= 400 && response.status < 500 && response.status !== 408) {
          const validation = response.status === 400 || response.status === 422;
          const errors = validation ? (await response.json().catch(() => null))?.errors : undefined;
          const code = validation ? offerValidationCode(errors) : await offerRejectionCode(response);
          const invalidParameters = invalidOfferParameters(errors, preparedBody, input.parameterDefinitions);
          await save({ ...checkpoint, sent: false, invalidParameters });
          if (code) { await finish('failed', code); return; }
          const error = new AllegroError('Provider rejected operation', response.status);
          const retryAfter = response.headers.get('retry-after');
          if (response.status === 429) error.retryAfter = /^\d+$/.test(retryAfter || '') ? Number(retryAfter) : Math.max(60, Math.ceil((Date.parse(retryAfter || '') - Date.now()) / 1000) || 60);
          throw error;
        }
        await finish('unknown', 'provider_result_unknown'); return;
      }
      const body = await response.json().catch(() => null);
      const location = (response.headers.get('location') || '').match(/\/sale\/product-offers\/(\d{1,30})\/operations\/([a-zA-Z0-9-]{1,100})$/);
      const offerId = job.kind === 'allegro.offer.sync' ? input.offerId : body?.id || location?.[1];
      if (typeof offerId !== 'string' || !/^\d{1,30}$/.test(offerId)) { await finish('unknown', 'provider_result_unknown'); return; }
      await save({ ...checkpoint, offerId, accepted: true, completed: response.status !== 202,
        ...(location?.[1] === offerId ? { operation: location[2] } : {}) });
    }
    const id = checkpoint.offerId || checkpoint.candidateId || input.offerId;
    if (!id) { await finish('unknown', 'provider_result_unknown'); return; }
    if (checkpoint.operation && !checkpoint.completed) {
      const operation = await api(`/sale/product-offers/${id}/operations/${checkpoint.operation}`, { redirect: 'manual' });
      if (operation.status === 202) { await finish('retry_wait', null, 30); return; }
      if (operation.status !== 303) { await finish('unknown', 'provider_result_unknown'); return; }
      await save({ ...checkpoint, completed: true });
    }
    const response = await api(`/sale/product-offers/${id}`);
    if (!response.ok) { await finish('unknown', 'provider_result_unknown'); return; }
    const remote = await response.json();
    if (Array.isArray(remote.validation?.errors) && remote.validation.errors.length) {
      const invalidParameters = invalidOfferParameters(remote.validation.errors, remote, input.parameterDefinitions);
      await save({ ...checkpoint, invalidParameters });
      await finish('unknown', offerValidationCode(remote.validation.errors)); return;
    }
    // A manually supplied candidate must match more than a reused SKU.
    const expected = job.kind === 'allegro.offer.publish' && checkpoint.offerId
      ? Object.fromEntries(['name', 'external', 'sellingMode', 'images'].filter(key => key in preparedBody).map(key => [key, preparedBody[key]]))
      : preparedBody;
    // A receipt does not prove that the read model already contains the new gallery.
    // Unknown image mappings remain unverified; retries below only read, never resend.
    const confirmed = matchesOperation(expected, remote);
    const desiredStatus = job.kind === 'allegro.offer.publish' ? 'ACTIVE' : input.body.publication?.status;
    if (confirmed && (!desiredStatus || remote.publication?.status === desiredStatus)) {
      await complete({ offerId: id, status: remote.publication?.status, pending: false, verified: true, createdAt: new Date().toISOString() }); return;
    }
    await finish(job.attempts >= job.max_attempts ? 'unknown' : 'retry_wait', 'provider_result_unknown', 30);
  } catch (error) {
    const status = error instanceof AllegroError ? (error.upstreamStatus || error.status) : 0;
    if (checkpoint.sent) { await finish('unknown', 'provider_result_unknown'); return; }
    if (error instanceof OfferImageError && [400, 404, 409, 413, 415, 422].includes(status)) {
      await finish('failed', 'offer_image_rejected'); return;
    }
    if (job.kind.startsWith('allegro.offer.') && (status === 401 || status === 403 || status === 409)) {
      await finish('failed', status === 401 ? 'offer_unauthorized' : status === 403 ? 'offer_forbidden' : 'offer_conflict'); return;
    }
    if (error instanceof AllegroError && error.code === 'product_sync_disabled') { await finish('failed', 'product_sync_disabled'); return; }
    const terminal = [400, 401, 403, 404, 409, 413, 415, 422].includes(status);
    await finish(terminal ? 'failed' : 'retry_wait', terminal ? 'integration_requires_attention' : status === 429 ? 'rate_limited' : 'temporary_failure',
      Math.max(error instanceof AllegroError ? error.retryAfter || 0 : 0, Math.min(3600, 5 * 2 ** job.attempts)));
  }
}
