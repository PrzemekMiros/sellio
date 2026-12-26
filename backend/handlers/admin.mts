import { productSyncEnabled, saveProductSync, productSyncMessage, type SyncProvider } from '../lib/product-sync.ts';
import { allegroCommerceContext, MessageContextError } from '../lib/message-commerce-context.ts';
import { getStore } from '../lib/app-store.ts';
import { createAllegroReplyStatusCache } from '../lib/allegro-reply-status.ts';
import { imageExtension, uploadProductImage } from '../lib/product-media.ts';
import { productUpdate } from '../lib/product-update.ts';
import { databaseRequest } from '../lib/database-store.ts';
import { resolveTenant, TenantError } from '../lib/tenant-context.ts';
import { deleteUserActivity, readActivity, writeActivity } from '../lib/activity-history.ts';
import { createHash, randomBytes } from 'node:crypto';
import { prestaStock } from '../lib/prestashop-stock.ts';
import { normalizeDraft, publicationIssues, parameterIssues } from '../../src/lib/allegro-drafts.ts';
import { normalizeAllegroTemplate, templateForProduct, type AllegroTemplate } from '../../src/lib/allegro-templates.ts';
import { AllegroOAuth, AllegroError, oauthCookie } from '../lib/allegro-oauth.ts';
import { EbayOAuth, EbayError, ebayCookie } from '../lib/ebay-oauth.ts';
import { ebayMessagePage } from '../lib/ebay-message-page.ts';
import { offerContentForProduct, offerPayload } from '../lib/allegro-offers.ts';
import { inspectPreviousOffer } from '../lib/allegro-republication.ts';
import { rememberPublication } from '../lib/allegro-publication-queue.ts';
import { hideEndedOffer, listVisibleOffers } from '../lib/allegro-hidden-offers.ts';
import { activateAllegroOffer, contentVersion, repairAllegroOffer, manageOffers, contentPatch, removeAllegroOffer } from '../lib/allegro-management.ts';
import { loadAllegroSettings } from '../lib/allegro-settings.ts';
import { allegroDirectory } from '../lib/allegro-directories.ts';
import { listAllegroOrders, normalizeAllegroOrder } from '../lib/allegro-orders.ts';
import { packingResponse } from '../lib/packing.ts';
import type { SlackDispatch } from '../../src/lib/slack-events.ts';
import { sendRuleNotifications, verifySlackChannels } from '../lib/slack.ts';
import { changeOffice, commandSections, sections, emptyOffice, normalize, refs, type Command, type Office, type Order, type SourceOrder } from '../../src/lib/order-office.ts';
import { emptyBook, updateBook, type Book } from '../../src/lib/warehouse.ts';
import { jobRPC, listJobs, publicJob, type Job } from '../lib/jobs.ts';
import { enqueueOperation } from '../lib/operation-jobs.ts';
import { listAllegroCategories, searchAllegroCategories, searchAllegroProducts, loadAllegroParameters } from '../lib/allegro-catalog.ts';
import { initialSettings, updateSnapshot, type Snapshot } from '../../src/lib/product-settings.ts';
import { AIError, aiStatus, generateDescriptions, generateMessageReply, translateMessage, messageResponderSettings, saveAISettings, saveMessageResponderSettings } from '../lib/ai-descriptions.ts';
import { normalizeCSVProduct, csvCatalogProduct, type CSVResult } from '../../src/lib/csv-products.ts';
import { productTemplatePrice } from '../../src/lib/template-price.ts';
import { getMailbox, listMailboxFolders, listMailboxMessages, MailboxDecryptionError, readMailboxMessage, sendMailboxReply, providers, removeMailbox, saveMailbox, testMailbox } from '../lib/mailbox.ts';
import { newAllegroMessage, allegroMessageRecipient } from '../lib/allegro-message-input.ts';
import { isMessagePdf, readMessageInput, uploadAllegroMessageFiles, MessageAttachmentError } from '../lib/message-attachments.ts';

type Connection = { secret_hash: string; owner_id?: string; metadata: Record<string, unknown>; created_at: string; updated_at: string };
const blobs = getStore('sellio-connector');
// Older catalog_matches silently accepts unknown keys. Check once per API process,
// retrying after a missing migration so applying it does not require a restart.
let issueFilterReady = false;
async function supportsCatalogIssues() {
  if (!issueFilterReady) {
    const probe = await databaseRequest('rpc/catalog_matches', {
      method: 'POST', body: JSON.stringify({ p: { sku: 'present' }, f: { issue: 'sku' } }),
    });
    issueFilterReady = (await probe.json()) === false;
  }
  return issueFilterReady;
}

// Each marker applies only to the last message the operator saw.
function closureKey(owner: string, channel: string, thread: string, version: string) {
  return 'conversation-closed:' + hash(JSON.stringify([owner, channel, thread, version]));
}

async function applyClosures<T extends { id: string; closed?: boolean }>(
  owner: string, channel: string, rows: T[], version: (row: T) => string,
) {
  const keys = rows.map(row => closureKey(owner, channel, row.id, version(row)));
  const markers = await blobs.getMany(keys);
  rows.forEach((row, i) => { row.closed = markers.has(keys[i]); });
}
const allegroReplyStatus = createAllegroReplyStatusCache();
const draftBlobs = getStore({ name: 'sellio-connector', consistency: 'strong' });
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
async function mapConcurrent<T, R>(items: T[], concurrency: number, mapper: (item: T) => Promise<R>) {
  const results = new Array<R>(items.length); let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) { const index = next++; results[index] = await mapper(items[index]); }
  });
  await Promise.all(workers); return results;
}
async function listBlobEntries(prefix: string): Promise<Array<{ key: string }>> {
  const listing = blobs.list({ prefix, paginate: true }) as unknown as AsyncIterable<{ blobs: Array<{ key: string }> }> | Promise<{ blobs: Array<{ key: string }> }>;
  if (Symbol.asyncIterator in Object(listing)) {
    const entries: Array<{ key: string }> = [];
    for await (const page of listing as AsyncIterable<{ blobs: Array<{ key: string }> }>) entries.push(...page.blobs);
    return entries;
  }
  return (await listing as { blobs: Array<{ key: string }> }).blobs;
}
const validUrl = (value: unknown) => { if (typeof value !== 'string') throw new Error('Adres sklepu jest wymagany.'); const url = new URL(value); if (url.protocol !== 'https:') throw new Error('Adres sklepu musi używać HTTPS.'); return url.href.replace(/\/$/, ''); };
const find = async (id: string) => (await blobs.get(`store:${id}`, { type: 'json' })) as Connection | null;
async function currentUser(request: Request) {
  const accessToken = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  const supabaseUrl = process.env.PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? '';
  const supabaseKey = process.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY ?? '';
  if (!accessToken || !supabaseUrl || !supabaseKey) return null;
  try {
    const response = await fetch(`${supabaseUrl.replace(/\/$/, '')}/auth/v1/user`, { headers: { Authorization: `Bearer ${accessToken}`, apikey: supabaseKey }, signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return null;
    const user = await response.json();
    return typeof user?.id === 'string' ? user as { id: string; email?: string } : null;
  } catch { return null; }
}
async function findOwned(id: string, userId: string, getMembers: () => Promise<string[]>) {
  const connection = await find(id);
  if (!connection) return null;
  const organizationId = (getMembers as typeof getMembers & { organizationId?: string }).organizationId;
  if (!organizationId) return null;
  const registered = await (await databaseRequest(`stores?${new URLSearchParams({ external_id: `eq.${id}`, organization_id: `eq.${organizationId}`, select: 'id' })}`)).json();
  if (!Array.isArray(registered) || registered.length !== 1) return null;
  if (!connection.owner_id) return null;
  const members = await getMembers();
  return members.includes(connection.owner_id) ? connection : null;
}
async function findProductsBySku(sku: string, userId: string, getMembers: () => Promise<string[]>) {
  const normalizedSku = sku.trim().toLocaleLowerCase('pl');
  if (!normalizedSku) return [];
  const members = new Set(await getMembers()), matches: Array<{ storeId: string; productId: string }> = [];
  members.add(userId);
  const storeEntries = await listBlobEntries('store:');
  const connections = await blobs.getMany(storeEntries.map(entry => entry.key));
  for (const entry of storeEntries) {
    const storeId = entry.key.slice('store:'.length), connection = connections.get(entry.key);
    if (!connection?.owner_id || !members.has(connection.owner_id) || !await findOwned(storeId, userId, getMembers)) continue;
    const entries = await listBlobEntries(`product:${storeId}:`);
    for (let start = 0; start < entries.length; start += 100) {
      const batch = entries.slice(start, start + 100);
      const values = await blobs.getMany(batch.flatMap(({ key }) => [key, `product-override:${storeId}:${key.slice(`product:${storeId}:`.length)}`]));
      for (const productEntry of batch) {
        const productId = productEntry.key.slice(`product:${storeId}:`.length);
        const product = values.get(productEntry.key);
        if (!product) continue;
        const overrides = values.get(`product-override:${storeId}:${productId}`);
        if (String({ ...product, ...overrides }.sku || '').trim().toLocaleLowerCase('pl') === normalizedSku) matches.push({ storeId, productId });
      }
    }
  }
  return matches;
}
async function resolveSharedAccountId<T extends { status(id: string): Promise<{ connected: boolean; reconnect?: boolean; account?: unknown }> }>(service: T, userId: string, getMembers: () => Promise<string[]>) {
  const membership = await (await databaseRequest(`organization_members?${new URLSearchParams({ user_id: `eq.${userId}`, select: 'organization_id' })}`)).json();
  if (membership.length !== 1) throw new AllegroError('Przypisz osobne konto integracji do jednej firmy przed użyciem marketplace.', 409);
  const own = await service.status(userId);
  if (own.connected || own.reconnect || own.account) return userId;
  for (const memberId of await getMembers()) {
    if (memberId === userId) continue;
    const organizations = await (await databaseRequest(`organization_members?${new URLSearchParams({ user_id: `eq.${memberId}`, select: 'organization_id' })}`)).json();
    if (organizations.length !== 1) continue;
    const status = await service.status(memberId).catch(() => null);
    if (status && (status.connected || status.reconnect || status.account)) return memberId;
  }
  return userId;
}

class CSVSchemaRequiredError extends Error {
  code = 'CSV_SCHEMA_REQUIRED';
  constructor() {
    super('Baza danych nie obsługuje jeszcze magazynu CSV. Administrator musi wykonać migrację 20261206223000_csv_products.sql w Supabase. Import produktów nie rozpoczął się. Po aktualizacji bazy uruchom import ponownie.');
  }
}

async function registerConnection(request: Request, userId: string, id: string, connection: Connection, provider = 'woocommerce') {
  const base = (process.env.PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? '').replace(/\/$/, '');
  const headers = {
    apikey: process.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY ?? '',
    Authorization: request.headers.get('authorization') ?? '',
    'Content-Type': 'application/json',
  };
  const query = async (path: string, init: RequestInit = {}) => {
    const response = await fetch(`${base}/rest/v1/${path}`, { ...init, headers: { ...headers, ...init.headers }, signal: AbortSignal.timeout(10_000) });
    if (!response.ok) {
      const failure = await response.json().catch(() => null) as { code?: string; message?: string } | null;
      if (provider === 'csv' && failure?.code === '23514' && failure.message?.includes('stores_provider_check')) {
        throw new CSVSchemaRequiredError();
      }
      const detail = failure?.code || failure?.message;
      throw new Error(`Nie udało się zapisać integracji w bazie danych.${detail ? ` (${detail})` : ''} Spróbuj ponownie.`);
    }
    return response;
  };
  const organizationId = (await resolveTenant(request, userId)).organization_id;
  const existing = await (await query(`stores?organization_id=eq.${encodeURIComponent(organizationId)}&provider=eq.${encodeURIComponent(provider)}&external_id=eq.${encodeURIComponent(id)}&select=id&limit=1`)).json();
  if (existing.length) return;
  const siteUrl = String(connection.metadata.site_url || '');
  const sameCatalog = await (await query(`stores?organization_id=eq.${encodeURIComponent(organizationId)}&provider=eq.${encodeURIComponent(provider)}&site_url=eq.${encodeURIComponent(siteUrl)}&select=id,credentials&order=updated_at.desc&limit=1`)).json();
  if (sameCatalog[0]) {
    await query(`stores?id=eq.${encodeURIComponent(sameCatalog[0].id)}`, {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ external_id: id, name: connection.metadata.name, site_url: siteUrl, credentials: { ...(sameCatalog[0].credentials || {}), backend_url: new URL(request.url).origin } }),
    });
    return;
  }
  await query('stores?on_conflict=organization_id,provider,external_id', {
    method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: JSON.stringify({ organization_id: organizationId, provider, external_id: id, name: connection.metadata.name, site_url: siteUrl, credentials: { backend_url: new URL(request.url).origin, ...(connection.metadata.catalog_url ? { catalog_url: connection.metadata.catalog_url } : {}) } }),
  });
}


async function importCatalog(request: Request, id: string, input: Record<string, unknown>, userId: string, getMembers: () => Promise<string[]>) {
  const current = await findOwned(id, userId, getMembers); if (!current) return json({ error: 'Store not found' }, 404);
  let siteUrl: string;
  try { siteUrl = validUrl(input.catalog_url || current.metadata.site_url); }
  catch (error) { return json({ error: error instanceof Error ? error.message : 'Nieprawidłowy adres sklepu.' }, 400); }
  const explicitToken = typeof input.catalog_token === 'string' && input.catalog_token ? input.catalog_token : '';
  if (!explicitToken && siteUrl !== current.metadata.site_url) return json({ error: 'Dla innego adresu sklepu podaj nowy token katalogu.' }, 400);
  const catalogToken = explicitToken || String(current.metadata.catalog_token ?? '');
  if (!catalogToken) return json({ error: 'Token katalogu jest wymagany.' }, 400);
  if (catalogToken !== current.metadata.catalog_token || siteUrl !== current.metadata.site_url) return json({ error: 'Zapisz nowe połączenie przed uruchomieniem importu.' }, 409);
  const rawCategoryIds = input.category_ids === undefined ? [] : input.category_ids;
  if (!Array.isArray(rawCategoryIds) || rawCategoryIds.length > 100 || rawCategoryIds.some(id => typeof id !== 'string' || !/^\d{1,9}$/.test(id) || Number(id) < (current.metadata.platform === 'prestashop' ? 3 : 1))) return json({ error: 'Wybierz prawidłowe kategorie produktów.' }, 400);
  const categoryIds = [...new Set((rawCategoryIds as string[]).map(id => String(Number(id))))].sort((a, b) => Number(a) - Number(b));
  const scope = categoryIds.length ? categoryIds.join(',') : '*';
  const scopedImports = (current.metadata.catalog_imported_at_by_scope && typeof current.metadata.catalog_imported_at_by_scope === 'object' && !Array.isArray(current.metadata.catalog_imported_at_by_scope) ? current.metadata.catalog_imported_at_by_scope : {}) as Record<string, string>;
  const scopeImportedAt = scopedImports[scope] || (!categoryIds.length ? current.metadata.catalog_imported_at : '');
  // PrestaShop stock and combinations can change without updating the parent timestamp.
  const compareSnapshot = current.metadata.platform === 'prestashop' && input.mode === 'incremental';
  const modifiedAfter = !categoryIds.length && current.metadata.platform !== 'prestashop' && input.mode === 'incremental' && typeof scopeImportedAt === 'string' ? scopeImportedAt : '';
  const incremental = compareSnapshot || Boolean(modifiedAfter);
  try {
    return json(await enqueueOperation(userId, current.owner_id || userId, 'catalog.sync', `catalog:${id}`, {
      organizationId: (await resolveTenant(request, userId)).organization_id, storeId: id, platform: current.metadata.platform, credentialVersion: hash(catalogToken),
      catalogUrl: current.metadata.platform === 'prestashop' ? String(current.metadata.catalog_url) : `${siteUrl}/wp-json/sellio/v1/products`,
      categoryIds, scope, incremental, modifiedAfter, startedAt: new Date().toISOString(),
    }, '', request.headers.get('Idempotency-Key') || undefined), 202);
  } catch (error) { return json({ error: error instanceof AllegroError ? error.message : 'Nie udało się dodać importu do kolejki.' }, error instanceof AllegroError ? error.status : 503); }
}

export default async (request: Request) => {
  if (!(process.env.PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL) || !(process.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY)) {
    return json({ error: 'Backend nie ma konfiguracji Supabase. Dodaj PUBLIC_SUPABASE_URL oraz PUBLIC_SUPABASE_PUBLISHABLE_KEY w środowisku backendu i wdroż stronę ponownie.' }, 503);
  }
  const user = await currentUser(request);
  if (!user) return json({ error: 'Zaloguj się ponownie, aby zarządzać integracjami.' }, 401);
  let tenant: Awaited<ReturnType<typeof resolveTenant>>;
  try { tenant = await resolveTenant(request, user.id); }
  catch (error) { return json({ error: error instanceof TenantError ? error.message : 'Nie można potwierdzić dostępu do firmy.',
    code: error instanceof TenantError && error.status === 409 ? 'organization_required' : 'organization_access_denied',
    organizations: error instanceof TenantError ? error.organizations : undefined }, error instanceof TenantError ? error.status : 503); }
  let membersPromise: Promise<string[]> | undefined;
  const getMembers = Object.assign(() => (membersPromise ??= (async () => {
    const rows = await (await databaseRequest(`organization_members?${new URLSearchParams({ organization_id: `eq.${tenant.organization_id}`, select: 'user_id,role' })}`)).json() as { user_id: string; role: string }[];
    return rows.sort((a, b) => Number(b.role === 'owner') - Number(a.role === 'owner')).map(row => row.user_id);
  })()), { organizationId: tenant.organization_id });
  const url = new URL(request.url);
  if (url.pathname === '/v1/admin/integrations/inpost') {
    const { inpost } = await import('../lib/inpost.ts');
    return inpost(request, tenant.organization_id, tenant.role);
  }
  if (url.pathname === '/v1/admin/integrations/polkurier') {
    const { polkurier } = await import('../lib/polkurier.ts');
    return polkurier(request, tenant.organization_id, tenant.role);
  }
  if (url.pathname === '/v1/admin/integrations/slack/connect') {
    const { beginSlack } = await import('../lib/slack-oauth.ts');
    return beginSlack(request, tenant.organization_id, user.id, tenant.role);
  }
  if (url.pathname === '/v1/admin/integrations/slack') {
    const { slackSettings } = await import('../lib/slack.ts');
    return slackSettings(request, tenant.organization_id, tenant.role);
  }
  const syncSettings = url.pathname.match(/^\/v1\/admin\/(allegro|ebay)\/product-sync$/)
    || url.pathname.match(/^\/v1\/admin\/(wordpress|prestashop)\/stores\/([\w-]+)\/product-sync$/);
  if (syncSettings) {
    try {
      const provider = (syncSettings[1] === 'wordpress' ? 'woocommerce' : syncSettings[1]) as SyncProvider;
      let id = syncSettings[2];
      if (provider === 'allegro' || provider === 'ebay') {
        const service = provider === 'allegro' ? new AllegroOAuth() : new EbayOAuth();
        id = await resolveSharedAccountId(service, user.id, getMembers);
        if (!(await service.status(id)).connected) return json({ error: 'Najpierw połącz konto.' }, 409);
        if (request.method === 'PUT' && id !== user.id) return json({ error: 'Tylko właściciel połączenia może zmienić synchronizację.' }, 403);
      } else {
        const connection = await findOwned(id, user.id, getMembers);
        if (!connection || (connection.metadata.platform || 'woocommerce') !== provider) return json({ error: 'Nie znaleziono połączenia.' }, 404);
        if (request.method === 'PUT' && connection.owner_id !== user.id) return json({ error: 'Tylko właściciel połączenia może zmienić synchronizację.' }, 403);
      }
      if (request.method === 'GET') return json({ enabled: await productSyncEnabled(provider, id) });
      if (request.method !== 'PUT') return json({ error: 'Niedozwolona metoda.' }, 405);
      const input = await request.json().catch(() => null);
      if (typeof input?.enabled !== 'boolean') return json({ error: 'Podaj włączoną lub wyłączoną synchronizację.' }, 400);
      await saveProductSync(provider, id, input.enabled);
      return json({ enabled: input.enabled });
    } catch { return json({ error: 'Nie udało się odczytać lub zapisać ustawienia. Sprawdź migrację synchronizacji produktów i spróbuj ponownie.' }, 503); }
  }
  // Product transfers only: orders, messages and the existing local catalog remain available.
  const storeTransfer = url.pathname.match(/^\/v1\/admin\/(wordpress|prestashop)\/stores\/([\w-]+)\/(catalog\/import|products\/[^/]+(?:\/stock)?)$/);
  if (storeTransfer && (storeTransfer[3] === 'catalog/import' || storeTransfer[3].endsWith('/stock'))) {
    const connection = await findOwned(storeTransfer[2], user.id, getMembers);
    if (!connection) return json({ error: 'Nie znaleziono połączenia.' }, 404);
    try {
      if (!await productSyncEnabled(storeTransfer[1] === 'wordpress' ? 'woocommerce' : 'prestashop', storeTransfer[2])) return json({ error: productSyncMessage, code: 'product_sync_disabled' }, 409);
    } catch { return json({ error: 'Nie można potwierdzić ustawień synchronizacji produktów.' }, 503); }
  }

  if (url.pathname === '/v1/admin/packing') {
    try {
      const provider = url.searchParams.get('provider');
      if (provider === 'allegro') {
        const service = new AllegroOAuth();
        const accountId = await resolveSharedAccountId(service, user.id, getMembers);
        const status = await service.status(accountId);
        if (!status.connected || !status.account?.id) return json({ error: 'Połącz konto Allegro.' }, 409);
        const seller = status.account.id;
        return await packingResponse(request, draftBlobs, `packing:allegro:${accountId}:${seller}`, user.id,
          async () => (await listAllegroOrders(service, accountId, seller)).orders, async id => {
            const response = await service.api(accountId, `/order/checkout-forms/${encodeURIComponent(id)}`, {}, seller);
            if (!response.ok) throw new Error('Order unavailable');
            return normalizeAllegroOrder(await response.json());
          });
      }
      if (!['woocommerce', 'prestashop'].includes(provider || '')) return json({ error: 'Wybierz źródło zamówień.' }, 400);
      const storeId = url.searchParams.get('storeId') || '';
      if (!/^[\w-]{1,100}$/.test(storeId)) return json({ error: 'Nieprawidłowy sklep.' }, 400);
      const connection = await findOwned(storeId, user.id, getMembers);
      if (!connection) return json({ error: 'Nie znaleziono sklepu.' }, 404);
      const productKey = (item: any) => {
        const product = String(item.product_id || '');
        const variant = String(item.variation_id || '');
        return connection.metadata.platform === 'prestashop'
          ? (product && variant && variant !== '0' ? `${product}:${variant}` : product)
          : (variant && variant !== '0' ? variant : product);
      };
      const enrich = async (orders: Record<string, any>[]) => {
      const productIds = [...new Set(orders.flatMap(order => (Array.isArray(order.items) ? order.items : []).map(productKey).filter(Boolean)))];
      const products = await blobs.getMany(productIds.flatMap(id => [`product:${storeId}:${id}`, `product-override:${storeId}:${id}`]));
      return orders.map(order => ({ ...order, items: (Array.isArray(order.items) ? order.items : []).map((item: any) => {
        const id = productKey(item);
        const product = { ...products.get(`product:${storeId}:${id}`), ...products.get(`product-override:${storeId}:${id}`) };
        return { ...item, ean: item.ean || product.ean || product.global_unique_id || '', shelf: item.shelf || product.shelf || product.location || '', image_url: item.image_url || product.images?.[0]?.url || product.images?.[0]?.src || '' };
      }) }));
      };
      return await packingResponse(request, draftBlobs, `packing:store:${storeId}`, user.id, async () => {
        const entries = (await blobs.list({ prefix: `order:${storeId}:` })).blobs;
        return enrich([...(await blobs.getMany(entries.map(entry => entry.key))).values()]);
      }, async id => {
        if (!['woocommerce', 'prestashop'].includes(provider || '') || !/^\d+$/.test(id)) throw new Error('Current source order is unavailable');
        const target = provider === 'prestashop' ? new URL(String(connection.metadata.catalog_url)) : new URL(`/wp-json/sellio/v1/orders/${encodeURIComponent(id)}`, String(connection.metadata.site_url));
        if (provider === 'prestashop') { target.searchParams.set('action', 'order'); target.searchParams.set('id', id); }
        const response = await fetch(target, { headers: { 'X-Sellio-Catalog-Token': String(connection.metadata.catalog_token || '') }, redirect: 'error', signal: AbortSignal.timeout(15000) });
        if (!response.ok) throw new Error('Current source order is unavailable');
        return (await enrich([await response.json()]))[0];
      });
    } catch { return json({ error: 'Nie udało się odczytać lub zapisać pakowania. Odśwież kolejkę, aby sprawdzić wynik.' }, 503); }
  }
  const jobRoute = url.pathname.match(/^\/v1\/admin\/jobs(?:\/([0-9a-f-]{36})(\/(?:retry|reconcile))?)?$/i);
  if (jobRoute) {
    try {
      if (request.method === 'GET' && !jobRoute[2]) return json({ jobs: await listJobs(user.id, jobRoute[1], tenant.organization_id) });
      if (request.method === 'POST' && jobRoute[1] && jobRoute[2]) {
        if (!(await listJobs(user.id, jobRoute[1], tenant.organization_id)).length) return json({ error: 'Job not found' }, 404);
        if (jobRoute[2] === '/reconcile') {
          const input = await request.json().catch(() => ({}));
          if (input.offerId != null && (typeof input.offerId !== 'string' || !/^\d{1,30}$/.test(input.offerId))) return json({ error: 'Nieprawidłowy identyfikator oferty.' }, 400);
          const accepted = await jobRPC('reconcile_operation', { p_id: jobRoute[1], p_user: user.id, p_offer: input.offerId || null });
          return json(accepted ? { accepted: true } : { error: 'Nie można sprawdzić tego zadania.' }, accepted ? 202 : 409);
        }
        const retried = await jobRPC<boolean>('retry_job', { p_id: jobRoute[1], p_user: user.id });
        return json(retried ? { accepted: true } : { error: 'Nie można bezpiecznie ponowić tego zadania.' }, retried ? 202 : 409);
      }
      return json({ error: 'Niedozwolona metoda.' }, 405);
    } catch { return json({ error: 'Centrum zadań jest chwilowo niedostępne.' }, 503); }
  }
  if (url.pathname === '/v1/admin/order-office') {
    const canManage = ['owner', 'admin'].includes(tenant.role);
    if (!['GET','POST'].includes(request.method)) return json({error:'Niedozwolona metoda.'},405);
    if (request.method==='POST' && !canManage) return json({error:'Brak uprawnień do zapisu.'},403);
    const view=url.searchParams.get('view');
    const section=view==='labels'?'statusy':view;
    if(!section||!Object.hasOwn(sections,section)||(view==='labels'&&request.method!=='GET'))return json({error:'Nieprawidłowa sekcja.'},400);
    const key = 'order-office:' + tenant.organization_id + ':' + section;
    try {
      const saved = await draftBlobs.getWithMetadata(key);
      const office:Office = saved?.data ?? emptyOffice();
      const version = saved?.etag ?? '';
      if (request.method==='GET') return json(url.searchParams.get('view')==='labels'
        ? {assigned:office.assigned,statusy:office.statusy,tags:office.tools?.tags,pageSize:office.tools?.prefs.pageSize,scanner:office.tools?.prefs.scanner} : {...office,version,canManage});
      const raw = await request.text();
      if(raw.length>150000) return json({error:'Za dużo danych.'},413);
      const conflict=()=>json({error:'Dane zmieniły się. Odśwież widok przed zapisem.'},409);
      let next:Office;
      const pending: SlackDispatch[] = [];
      try {
        const {command,version:expected}:{command:Command;version:string}=JSON.parse(raw);
        if(commandSections[command.action]!==section)return json({error:'Nieprawidłowa operacja.'},400);
        if(expected!==version)return conflict();
        const orders:Order[]=[];
        const stores=new Map<string,Set<string>>();
        for(const ref of refs(command)){
          const [provider,store,id]=JSON.parse(ref);
          if(!['woocommerce','prestashop','allegro'].includes(provider)||!/^[\w-]{1,150}$/.test(store)||!/^[\w-]{1,150}$/.test(id))throw Error('Nieprawidłowe źródło.');
          const k=provider+':'+store;
          if(!stores.has(k))stores.set(k,new Set());
          stores.get(k)!.add(id);
        }
        for(const [k,ids] of stores){
          const [provider,store]=k.split(':');
          if(provider==='allegro'){
            const service=new AllegroOAuth();
            const account=await resolveSharedAccountId(service,user.id,getMembers);
            const status=await service.status(account);
            if(!status.connected||String(status.account?.id)!==store)return json({error:'Brak dostępu do konta.'},403);
            const list=await listAllegroOrders(service,account,store);
            for(const row of list.orders)if(ids.has(String(row.id)))orders.push(normalize(row as SourceOrder,provider,store));
          }else{
            const connection=await findOwned(store,user.id,getMembers);
            if(!connection || (connection.metadata.platform||'woocommerce')!==provider)return json({error:'Brak dostępu do sklepu.'},403);
            const found=await blobs.getMany([...ids].map(id=>'order:'+store+':'+id));
            for(const row of found.values())if(row)orders.push(normalize(row as SourceOrder,provider,store));
          }
        }
        next=changeOffice(office,command,orders,user.id,undefined,pending);
        if (command.action === 'rule' && command.rule.slack) {
          const previous = office.tools?.rules.find(r => r.id === command.rule.id);
          if (!previous?.enabled || JSON.stringify(previous.slack) !== JSON.stringify(command.rule.slack))
            await verifySlackChannels(tenant.organization_id, [command.rule.slack]);
        }
      }catch(e){return json({error:e instanceof Error&&e.constructor===Error?e.message:'Sprawdź dane zamówienia.'},400)}
      const result=await draftBlobs.setJSON(key,next,version?{onlyIfMatch:version}:{onlyIfNew:true});
      if (!result.modified) return conflict();
      await sendRuleNotifications(tenant.organization_id, pending);
      return json({...next,canManage,version:result.etag});
    }catch{return json({error:'Nie udało się potwierdzić operacji. Odśwież widok.'},503)}
  }
  if (url.pathname === '/v1/admin/catalog/warehouse') {
    const canManage = ['owner', 'admin'].includes(tenant.role);
    if (!['GET', 'POST'].includes(request.method)) return json({error:'Niedozwolona metoda.'},405);
    if (request.method === 'POST' && !canManage) return json({error:'Brak uprawnień do zapisu.'},403);
    const key = 'warehouse:' + tenant.organization_id;
    try {
      const [config, saved] = await Promise.all([draftBlobs.getWithMetadata('product-settings:' + tenant.organization_id),draftBlobs.getWithMetadata(key)]);
      const settings: Snapshot['settings'] = config?.data ?? initialSettings;
      const sites = settings.entries.filter(e => e.kind === 'warehouse');
      const book: Book = saved?.data ?? emptyBook();
      const version = saved?.etag ?? '';
      if (request.method === 'GET') return json({book,sites,canManage,version});
      const raw = await request.text();
      if (raw.length > 1000000) return json({error:'Za dużo danych.'},413);
      const conflict = () => json({error:'Dane zmieniły się. Odśwież widok przed zapisem.'},409);
      let next: Book;
      try {
        const input = JSON.parse(raw);
        if (input.version !== version) return conflict();
        next = updateBook(book,input.change,sites,user.id);
      } catch(e) { return json({error:e instanceof Error && e.constructor===Error ? e.message : 'Nieprawidłowe dane.'},400); }
      const result = await draftBlobs.setJSON(key,next,version ? {onlyIfMatch:version} : {onlyIfNew:true});
      return result.modified ? json({book:next,sites,canManage,version:result.etag}) : conflict();
    } catch { return json({error:'Nie udało się potwierdzić operacji. Odśwież rejestr.'},503); }
  }
  if (url.pathname === '/v1/admin/catalog/settings') {
    if (!['GET','PUT'].includes(request.method)) return json({error:'Niedozwolona metoda.'},405);
    const store = url.searchParams.get('store'), product = url.searchParams.get('product');
    const key = 'product-settings:' + tenant.organization_id;
    try {
      if (store !== null || product !== null) {
        if (!store || !/^[\w-]{1,150}$/.test(store) || !product || product.length > 200) return json({error:'Nieprawidłowy produkt.'},400);
        if (!await findOwned(store,user.id,getMembers)) return json({error:'Brak dostępu do magazynu.'},403);
      }
      const itemKey = product ? key + ':' + hash(JSON.stringify([store,product])) : '';
      const [config,item] = await Promise.all([draftBlobs.getWithMetadata(key), itemKey ? draftBlobs.getWithMetadata(itemKey) : null]);
      const snapshot: Snapshot = {settings:config?.data ?? initialSettings, version:config?.etag ?? '',canManage:['owner','admin'].includes(tenant.role),
        ...(itemKey ? {values:item?.data,itemVersion:item?.etag ?? ''} : {})};
      if(request.method==='GET') return json(snapshot);
      const body=await request.text();
      if(body.length>1000000) return json({error:'Dane są zbyt duże.'},413);
      let next:Snapshot;
      const pending: SlackDispatch[] = [];
      try {
        const input = JSON.parse(body);
        next = updateSnapshot(snapshot, input, !!itemKey, pending);
        if (!itemKey && input.rules) {
          const changed = (next.settings.rules ?? []).flatMap(rule => {
            const old = snapshot.settings.rules?.find(r => r.id === rule.id);
            return rule.slack && ((!old?.enabled && rule.enabled) || JSON.stringify(rule.slack) !== JSON.stringify(old?.slack)) ? [rule.slack] : [];
          });
          await verifySlackChannels(tenant.organization_id, changed);
        }
      }
      catch(error){return json({error:error instanceof Error && error.constructor===Error ? error.message : 'Nieprawidłowe dane.'},400);}
      const version=itemKey ? snapshot.itemVersion : snapshot.version;
      const saved=await draftBlobs.setJSON(itemKey||key,itemKey ? next.values : next.settings,version ? {onlyIfMatch:version} : {onlyIfNew:true});
      if(!saved.modified) return json({error:'Dane zostały zmienione. Odśwież widok przed zapisem.'},409);
      if (itemKey) await sendRuleNotifications(tenant.organization_id, pending.map(item => ({
        ...item, subject: 'Produkt ' + product,
      })));
      return json({...next,[itemKey?'itemVersion':'version']:saved.etag});
    } catch { return json({error:'Nie udało się odczytać lub zapisać ustawień produktów.'},503); }
  }
  const quality = url.pathname === '/v1/admin/catalog/quality';
  if (request.method === 'GET' && (quality || url.pathname === '/v1/admin/catalog/products')) {
    let storeIds: string[], filters: Record<string, unknown>;
    try {
      storeIds = JSON.parse(url.searchParams.get('stores') || '[]');
      filters = JSON.parse(url.searchParams.get('filters') || '{}');
      if (!Array.isArray(storeIds) || storeIds.length > 100 || storeIds.some(id => typeof id !== 'string' || !/^[\w-]+$/.test(id))
        || !filters || Array.isArray(filters) || typeof filters !== 'object') throw new Error();
    } catch { return json({ error: 'Nieprawidłowe filtry katalogu.' }, 400); }
    const ids = [...new Set(storeIds)];
    if (!ids.length) return json(quality ? { total: 0, affected: 0, counts: {} } : { products: [], total: 0, facets: {} });
    const access = await mapConcurrent(ids, 10, id => findOwned(id, user.id, getMembers));
    if (access.some(value => !value)) return json({ error: 'Brak dostępu do magazynu.' }, 403);
    const offset = Number(url.searchParams.get('offset') || 0);
    const limit = Number(url.searchParams.get('limit') || 50);
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 50) return json({ error: 'Nieprawidłowa strona.' }, 400);
    try {
      if (quality) {
        const response = await databaseRequest('rpc/catalog_quality', { method: 'POST', body: JSON.stringify({ p_stores: ids }) });
        return json(await response.json());
      }
      if (filters.issue && !await supportsCatalogIssues()) {
        return json({ error: 'Filtr „Braki i błędy” wymaga aktualizacji bazy danych. Zastosuj migrację 20261223170000_catalog_quality.sql.' }, 503);
      }
      const response = await databaseRequest('rpc/catalog_page', { method: 'POST', body: JSON.stringify({
        p_stores: ids, p_search: (url.searchParams.get('search') || '').slice(0,200),
        p_status: url.searchParams.get('status') || '', p_stock: url.searchParams.get('stock') || '',
        p_filters: filters, p_sort: url.searchParams.get('sort') || 'name',
        p_desc: url.searchParams.get('direction') === 'desc', p_offset: offset, p_limit: limit,
      }) });
      return json(await response.json());
    } catch { return json({ error: 'Nie udało się pobrać strony katalogu. Sprawdź migrację bazy danych.' }, 503); }
  }
  if (url.pathname === '/v1/admin/activity') {
    if (request.method === 'GET') {
      const requestedLimit = Number(url.searchParams.get('limit') || 250);
      const limit = Number.isFinite(requestedLimit) ? Math.min(Math.max(Math.floor(requestedLimit), 1), 500) : 250;
      const requestedOffset = Number(url.searchParams.get('offset') || 0);
      const offset = Number.isSafeInteger(requestedOffset) && requestedOffset >= 0 ? requestedOffset : 0;
      try {
        return json(await readActivity(request, tenant.organization_id, limit, offset));
      } catch { return json({ error: 'Nie udało się pobrać historii z bazy danych.' }, 503); }
    }
    if (request.method === 'DELETE') {
      await deleteUserActivity(request, user.id, tenant.organization_id);
      return json({ deleted: true });
    }
    if (request.method !== 'POST') return json({ error: 'Niedozwolona metoda.' }, 405);
    let input: Record<string, unknown>;
    try { input = await request.json(); } catch { return json({ error: 'Nieprawidłowy JSON.' }, 400); }
    if (!input || typeof input !== 'object' || Array.isArray(input)) return json({ error: 'Nieprawidłowe zdarzenie.' }, 400);
    const action = String(input.action || '').trim().slice(0, 180);
    const module = String(input.module || '').trim().slice(0, 120);
    const type = ['user', 'system', 'sync', 'error'].includes(String(input.type)) ? String(input.type) : 'user';
    const status = String(input.status || 'OK').trim().slice(0, 40);
    const details = String(input.details || '').trim().slice(0, 500);
    if (!action) return json({ error: 'Opis działania jest wymagany.' }, 400);
    const createdAt = new Date().toISOString();
    const requestedId = String(input.id || '').trim();
    const id = /^[a-zA-Z0-9_-]{1,120}$/.test(requestedId) ? requestedId : `${createdAt.replace(/\D/g, '')}-${randomBytes(6).toString('hex')}`;
    const event = { id, created_at: createdAt, action, module: module || 'System', type, status, ...(details ? { details } : {}), ...(user.email ? { user_email: user.email } : {}) };
    try {
      await writeActivity(request, user.id, tenant.organization_id, event);
    } catch { return json({ error: 'Nie udało się zapisać historii w bazie danych.' }, 503); }
    return json({ event }, 201);
  }
  const productLinksMatch = url.pathname.match(/^\/v1\/admin\/(wordpress|prestashop|csv|subiekt)\/stores\/([\w-]+)\/product-links$/);
  if (productLinksMatch) {
    const [, provider, storeId] = productLinksMatch;
    const connection = await findOwned(storeId, user.id, getMembers);
    if (!connection) return json({ error: 'Nie znaleziono połączonego sklepu.' }, 404);
    const linkPrefix = `product-link:${storeId}:`;
    if (request.method === 'GET') {
      const sourceId = url.searchParams.get('source_product_id') || '';
      const entries = await listBlobEntries(linkPrefix);
      const links = (await Promise.all(entries.map(entry => blobs.get(entry.key, { type: 'json' }) as Promise<Record<string, unknown> | null>)))
        .filter((link): link is Record<string, unknown> => Boolean(link))
        .filter(link => !sourceId || String(link.source_product_id) === sourceId);
      return json({ provider, store_id: storeId, links });
    }
    if (request.method !== 'POST') return json({ error: 'Niedozwolona metoda.' }, 405);
    let input: Record<string, unknown>;
    try { input = await request.json(); } catch { return json({ error: 'Nieprawidłowy JSON.' }, 400); }
    const sourceId = String(input.source_product_id || '').trim();
    const targetSku = String(input.target_sku || '').trim();
    if (!sourceId || sourceId.length > 200 || !targetSku || targetSku.length > 100) return json({ error: 'Podaj źródłowy produkt i SKU produktu do powiązania.' }, 400);
    const source = await blobs.get(`product:${storeId}:${sourceId}`, { type: 'json' }) as Record<string, unknown> | null;
    if (!source) return json({ error: 'Nie znaleziono produktu źródłowego.' }, 404);
    const targetSkuNormalized = targetSku.toLocaleLowerCase('pl');
    const productEntries = await listBlobEntries(`product:${storeId}:`);
    let target: Record<string, unknown> | null = null;
    for (const entry of productEntries) {
      const product = await blobs.get(entry.key, { type: 'json' }) as Record<string, unknown> | null;
      if (String(product?.sku || '').trim().toLocaleLowerCase('pl') === targetSkuNormalized) { target = product; break; }
    }
    if (!target) return json({ error: 'Nie znaleziono produktu o podanym SKU.' }, 404);
    if (String(target.id) === sourceId) return json({ error: 'Produkt nie może zostać powiązany sam ze sobą.' }, 409);
    const targetId = String(target.id), link = { id: `${sourceId}:${targetId}`, source_product_id: sourceId, target_product_id: targetId, target_sku: targetSku, provider, store_id: storeId, created_at: new Date().toISOString() };
    await blobs.setJSON(`${linkPrefix}${sourceId}:${targetId}`, link);
    return json({ link }, 201);
  }
  if (request.method === 'GET' && url.pathname === '/v1/admin/allegro/product-links') {
    const sku = String(url.searchParams.get('sku') || '').trim();
    const storeId = String(url.searchParams.get('store_id') || '').trim();
    if (!sku || !storeId) return json({ error: 'SKU i magazyn źródłowy są wymagane.' }, 400);
    if (!await findOwned(storeId, user.id, getMembers)) return json({ error: 'Nie znaleziono magazynu źródłowego.' }, 404);
    try {
      const service = new AllegroOAuth();
      const accountId = await resolveSharedAccountId(service, user.id, getMembers);
      const status = await service.status(accountId);
      if (!status.account?.id) return json({ offers: [], drafts: [], matched_by: 'sku' });
      const response = await service.api(accountId, `/sale/offers?external.id=${encodeURIComponent(sku)}&limit=100`);
      const payload = await response.json().catch(() => null);
      if (!response.ok) return json({ error: 'Nie udało się pobrać ofert Allegro.' }, 502);
      const offers = Array.isArray(payload?.offers) ? payload.offers.map((offer: any) => ({ id: String(offer.id || ''), name: offer.name || '', status: offer.publication?.status || offer.status || 'UNKNOWN', sku: offer.external?.id || sku })) : [];
      const drafts: any[] = [];
      for (const ownerId of await getMembers()) {
        const prefix = `allegro-draft:${ownerId}:${storeId}:`;
        const entries = await draftBlobs.list({ prefix });
        const rows = await Promise.all(entries.blobs.map(entry => draftBlobs.get(entry.key, { type: 'json' })));
        for (const draft of rows.filter(Boolean) as any[]) if (String(draft.sku || '').trim().toLocaleLowerCase('pl') === sku.toLocaleLowerCase('pl')) drafts.push({ id: String(draft.productId || ''), title: draft.title || '', sku: draft.sku, status: 'DRAFT' });
      }
      return json({ offers, drafts, matched_by: 'sku' });
    } catch (error) { return json({ error: error instanceof Error ? error.message : 'Nie udało się pobrać dopasowań Allegro.' }, 502); }
  }
  const closure = url.pathname.match(/^\/v1\/admin\/(allegro|ebay)\/conversation-closure$/);
  if (closure) {
    if (request.method !== 'PUT') return json({ error: 'Niedozwolona metoda.' }, 405);
    const { threadId, version, closed } = await request.json().catch(() => null) || {};
    const channel = closure[1];
    if (typeof closed !== 'boolean' || typeof threadId !== 'string' || !threadId.trim() || threadId.length > 256
      || typeof version !== 'string' || !version.trim() || version.length > 256
      || (channel === 'allegro' && !Number.isSafeInteger(Number(version)))) {
      return json({ error: 'Nieprawidłowy status rozmowy.' }, 400);
    }
    try {
      const service = channel === 'ebay' ? new EbayOAuth() : new AllegroOAuth();
      const owner = await resolveSharedAccountId(service, user.id, getMembers);
      const key = closureKey(owner, channel, threadId, version);
      if (closed) await blobs.setJSON(key, { closed: true });
      else await blobs.delete(key);
      return json({ closed });
    } catch { return json({ error: 'Nie udało się zapisać statusu rozmowy.' }, 503); }
  }
  const commerceContext = url.pathname.match(/^\/v1\/admin\/(allegro|ebay)\/messaging-context$/);
  if (commerceContext) {
    if (request.method !== 'GET') return json({ error: 'Dozwolony jest tylko odczyt.' }, 405);
    const threadId = url.searchParams.get('threadId') || '';
    const offset = Number(url.searchParams.get('offset') || 0);
    const conversationOffset = Number(url.searchParams.get('conversationOffset') || 0);
    const validThreadId = commerceContext[1] === 'ebay'
      ? threadId.length > 0 && threadId.length <= 256 && !/[\s\u0000-\u001f]/u.test(threadId)
      : /^[\w-]{1,256}$/.test(threadId);
    if (!validThreadId || !Number.isSafeInteger(offset) || offset < 0 || offset > 100000
      || !Number.isSafeInteger(conversationOffset) || conversationOffset < 0 || conversationOffset > 100000 || conversationOffset % 25) return json({ error: 'Nieprawidłowe parametry rozmowy.' }, 400);
    try {
      if (commerceContext[1] === 'allegro') {
        const service = new AllegroOAuth();
        const owner = await resolveSharedAccountId(service, user.id, getMembers);
        return json(await allegroCommerceContext(service, owner, threadId, offset));
      }
      const service = new EbayOAuth();
      const owner = await resolveSharedAccountId(service, user.id, getMembers);
      return json(await service.commerceContext(owner, threadId, conversationOffset, offset));
    } catch (error) { return json({ error: error instanceof Error ? error.message : 'Nie udało się pobrać zamówień rozmówcy.' }, error instanceof AllegroError || error instanceof EbayError || error instanceof MessageContextError ? error.status : 502); }
  }
  if (url.pathname === '/v1/admin/allegro/messaging/recipient') {
    if (request.method !== 'GET') return json({ error: 'Niedozwolona metoda.' }, 405);
    try {
      const service = new AllegroOAuth();
      const accountId = await resolveSharedAccountId(service, user.id, getMembers);
      return json(await allegroMessageRecipient(service, accountId, url.searchParams.get('orderId') || ''));
    } catch (error) { return json({ error: error instanceof Error ? error.message : 'Nie udało się pobrać kupującego.' }, error instanceof AllegroError ? error.status : 502); }
  }
  const attachment = url.pathname.match(/^\/v1\/admin\/allegro\/messaging\/message-attachments\/([a-zA-Z0-9_-]{1,200})$/);
  if (attachment) {
    if (request.method !== 'GET') return json({ error: 'Niedozwolona metoda.' }, 405);
    try {
      const service = new AllegroOAuth();
      const owner = await resolveSharedAccountId(service, user.id, getMembers);
      const response = await service.api(owner, '/messaging/message-attachments/' + attachment[1], { headers: { Accept: '*/*' } });
      if (!response.ok || !response.body) return json({ error: 'Allegro nie udostępniło załącznika.' }, response.status === 404 ? 404 : 502);
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 10 * 1024 * 1024) {
          await reader.cancel();
          return json({ error: 'Załącznik przekracza limit podglądu 10 MB.' }, 413);
        }
        chunks.push(value);
      }
      const bytes = Buffer.concat(chunks);
      const type = isMessagePdf(bytes) ? 'application/pdf' : ['image/jpeg', 'image/png', 'image/gif', 'image/webp'].find(type => imageExtension(bytes, type));
      if (!type) return json({ error: 'Nieobsługiwany format załącznika.' }, 415);
      return new Response(bytes, { headers: { 'Content-Type': type, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
    } catch {
      return json({ error: 'Nie udało się pobrać załącznika z Allegro.' }, 502);
    }
  }
  if (url.pathname === '/v1/admin/allegro/messaging/messages') {
    if (request.method !== 'POST') return json({ error: 'Niedozwolona metoda.' }, 405);
    let payload: ReturnType<typeof newAllegroMessage>;
    let files: File[] = [];
    try { const input = await readMessageInput(request, { allowPdf: true }); payload = newAllegroMessage(input); files = input.files || []; }
    catch (error) { return json({ error: error instanceof Error ? error.message : 'Nieprawidłowa wiadomość.' }, 400); }
    try {
      const service = new AllegroOAuth();
      const accountId = await resolveSharedAccountId(service, user.id, getMembers);
      const buyer = await allegroMessageRecipient(service, accountId, payload.order.id);
      if (buyer.login !== payload.recipient.login) return json({ error: 'Odbiorca zamówienia zmienił się. Pobierz kupującego ponownie.' }, 409);
      payload.recipient.login = buyer.login;
      const attachments = await uploadAllegroMessageFiles(service, accountId, files);
      const response = await service.api(accountId, '/messaging/messages', { method: 'POST', body: JSON.stringify({ ...payload, ...(attachments.length ? { attachments } : {}) }) });
      const data = await response.json().catch(() => null);
      if (!response.ok) return json({ error: response.status === 403 ? 'Połącz ponownie konto Allegro, udzielając dostępu do Centrum wiadomości.' : response.status === 422 ? 'Allegro odrzuciło wiadomość. Sprawdź login kupującego i identyfikator jego zamówienia.' : 'Nie udało się wysłać wiadomości do Allegro.' }, response.status);
      if (!data) return json({ error: 'Brak potwierdzenia wysyłki. Sprawdź rozmowy przed ponowieniem.' }, 502);
      return json(data, response.status);
    } catch (error) { return json({ error: error instanceof Error ? error.message : 'Nie udało się wysłać wiadomości.' }, error instanceof AllegroError ? error.status : 502); }
  }
  const messaging = url.pathname.match(/^\/v1\/admin\/allegro\/messaging\/threads(?:\/([a-zA-Z0-9_-]{1,200})\/messages)?$/);
  if (messaging) {
    if (request.method !== 'GET' && !(request.method === 'POST' && messaging[1])) return json({ error: 'Niedozwolona metoda.' }, 405);
    try {
      const service = new AllegroOAuth();
      const accountId = await resolveSharedAccountId(service, user.id, getMembers);
      const offset = Number(url.searchParams.get('offset') || 0);
      if (!Number.isSafeInteger(offset) || offset < 0) return json({ error: 'Nieprawidłowa strona.' }, 400);
      let init: RequestInit = {};
      if (request.method === 'POST') {
        const body = await readMessageInput(request, { allowPdf: true });
        if (typeof body.text !== 'string' || !body.text.trim() || body.text.length > 2000) return json({ error: 'Wpisz odpowiedź do 2000 znaków.' }, 400);
        const attachments = await uploadAllegroMessageFiles(service, accountId, body.files);
        init = { method: 'POST', body: JSON.stringify({ text: body.text.trim(), ...(attachments.length ? { attachments } : {}) }) };
      }
      const limit = Number(url.searchParams.get('limit') || 20);
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 20) return json({ error: 'Nieprawidłowy limit wiadomości.' }, 400);
      const path = '/messaging/threads' + (messaging[1] ? `/${messaging[1]}/messages` : '') + (request.method === 'GET' ? `?limit=${limit}&offset=${offset}` : '');
      if (request.method === 'POST') allegroReplyStatus.forget(accountId, messaging[1]);
      const response = await service.api(accountId, path, init);
      const data = await response.json().catch(() => null);
      if (!response.ok) return json({ error: response.status === 403 ? 'Brak uprawnień do wiadomości. Połącz ponownie konto Allegro w Integracjach, udzielając dostępu do Centrum wiadomości.' : 'Nie udało się obsłużyć wiadomości Allegro.' }, response.status);
      if (!data) return json({ error: 'Nieprawidłowa odpowiedź Allegro.' }, 502);
      if (!messaging[1] && Array.isArray(data.threads)) {
        allegroReplyStatus.apply(accountId, data.threads);
        await applyClosures(accountId, 'allegro', data.threads, (row: { id: string; lastMessageDateTime: string }) => String(Date.parse(row.lastMessageDateTime)));
      }
      if (messaging[1] && request.method === 'GET' && offset === 0 && Array.isArray(data.messages)) {
        allegroReplyStatus.remember(accountId, messaging[1], data.messages);
      }
      return json(data, response.status);
    } catch (error) { return json({ error: error instanceof Error ? error.message : 'Błąd wiadomości Allegro.' }, error instanceof AllegroError || error instanceof MessageAttachmentError ? error.status : 502); }
  }
  if (url.pathname === '/v1/admin/mailbox') {
    try {
      if (request.method === 'GET') {
        try {
          const mailbox = await getMailbox(user.id);
          return json({ mailbox: mailbox ? { id: mailbox.id, provider: mailbox.provider, email: mailbox.email, imapHost: mailbox.imapHost, imapPort: mailbox.imapPort, imapSecure: mailbox.imapSecure, smtpHost: mailbox.smtpHost, smtpPort: mailbox.smtpPort, smtpSecure: mailbox.smtpSecure, updatedAt: mailbox.updatedAt } : null, providers });
        } catch (error) {
          if (error instanceof MailboxDecryptionError) return json({ error: error.message, mailboxNeedsReconfiguration: true }, 409);
          throw error;
        }
      }
      if (request.method === 'DELETE') { await removeMailbox(user.id); return json({ deleted: true }); }
      if (request.method !== 'POST') return json({ error: 'Niedozwolona metoda.' }, 405);
      const input = await readMessageInput(request, { allowPdf: true });
      if (input.files && input.action !== 'reply') return json({ error: 'Wybierz wiadomość do odpowiedzi.' }, 400);
      if (input.action === 'test') { const mailbox = await getMailbox(user.id); if (!mailbox) return json({ error: 'Najpierw zapisz konfigurację skrzynki.' }, 400); await testMailbox(mailbox); return json({ ok: true, message: 'Połączenia IMAP i SMTP działają.' }); }
      if (input.action === 'folders') return json(await listMailboxFolders(user.id));
      if (input.action === 'messages') return json(await listMailboxMessages(user.id, String(input.folder || 'INBOX')));
      if (input.action === 'message') return json(await readMailboxMessage(user.id, String(input.id || ''), String(input.folder || 'INBOX')));
      if (input.action === 'reply') return json(await sendMailboxReply(user.id, String(input.id || ''), String(input.body || ''), String(input.folder || 'INBOX'), input.files));
      const mailbox = await saveMailbox(user.id, input as any); return json({ mailbox }, 201);
    } catch (error) { return json({ error: error instanceof Error ? error.message : 'Nie udało się obsłużyć skrzynki pocztowej.' }, 400); }
  }
  if (request.method === 'POST' && url.pathname === '/v1/admin/csv/stores') {
    try {
      const base = (process.env.PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? '').replace(/\/$/, '');
      const response = await fetch(`${base}/rest/v1/organization_members?user_id=eq.${encodeURIComponent(user.id)}&select=organization_id&order=created_at.asc`, {
        headers: { apikey: process.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY ?? '', Authorization: request.headers.get('authorization') ?? '' }, signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error('Nie udało się potwierdzić firmy.');
      const memberships = await response.json();
      if (memberships.length !== 1) return json({ error: 'Import wymaga konta przypisanego do jednej firmy.' }, 409);
      const id = `csv_${hash(String(memberships[0].organization_id)).slice(0, 32)}`;
      const now = new Date().toISOString();
      const connection: Connection = { owner_id: user.id, secret_hash: '', metadata: { name: 'Produkty bez sklepu', platform: 'csv', site_url: '', catalog_status: 'imported' }, created_at: now, updated_at: now };
      const existing = await find(id);
      if (existing && (!await findOwned(id, user.id, getMembers) || existing.metadata.platform !== 'csv')) return json({ error: 'Brak dostępu do magazynu CSV.' }, 403);
      await registerConnection(request, user.id, id, existing || connection, 'csv');
      await blobs.setJSON(`store:${id}`, connection, { onlyIfNew: true });
      return json({ store_id: id }, 201);
    } catch (error) { return json({ error: error instanceof Error ? error.message : 'Nie udało się utworzyć magazynu CSV.', ...(error instanceof CSVSchemaRequiredError ? { code: error.code } : {}) }, 503); }
  }
  const csvImport = url.pathname.match(/^\/v1\/admin\/csv\/stores\/([\w-]+)\/import$/);
  if (request.method === 'POST' && csvImport) {
    const current = await findOwned(csvImport[1], user.id, getMembers);
    if (!current || current.metadata.platform !== 'csv') return json({ error: 'Nie znaleziono magazynu CSV.' }, 404);
    let rows: Array<{ row: number; product: Record<string, unknown> }>;
    try {
      const raw = await request.text(); if (raw.length > 1_000_000) return json({ error: 'Partia importu jest zbyt duża.' }, 413);
      const input = JSON.parse(raw);
      if (!Array.isArray(input.rows) || !input.rows.length || input.rows.length > 25) throw new Error('Partia musi zawierać od 1 do 25 produktów.');
      rows = input.rows;
      if (rows.some(row => !row || !Number.isInteger(row.row) || !row.product || typeof row.product !== 'object')) throw new Error('Nieprawidłowe wiersze importu.');
    } catch (error) { return json({ error: error instanceof Error ? error.message : 'Nieprawidłowa partia importu.' }, 400); }
    const results = await mapConcurrent(rows, 4, async (row): Promise<CSVResult> => {
      try {
        const product = normalizeCSVProduct(row.product);
        const id = hash(product.sku);
        const key = `product:${csvImport[1]}:${id}`;
        const saved = await blobs.setJSON(key, csvCatalogProduct(product, id), { onlyIfNew: true });
        if (saved.modified) return { row: row.row, sku: product.sku, status: 'imported', message: 'Dodano produkt.' };
        // Re-import adds missing gallery images without replacing edited product fields or manually added images.
        const existing = await blobs.get(key, { type: 'json' }) as any;
        const currentImages = Array.isArray(existing?.images) ? existing.images : [];
        const urls = new Set(currentImages.map((image: any) => typeof image === 'string' ? image : image?.url || image?.src).filter((value: any) => typeof value === 'string'));
        const mergedImages = [...currentImages, ...csvCatalogProduct(product, id).images.filter(image => !urls.has(image.url))];
        if (mergedImages.length > currentImages.length) {
          await blobs.setJSON(key, { ...existing, images: mergedImages });
          return { row: row.row, sku: product.sku, status: 'imported', message: 'Uzupelniono galerie o brakujace zdjecia.' };
        }
        return { row: row.row, sku: product.sku, status: 'skipped', message: 'SKU juz istnieje w tym magazynie. Pozostawiono dotychczasowe dane.' };
      } catch (error) { return { row: row.row, status: 'error', message: error instanceof Error ? error.message : 'Nie udało się zapisać produktu.' }; }
    });
    return json({ results });
  }
  if (url.pathname === '/v1/admin/ai/settings') {
    try {
      if (request.method === 'GET') return json({ ...await aiStatus(`organization:${tenant.organization_id}`), canManage: tenant.role === 'owner' });
      if (request.method === 'PUT') {
        if (tenant.role !== 'owner') return json({ error: 'Konfiguracją AI zarządza właściciel firmy.' }, 403);
        const raw = await request.text();
        if (raw.length > 450_000) return json({ error: 'Konfiguracja jest zbyt duża.' }, 413);
        return json(await saveAISettings(`organization:${tenant.organization_id}`, JSON.parse(raw)));
      }
      return json({ error: 'Niedozwolona metoda.' }, 405);
    } catch (error) {
      return json({ error: error instanceof AIError ? error.message : 'Nie udało się zapisać konfiguracji AI.' }, error instanceof AIError ? error.status : 400);
    }
  }
  if (url.pathname === '/v1/admin/ai/product-descriptions') {
    if (request.method !== 'POST') return json({ error: 'Niedozwolona metoda.' }, 405);
    try {
      const raw = await request.text();
      if (raw.length > 60_000) return json({ error: 'Dane produktu są zbyt duże.' }, 413);
      return json(await generateDescriptions(`organization:${tenant.organization_id}`, JSON.parse(raw)));
    } catch (error) {
      return json({ error: error instanceof AIError ? error.message : 'Nie udało się wygenerować opisu.' }, error instanceof AIError ? error.status : 400);
    }
  }
  if (url.pathname === '/v1/admin/ai/message-translations') {
    if (request.method !== 'POST') return json({ error: 'Niedozwolona metoda.' }, 405);
    try {
      const raw = await request.text();
      if (raw.length > 65_000) return json({ error: 'Tekst jest zbyt długi.' }, 413);
      return json(await translateMessage(`organization:${tenant.organization_id}`, JSON.parse(raw)));
    } catch (error) {
      return json({ error: error instanceof AIError ? error.message : 'Nie udało się przetłumaczyć wiadomości.' }, error instanceof AIError ? error.status : 400);
    }
  }
  if (url.pathname === '/v1/admin/ai/message-replies') {
    if (request.method !== 'POST') return json({ error: 'Niedozwolona metoda.' }, 405);
    try {
      const raw = await request.text();
      if (raw.length > 55_000) return json({ error: 'Historia rozmowy jest zbyt długa.' }, 413);
      const input = JSON.parse(raw);
      let context;
      if (input.marketplace === 'allegro') {
        if (typeof input.threadId !== 'string' || !/^[\w-]{1,256}$/.test(input.threadId)) return json({ error: 'Wybierz prawidłową rozmowę Allegro.' }, 400);
        const service = new AllegroOAuth();
        const owner = await resolveSharedAccountId(service, user.id, getMembers);
        context = await allegroCommerceContext(service, owner, input.threadId, 0);
      } else if (input.marketplace === 'ebay') {
        const conversationOffset = input.conversationOffset ?? 0;
        if (typeof input.threadId !== 'string' || !input.threadId.length || input.threadId.length > 256 || /[\s\u0000-\u001f]/u.test(input.threadId)
          || !Number.isSafeInteger(conversationOffset) || conversationOffset < 0 || conversationOffset > 100000 || conversationOffset % 25) {
          return json({ error: 'Wybierz prawidłową rozmowę eBay.' }, 400);
        }
        const service = new EbayOAuth();
        const owner = await resolveSharedAccountId(service, user.id, getMembers);
        context = await service.commerceContext(owner, input.threadId, conversationOffset, 0);
      }
      return json(await generateMessageReply(`organization:${tenant.organization_id}`, input, fetch, context));
    } catch (error) {
      const known = error instanceof AIError || error instanceof EbayError || error instanceof AllegroError || error instanceof MessageContextError;
      return json({ error: known ? error.message : 'Nie udało się przygotować odpowiedzi AI.' }, known ? error.status : 400);
    }
  }
  if (url.pathname === '/v1/admin/ai/message-settings') {
    try {
      if (request.method === 'GET') return json({ ...await messageResponderSettings(`organization:${tenant.organization_id}`), canManage: tenant.role === 'owner' });
      if (request.method !== 'PUT') return json({ error: 'Niedozwolona metoda.' }, 405);
      if (tenant.role !== 'owner') return json({ error: 'Konfiguracją AI zarządza właściciel firmy.' }, 403);
      const raw = await request.text();
      if (raw.length > 240_000) return json({ error: 'Materiały stylu są zbyt duże.' }, 413);
      return json(await saveMessageResponderSettings(`organization:${tenant.organization_id}`, JSON.parse(raw)));
    } catch (error) {
      return json({ error: error instanceof AIError ? error.message : 'Nie udało się zapisać ustawień Email responder.' }, error instanceof AIError ? error.status : 400);
    }
  }
  const parametersMatch = url.pathname.match(/^\/v1\/admin\/allegro\/categories\/(\d{1,30})\/parameters$/);
  if (parametersMatch) {
    if (request.method !== 'GET') return json({ error: 'Niedozwolona metoda.' }, 405);
    try {
      const service = new AllegroOAuth();
      const accountId = await resolveSharedAccountId(service, user.id, getMembers);
      return json(await loadAllegroParameters(service, accountId, parametersMatch[1]));
    } catch (error) { return json({ error: error instanceof AllegroError ? error.message : 'Nie udało się pobrać parametrów Allegro.' }, error instanceof AllegroError ? error.status : 503); }
  }
  if (url.pathname === '/v1/admin/allegro/categories') {
    if (request.method !== 'GET') return json({ error: 'Niedozwolona metoda.' }, 405);
    try {
      const service = new AllegroOAuth();
      const accountId = await resolveSharedAccountId(service, user.id, getMembers);
      if (url.searchParams.has('parent')) return json(await listAllegroCategories(service, accountId, url.searchParams.get('parent') || ''));
      return json(await searchAllegroCategories(service, accountId, url.searchParams.get('phrase') || ''));
    } catch (error) { return json({ error: error instanceof AllegroError ? error.message : 'Nie udało się pobrać kategorii Allegro.' }, error instanceof AllegroError ? error.status : 503); }
  }
  if (url.pathname === '/v1/admin/allegro/catalog/products') {
    if (request.method !== 'GET') return json({ error: 'Niedozwolona metoda.' }, 405);
    try {
      const service = new AllegroOAuth();
      const accountId = await resolveSharedAccountId(service, user.id, getMembers);
      return json(await searchAllegroProducts(service, accountId, url.searchParams.get('phrase') || '', url.searchParams.get('mode') || ''));
    } catch (error) { return json({ error: error instanceof AllegroError ? error.message : 'Nie udało się pobrać produktów Allegro.' }, error instanceof AllegroError ? error.status : 503); }
  }
  const offerSourceLink = url.pathname.match(/^\/v1\/admin\/allegro\/offers\/(\d{1,30})\/source-link$/);
  if (offerSourceLink) {
    if (request.method !== 'POST') return json({ error: 'Niedozwolona metoda.' }, 405);
    try {
      const input = await request.json() as { sku?: unknown };
      if (typeof input.sku !== 'string' || !input.sku.trim() || input.sku.trim().length > 100) return json({ error: 'Wpisz dokładne SKU produktu Sellnexo.' }, 400);
      const sku = input.sku.trim().toLocaleLowerCase('pl');
      const service = new AllegroOAuth();
      const accountId = await resolveSharedAccountId(service, user.id, getMembers);
      const status = await service.status(accountId);
      if (!status.account?.id) return json({ error: 'Połącz konto Allegro, aby przypisać ofertę.' }, 409);
      const offerResponse = await service.api(accountId, `/sale/product-offers/${offerSourceLink[1]}`);
      if (!offerResponse.ok) return json({ error: 'Nie udało się potwierdzić oferty na połączonym koncie Allegro.' }, 502);
      const candidates = await findProductsBySku(sku, user.id, getMembers);
      if (candidates.length !== 1) return json({ error: candidates.length ? `SKU pasuje do ${candidates.length} produktów. Użyj SKU unikalnego dla właściwego produktu.` : `Nie znaleziono produktu Sellnexo o SKU „${input.sku.trim()}”. Sprawdź SKU w katalogu produktów.` }, 409);
      const { storeId, productId } = candidates[0];
      await blobs.setJSON(`allegro-offer-source:${user.id}:${offerSourceLink[1]}`, { offerId: offerSourceLink[1], sellerId: status.account.id, storeId, productId, linkedAt: new Date().toISOString() });
      return json({ linked: true, storeId, productId });
    } catch (error) { return json({ error: error instanceof Error ? error.message : 'Nie udało się powiązać oferty z produktem.' }, error instanceof AllegroError ? error.status : 503); }
  }
  const resolveOfferSource = async (service: AllegroOAuth, accountId: string, offerId: string, knownOffer?: { external?: { id?: string } }) => {
    const status = await service.status(accountId);
    const explicitLinks: Array<{ ownerId: string; storeId: string; productId: string }> = [];
    let staleExplicitLink = false;
    for (const ownerId of await getMembers()) {
      const link = await blobs.get(`allegro-offer-source:${ownerId}:${offerId}`, { type: 'json' }) as any;
      if (!link || link.offerId !== offerId || link.sellerId !== status.account?.id) continue;
      if (typeof link.storeId === 'string' && typeof link.productId === 'string' && await findOwned(link.storeId, user.id, getMembers)) explicitLinks.push({ ownerId, storeId: link.storeId, productId: link.productId });
    }
    if (explicitLinks.length > 1) throw new AllegroError('Do oferty zapisano kilka powiązań. Nie zmieniono opisu.', 409);
    if (explicitLinks.length === 1) {
      const { storeId, productId } = explicitLinks[0];
      const product = await blobs.get(`product:${storeId}:${productId}`, { type: 'json' }) as any;
      if (!product) {
        // A CSV re-import can replace a product while the offer still points at
        // the old catalog ID. Remove only this stale link and let the existing
        // receipt/SKU resolution below repair it when the match is unique.
        await blobs.delete(`allegro-offer-source:${explicitLinks[0].ownerId}:${offerId}`);
        staleExplicitLink = true;
      } else {
        const overrides = await blobs.get(`product-override:${storeId}:${productId}`, { type: 'json' }) as any;
        const source = { ...product, ...overrides, __sellioStoreId: storeId };
        return source;
      }
    }
    // A publication receipt identifies the exact product without scanning its entire catalog.
    const matches: Array<{ storeId: string; productId: string }> = [];
    if (!staleExplicitLink) {
      for (const ownerId of await getMembers()) {
        const prefix = `allegro-publication:${ownerId}:`;
        const entries = await listBlobEntries(prefix);
        const receipts = await blobs.getMany(entries.map(entry => entry.key));
        for (const entry of entries) {
          const receipt = receipts.get(entry.key);
          if (String(receipt?.offerId) !== offerId) continue;
          if (receipt.sellerId && receipt.sellerId !== status.account?.id) continue;
          const [storeId, productId] = entry.key.slice(prefix.length).split(':');
          if (storeId && productId && await findOwned(storeId, user.id, getMembers)) matches.push({ storeId, productId });
        }
      }
    }
    if (!matches.length) {
      let offerSku = typeof knownOffer?.external?.id === 'string' ? knownOffer.external.id.trim() : '';
      if (!knownOffer) try {
        const offerResponse = await service.api(accountId, `/sale/product-offers/${offerId}`);
        if (offerResponse.ok) { const offer = await offerResponse.json().catch(() => null); offerSku = typeof offer?.external?.id === 'string' ? offer.external.id.trim() : ''; }
      } catch { /* Missing identity is reported below; never guess a source product. */ }
      if (offerSku) {
        const skuMatches = await findProductsBySku(offerSku, user.id, getMembers);
        if (skuMatches.length > 1) throw new AllegroError(`Sygnatura oferty „${offerSku}” pasuje do ${skuMatches.length} produktów Sellnexo. Użyj ręcznego powiązania, aby wybrać właściwy.`, 409);
        if (skuMatches.length === 1) {
          const { storeId, productId } = skuMatches[0];
          await blobs.setJSON(`allegro-offer-source:${user.id}:${offerId}`, { offerId, sellerId: status.account?.id, storeId, productId, linkedAt: new Date().toISOString(), matchedBy: 'external.id' });
          const product = await blobs.get(`product:${storeId}:${productId}`, { type: 'json' }) as any;
          if (!product) throw new AllegroError('Powiązany produkt został usunięty z Sellnexo.', 404);
          const overrides = await blobs.get(`product-override:${storeId}:${productId}`, { type: 'json' }) as any;
          const source = { ...product, ...overrides, __sellioStoreId: storeId };
          return source;
        }
      }
    }
    if (matches.length !== 1) throw new AllegroError('Brak jednoznacznego powiązania oferty z produktem Sellnexo. Nie zmieniono oferty.', 409);
    const { storeId, productId } = matches[0];
    const product = await blobs.get(`product:${storeId}:${productId}`, { type: 'json' }) as any;
    if (!product) throw new AllegroError('Powiązany produkt został usunięty z Sellnexo.', 404);
    const overrides = await blobs.get(`product-override:${storeId}:${productId}`, { type: 'json' }) as any;
    const source = { ...product, ...overrides, __sellioStoreId: storeId };
    return source;
  };
  const loadAssignedTemplate = async (ownerId: string, product: Record<string, unknown> | undefined, storeId: string | undefined) => {
    if (!product || !storeId) return undefined;
    const entries = await draftBlobs.list({ prefix: `allegro-template:${ownerId}:` });
    const templates = (await Promise.all(entries.blobs.map(entry => draftBlobs.get(entry.key, { type: 'json' })))).filter((value): value is AllegroTemplate => Boolean(value && typeof value === 'object'));
    return templateForProduct(templates, product, storeId);
  };
  const loadSourceProduct = async (storeId: string, productId: string): Promise<Record<string, unknown> | undefined> => {
    const product = await blobs.get(`product:${storeId}:${productId}`, { type: 'json' }) as Record<string, unknown> | null;
    if (!product) return undefined;
    const overrides = await blobs.get(`product-override:${storeId}:${productId}`, { type: 'json' }) as Record<string, unknown> | null;
    return { ...product, ...(overrides || {}), __sellioStoreId: storeId };
  };
  const offerSource = url.pathname.match(/^\/v1\/admin\/allegro\/offers\/(\d{1,30})\/source$/);
  if (offerSource) {
    if (request.method !== 'GET') return json({ error: 'Niedozwolona metoda.' }, 405);
    try {
      const service = new AllegroOAuth();
      const accountId = await resolveSharedAccountId(service, user.id, getMembers);
      const source = await resolveOfferSource(service, accountId, offerSource[1]);
      const template = await loadAssignedTemplate(user.id, source, String(source.__sellioStoreId || ''));
      return json({ ...contentPatch(offerContentForProduct(template, source)), productName: source.name || source.title || '', productPrice: productTemplatePrice(source) });
    } catch (error) { return json({ error: error instanceof Error ? error.message : 'Nie udało się odczytać produktu.' }, error instanceof AllegroError ? error.status : 503); }
  }
  const activateOffer = url.pathname.match(/^\/v1\/admin\/allegro\/offers\/(\d{1,30})\/activate$/);
  const relistOffer = url.pathname.match(/^\/v1\/admin\/allegro\/offers\/(\d{1,30})\/relist$/);
  const removeOffer = url.pathname.match(/^\/v1\/admin\/allegro\/offers\/(\d{1,30})\/(end|delete-draft|hide-ended)$/);
  if (removeOffer) {
    if (request.method !== 'POST') return json({ error: 'Niedozwolona metoda.' }, 405);
    try {
      const service = new AllegroOAuth();
      const accountId = await resolveSharedAccountId(service, user.id, getMembers);
      if (removeOffer[2] === 'hide-ended') return json(await hideEndedOffer(draftBlobs, service, accountId, removeOffer[1]));
      return json(await removeAllegroOffer(service, accountId, removeOffer[1], removeOffer[2] as 'end' | 'delete-draft'));
    } catch (error) { return json({ error: error instanceof Error ? error.message : 'Nie udało się wykonać operacji. Sprawdź stan oferty na Allegro przed ponowieniem.' }, error instanceof AllegroError ? error.status : 503); }
  }
  if (activateOffer) {
    if (request.method !== 'POST') return json({ error: 'Niedozwolona metoda.' }, 405);
    try {
      const service = new AllegroOAuth();
      const accountId = await resolveSharedAccountId(service, user.id, getMembers);
      const result = await activateAllegroOffer(service, accountId, activateOffer[1], async current => {
        const source = await resolveOfferSource(service, accountId, activateOffer[1], current);
        const template = await loadAssignedTemplate(user.id, source, String(source.__sellioStoreId || ''));
        const rendered = offerContentForProduct(template, source);
        return { description: rendered.description, images: rendered.images };
      }, 'INACTIVE', async (body, current) => {
        const account = await service.status(accountId);
        if (!account.connected || !account.account?.id) throw new AllegroError('Połącz konto Allegro.', 409);
        return enqueueOperation(user.id, accountId, 'allegro.offer.sync', `offer:${activateOffer[1]}`,
          { organizationId: tenant.organization_id, offerId: activateOffer[1], body, version: contentVersion(current), expectedStatus: 'INACTIVE' }, account.account.id, request.headers.get('Idempotency-Key') || undefined);
      });
      if (result.pending) await rememberPublication(draftBlobs, accountId, activateOffer[1], result.operation);
      return json(result, result.job ? 202 : 200);
    } catch (error) { return json({ error: error instanceof AllegroError ? error.message : 'Nie udało się wystawić szkicu.' }, error instanceof AllegroError ? error.status : 503); }
  }
  if (relistOffer) {
    if (request.method !== 'POST') return json({ error: 'Niedozwolona metoda.' }, 405);
    try {
      const service = new AllegroOAuth();
      const accountId = await resolveSharedAccountId(service, user.id, getMembers);
      const result = await activateAllegroOffer(service, accountId, relistOffer[1], async current => {
        const source = await resolveOfferSource(service, accountId, relistOffer[1], current);
        const template = await loadAssignedTemplate(user.id, source, String(source.__sellioStoreId || ''));
        const rendered = offerContentForProduct(template, source);
        return { description: rendered.description, images: rendered.images };
      }, 'ENDED', async (body, current) => {
        const account = await service.status(accountId);
        if (!account.connected || !account.account?.id) throw new AllegroError('Połącz konto Allegro.', 409);
        return enqueueOperation(user.id, accountId, 'allegro.offer.sync', `offer:${relistOffer[1]}`,
          { organizationId: tenant.organization_id, offerId: relistOffer[1], body, version: contentVersion(current), expectedStatus: 'ENDED' }, account.account.id, request.headers.get('Idempotency-Key') || undefined);
      });
      if (result.pending) await rememberPublication(draftBlobs, accountId, relistOffer[1], result.operation);
      return json(result, result.job ? 202 : 200);
    } catch (error) { return json({ error: error instanceof AllegroError ? error.message : 'Nie udało się wystawić oferty ponownie.' }, error instanceof AllegroError ? error.status : 503); }
  }
  const repairOffer = url.pathname.match(/^\/v1\/admin\/allegro\/offers\/(\d{1,30})\/repair$/);
  if (repairOffer) {
    if (request.method !== 'POST') return json({ error: 'Niedozwolona metoda.' }, 405);
    try {
      const body = await request.json();
      const service = new AllegroOAuth();
      const accountId = await resolveSharedAccountId(service, user.id, getMembers);
      return json(await repairAllegroOffer(service, accountId, repairOffer[1], body));
    } catch (error) { return json({ error: error instanceof AllegroError ? error.message : 'Nie udało się zapisać poprawek szkicu.' }, error instanceof AllegroError ? error.status : 503); }
  }
  const managedOffer = url.pathname.match(/^\/v1\/admin\/allegro\/offers(?:\/(\d{1,30})(?:\/operations\/([a-zA-Z0-9-]{1,100}))?)?$/);
  if (managedOffer) {
    if (request.method !== 'GET' && !(request.method === 'PATCH' && managedOffer[1] && !managedOffer[2])) return json({ error: 'Niedozwolona metoda.' }, 405);
    try {
      const service = new AllegroOAuth();
      const accountId = await resolveSharedAccountId(service, user.id, getMembers);
      if (request.method === 'PATCH') {
        const raw = await request.text();
        if (raw.length > 100000) return json({ error: 'Zbyt duża aktualizacja.' }, 413);
        let body;
        try { body = JSON.parse(raw); } catch { return json({ error: 'Nieprawidłowe dane JSON.' }, 400); }
        const patch = contentPatch(body);
        if (typeof body.version !== 'string' || !/^[a-f0-9]{64}$/.test(body.version)) return json({ error: 'Brak wersji oferty.' }, 400);
        const account = await service.status(accountId);
        if (!account.connected || !account.account?.id) return json({ error: 'Połącz konto Allegro.' }, 409);
        return json(await enqueueOperation(user.id, accountId, 'allegro.offer.sync', `offer:${managedOffer[1]}`,
          { organizationId: tenant.organization_id, offerId: managedOffer[1], body: patch, version: body.version }, account.account.id, request.headers.get('Idempotency-Key') || undefined), 202);
      }
      return json(managedOffer[1] ? await manageOffers(service, accountId, request, managedOffer[1], managedOffer[2]) : await listVisibleOffers(draftBlobs, service, accountId, request));
    } catch (error) { return json({ error: error instanceof AllegroError ? error.message : 'Nie udało się obsłużyć oferty. Sprawdź jej stan przed ponownym zapisem.' }, error instanceof AllegroError ? error.status : 503); }
  }
  if (/^\/v1\/admin\/allegro\/(bindings|shipping-rates|responsible-persons|responsible-producers)$/.test(url.pathname)) {
    try {
      const service = new AllegroOAuth();
      const accountId = await resolveSharedAccountId(service, user.id, getMembers);
      const directory = await allegroDirectory(request, service, accountId, draftBlobs, tenant.organization_id, user.id);
      return json({ ...directory, canManage: ['admin', 'owner'].includes(tenant.role) });
    } catch (error) {
      return json({ error: error instanceof AllegroError ? error.message : 'Nie udało się odczytać lub zapisać ustawień Allegro.' }, error instanceof AllegroError ? (error.status === 401 ? 409 : error.status) : 503);
    }
  }
  if (url.pathname === '/v1/admin/allegro/settings') {
    if (request.method !== 'GET') return json({ error: 'Niedozwolona metoda.' }, 405);
    try {
      const service = new AllegroOAuth();
      const accountId = await resolveSharedAccountId(service, user.id, getMembers);
      return json(await loadAllegroSettings(service, accountId));
    }
    catch (error) { return json({ error: error instanceof AllegroError ? error.message : 'Nie udało się pobrać ustawień sprzedaży Allegro.' }, error instanceof AllegroError ? (error.status === 401 ? 409 : error.status) : 503); }
  }
  if (['/v1/admin/allegro/status', '/v1/admin/allegro/connect', '/v1/admin/allegro/check', '/v1/admin/allegro/connection'].includes(url.pathname)) {
    try {
      const service = new AllegroOAuth();
      const accountId = await resolveSharedAccountId(service, user.id, getMembers);
      if (request.method === 'GET' && url.pathname.endsWith('/status')) return json(await service.status(accountId));
      if (request.method === 'POST' && url.pathname.endsWith('/connect')) {
        if (accountId !== user.id) return json({ error: 'Tylko właściciel połączenia może ponownie połączyć konto Allegro.' }, 403);
        const result = await service.start(accountId);
        return Response.json({ url: result.url }, { headers: { 'Cache-Control': 'no-store', 'Set-Cookie': result.cookie } });
      }
      if (request.method === 'POST' && url.pathname.endsWith('/check')) return json(await service.check(accountId));
      if (request.method === 'DELETE' && url.pathname.endsWith('/connection')) {
        if (accountId !== user.id) return json({ error: 'Tylko właściciel połączenia może odłączyć konto Allegro.' }, 403);
        const result = await service.disconnect(accountId);
        return Response.json(result, { headers: { 'Cache-Control': 'no-store', 'Set-Cookie': oauthCookie('', 0) } });
      }
      return json({ error: 'Niedozwolona metoda.' }, 405);
    } catch (error) { return json({ error: error instanceof AllegroError ? error.message : 'Nie udało się obsłużyć połączenia Allegro. Spróbuj ponownie.' }, error instanceof AllegroError ? (error.status === 401 ? 409 : error.status) : 503); }
  }
  if (url.pathname === '/v1/admin/allegro/orders' || url.pathname === '/v1/admin/allegro/orders/import') {
    try {
      const service = new AllegroOAuth();
      const accountId = await resolveSharedAccountId(service, user.id, getMembers);
      if (url.pathname.endsWith('/import')) {
        if (request.method !== 'POST') return json({ error: 'Niedozwolona metoda.' }, 405);
        const operationKey = request.headers.get('Idempotency-Key');
        if (!operationKey || !/^[a-zA-Z0-9:_-]{1,200}$/.test(operationKey)) return json({ error: 'Wymagany poprawny Idempotency-Key.' }, 400);
        const status = await service.status(accountId);
        if (!status.connected || !status.account?.id) return json({ error: 'Połącz konto Allegro.' }, 409);
        const job = await jobRPC<Job>('enqueue_order_import', { p_user: user.id, p_account: accountId, p_seller: status.account.id, p_operation: operationKey });
        return json({ job: publicJob(job) }, 202);
      }
      if (request.method !== 'GET') return json({ error: 'Niedozwolona metoda.' }, 405);
      return json(await listAllegroOrders(service, accountId));
    } catch (error) { return json({ error: error instanceof AllegroError ? error.message : 'Nie udało się pobrać zamówień Allegro.' }, error instanceof AllegroError ? (error.status === 401 ? 409 : error.status) : 503); }
  }
  if (url.pathname === '/v1/admin/ebay/offers') {
    if (request.method !== 'GET') return json({ error: 'Niedozwolona metoda.' }, 405);
    try {
      const service = new EbayOAuth();
      const accountId = await resolveSharedAccountId(service, user.id, getMembers);
      const offset = Number(url.searchParams.get('offset') || 0);
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000) return json({ error: 'Nieprawidłowa strona.' }, 400);
      const source = url.searchParams.get('source') || 'inventory';
      if (!['inventory', 'listings'].includes(source)) return json({ error: 'Nieprawidłowe źródło ofert.' }, 400);
      if (source === 'listings') return json(await service.activeListings(accountId, offset, true));
      return json(await service.inventoryOffers(accountId, offset, true));
    } catch (error) { return json({ error: error instanceof EbayError ? error.message : 'Nie udało się pobrać ofert eBay.' }, error instanceof EbayError ? error.status : 503); }
  }
  if (url.pathname === '/v1/admin/ebay/drafts') {
    try {
      const service = new EbayOAuth();
      const accountId = await resolveSharedAccountId(service, user.id, getMembers);
      const storage = getStore('sellnexo-ebay-drafts');
      const prefix = `${encodeURIComponent(accountId)}/`;
      if (request.method === 'GET') {
        const page = await storage.list({ prefix });
        const drafts = await Promise.all(page.blobs.map(item => storage.get(item.key, { type: 'json' })));
        return json({ drafts: drafts.filter(Boolean) });
      }
      if (request.method === 'PUT') {
        const draft = await request.json().catch(() => null);
        if (!draft || typeof draft.id !== 'string' || draft.id.length > 200 || !draft.id || typeof draft.name !== 'string' || !draft.name.trim() || draft.name.length > 80 || typeof draft.sku !== 'string' || draft.sku.length > 200 || !Number.isFinite(draft.price) || draft.price <= 0 || !Number.isSafeInteger(draft.quantity) || draft.quantity < 0 || JSON.stringify(draft).length > 100000 || draft.remote || draft.status !== 'draft') return json({ error: 'Nieprawidłowe dane szkicu.' }, 400);
        await storage.setJSON(`${prefix}${encodeURIComponent(draft.id)}`, draft);
        return json({ draft });
      }
      return json({ error: 'Niedozwolona metoda.' }, 405);
    } catch { return json({ error: 'Nie udało się obsłużyć szkiców eBay.' }, 503); }
  }
  if (url.pathname === '/v1/admin/ebay/messages') {
    if (!['GET', 'POST'].includes(request.method)) return json({ error: 'Niedozwolona metoda.' }, 405);
    try {
      const service = new EbayOAuth();
      const accountId = await resolveSharedAccountId(service, user.id, getMembers);
      if (request.method === 'POST') { const input = await readMessageInput(request); return json(await service.reply(accountId, input, input.files), 201); }
      const page = ebayMessagePage(await service.messagePage(accountId, url.searchParams));
      if (page.conversations) await applyClosures(accountId, 'ebay', page.conversations, row => row.latest.id);
      return json(page);
    } catch (error) {
      return json({ error: error instanceof EbayError || error instanceof AllegroError || error instanceof MessageAttachmentError ? error.message : 'Nie udało się obsłużyć wiadomości eBay.' }, error instanceof EbayError || error instanceof AllegroError || error instanceof MessageAttachmentError ? error.status : 503);
    }
  }
  if (['/v1/admin/ebay/status', '/v1/admin/ebay/connect', '/v1/admin/ebay/check', '/v1/admin/ebay/connection'].includes(url.pathname)) {
    try {
      const service = new EbayOAuth();
      const accountId = await resolveSharedAccountId(service, user.id, getMembers);
      if (request.method === 'GET' && url.pathname.endsWith('/status')) return json(await service.status(accountId));
      if (request.method === 'POST' && url.pathname.endsWith('/connect')) {
        const result = await service.start(accountId);
        return Response.json({ url: result.url }, { headers: { 'Cache-Control': 'no-store', 'Set-Cookie': result.cookie } });
      }
      if (request.method === 'POST' && url.pathname.endsWith('/check')) return json(await service.check(accountId));
      if (request.method === 'DELETE' && url.pathname.endsWith('/connection')) {
        return Response.json(await service.disconnect(accountId), { headers: { 'Cache-Control': 'no-store', 'Set-Cookie': ebayCookie('', 0) } });
      }
      return json({ error: 'Niedozwolona metoda.' }, 405);
    } catch (error) {
      return json({ error: error instanceof EbayError ? error.message : 'Nie udało się obsłużyć połączenia eBay.' }, error instanceof EbayError ? (error.status === 401 ? 409 : error.status) : 503);
    }
  }
  const invoiceRoute = url.pathname.match(/^\/v1\/admin\/fakturownia\/accounts\/([\w-]+)(?:\/(invoices)(?:\/(\d+)\/pdf)?)?$/);
  if (invoiceRoute) {
    try {
      const id = invoiceRoute[1];
      const connection = await findOwned(id, user.id, getMembers);
      if (!connection || connection.metadata.platform !== 'fakturownia') return json({ error: 'Nie znaleziono konta Fakturowni.' }, 404);
      const { fakturowniaRead, verifyFakturownia } = await import('../lib/fakturownia.ts');
      if (request.method === 'GET' && invoiceRoute[3]) {
        const response = await fakturowniaRead(connection.metadata, `/invoices/${invoiceRoute[3]}.pdf`);
        if (!(response.headers.get('content-type') || '').toLowerCase().includes('application/pdf')) return json({ error: 'Fakturownia nie zwróciła pliku PDF.' }, 502);
        return new Response(await response.arrayBuffer(), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="faktura-${invoiceRoute[3]}.pdf"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
      }
      if (request.method === 'GET' && invoiceRoute[2]) {
        const page = Number(url.searchParams.get('page') || 1);
        if (!Number.isSafeInteger(page) || page < 1 || page > 10000) return json({ error: 'Nieprawidłowy numer strony.' }, 422);
        const result = await (await fakturowniaRead(connection.metadata, `/invoices.json?page=${page}&per_page=25&period=all&order=issue_date.desc`)).json();
        if (!Array.isArray(result)) return json({ error: 'Nieprawidłowa lista faktur.' }, 502);
        return json({ page, has_more: result.length === 25, invoices: result.map(row => ({ id: row.id, number: row.number, kind: row.kind, buyer_name: row.buyer_name, issue_date: row.issue_date, price_gross: row.price_gross, currency: row.currency, status: row.status })) });
      }
      if (invoiceRoute[2]) return json({ error: 'Niedozwolona metoda.' }, 405);
      if (request.method === 'GET') return json({ id, name: connection.metadata.name, account_url: connection.metadata.site_url, checked_at: connection.metadata.checked_at });
      if (request.method === 'PUT') {
        const input = await request.json();
        if (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 100 || (input.api_token !== undefined && (typeof input.api_token !== 'string' || input.api_token.length > 4096))) return json({ error: 'Podaj nazwę konta i poprawny token.' }, 422);
        const metadata = { ...connection.metadata, name: input.name.trim(), api_token: input.api_token?.trim() || connection.metadata.api_token };
        await verifyFakturownia(metadata);
        const now = new Date().toISOString();
        await blobs.setJSON(`store:${id}`, { ...connection, metadata: { ...metadata, checked_at: now }, updated_at: now });
        await databaseRequest(`stores?${new URLSearchParams({ organization_id: `eq.${tenant.organization_id}`, external_id: `eq.${id}`, provider: 'eq.fakturownia' })}`, { method: 'PATCH', body: JSON.stringify({ name: metadata.name, updated_at: now }) });
        return json({ id, name: metadata.name, account_url: connection.metadata.site_url, checked_at: now });
      }
      if (request.method === 'DELETE') {
        await databaseRequest(`stores?${new URLSearchParams({ organization_id: `eq.${tenant.organization_id}`, external_id: `eq.${id}`, provider: 'eq.fakturownia' })}`, { method: 'DELETE' });
        await blobs.delete(`store:${id}`);
        return json({ disconnected: true });
      }
      return json({ error: 'Niedozwolona metoda.' }, 405);
    } catch (error) {
      const { FakturowniaError } = await import('../lib/fakturownia.ts');
      return json({ error: error instanceof FakturowniaError ? error.message : 'Nie udało się obsłużyć konta Fakturowni. Odśwież i spróbuj ponownie.' }, error instanceof FakturowniaError ? error.status : 503);
    }
  }
  if (request.method === 'POST' && url.pathname === '/v1/admin/fakturownia/connection') {
    let input: Record<string, unknown>; try { input = await request.json(); } catch { return json({ error: 'Nieprawidłowe dane formularza.' }, 400); }
    try {
      if (typeof input.name !== 'string' || !input.name.trim()) throw new Error('Nazwa połączenia jest wymagana.');
      if (typeof input.api_token !== 'string' || !input.api_token.trim()) throw new Error('Kod autoryzacyjny API jest wymagany.');
      const { fakturowniaOrigin, verifyFakturownia } = await import('../lib/fakturownia.ts');
      const accountUrl = fakturowniaOrigin(input.account_url);
      const duplicate = await (await databaseRequest(`stores?${new URLSearchParams({ organization_id: `eq.${tenant.organization_id}`, provider: 'eq.fakturownia', site_url: `eq.${accountUrl}`, select: 'id', limit: '1' })}`)).json();
      if (Array.isArray(duplicate) && duplicate.length) return json({ error: 'To konto jest już podłączone. Wybierz Konfiguruj przy istniejącym koncie, aby zmienić nazwę lub token.' }, 409);
      const account = new URL(accountUrl);
      await verifyFakturownia({ site_url: accountUrl, api_token: input.api_token.trim() });
      const id = `fa_${randomBytes(9).toString('hex')}`, now = new Date().toISOString();
      const connection: Connection = { secret_hash: hash(input.api_token.trim()), owner_id: user.id, metadata: { name: input.name.trim().slice(0, 100), site_url: accountUrl, platform: 'fakturownia', api_token: input.api_token.trim(), checked_at: now }, created_at: now, updated_at: now };
      await blobs.setJSON(`store:${id}`, connection);
      try { await registerConnection(request, user.id, id, connection, 'fakturownia'); }
      catch (error) { await blobs.delete(`store:${id}`); throw error; }
      return json({ connected: true, id, account: account.hostname }, 201);
    } catch (error) { return json({ error: error instanceof Error ? error.message : 'Nie udało się połączyć z Fakturownią.' }, 400); }
  }
  if (request.method === 'GET' && url.pathname === '/v1/admin/allegro/templates/categories') {
    try {
      const categories = new Map<string, { storeId: string; categoryId: string; categoryName: string; storeName?: string }>();
      const storeEntries = await listBlobEntries('store:');
      for (const entry of storeEntries) {
        const storeId = entry.key.slice('store:'.length);
        const connection = await blobs.get(entry.key, { type: 'json' }) as Connection | null;
        if (!connection || !await findOwned(storeId, user.id, getMembers)) continue;
        const storeName = String(connection.metadata?.name || '').trim() || undefined;
        const productEntries = await listBlobEntries(`product:${storeId}:`);
        const products = await mapConcurrent(productEntries, 10, entry => blobs.get(entry.key, { type: 'json' }) as Promise<Record<string, unknown> | null>);
        for (const product of products) {
          if (!Array.isArray(product?.categories)) continue;
          for (const category of product.categories) {
            const item = (category && typeof category === 'object' ? category : { name: category }) as Record<string, unknown>;
            const categoryId = String(item.id ?? item.slug ?? item.name ?? '').trim();
            const categoryName = String(item.name ?? item.slug ?? item.id ?? '').trim();
            if (!categoryId || !categoryName) continue;
            categories.set(`${storeId}:${categoryId}`, { storeId, categoryId, categoryName, ...(storeName ? { storeName } : {}) });
          }
        }
      }
      return json({ categories: [...categories.values()].sort((a, b) => `${a.storeName || ''} ${a.categoryName}`.localeCompare(`${b.storeName || ''} ${b.categoryName}`, 'pl')) });
    } catch { return json({ error: 'Nie udało się odczytać kategorii produktów.' }, 503); }
  }
  const templateMatch = url.pathname.match(/^\/v1\/admin\/allegro\/templates(?:\/(?!categories(?:\/|$))([\w-]+))?$/);
  if (templateMatch) {
    const prefix = `allegro-template:${user.id}:`;
    if (request.method === 'GET' && !templateMatch[1]) {
      try {
        const entries = await draftBlobs.list({ prefix });
        const templates = (await Promise.all(entries.blobs.map(entry => draftBlobs.get(entry.key, { type: 'json' })))).filter(Boolean);
        return json({ templates });
      } catch { return json({ error: 'Nie udało się odczytać szablonów.' }, 503); }
    }
    if (request.method === 'PUT' && templateMatch[1]) {
      try {
        const raw = await request.text();
        if (raw.length > 150_000) return json({ error: 'Szablon jest zbyt duży.' }, 413);
        const template = normalizeAllegroTemplate(JSON.parse(raw));
        if (template.id !== templateMatch[1]) return json({ error: 'Identyfikator szablonu nie pasuje do adresu.' }, 400);
        const key = `${prefix}${template.id}`;
        const existing = await draftBlobs.get(key, { type: 'json' }) as Record<string, unknown> | null;
        const entries = await draftBlobs.list({ prefix });
        const existingTemplates = (await Promise.all(entries.blobs.map(entry => draftBlobs.get(entry.key, { type: 'json' })))).filter((value): value is Record<string, unknown> => Boolean(value && typeof value === 'object'));
        const hasOtherDefault = existingTemplates.some(item => String(item.id || '') !== template.id && item.status === 'active' && item.isDefault === true);
        const hasOtherActive = existingTemplates.some(item => String(item.id || '') !== template.id && item.status === 'active');
        const isDefault = template.status === 'active' && (template.isDefault || (!hasOtherDefault && !existing?.isDefault && !hasOtherActive));
        if (isDefault) {
          await Promise.all(existingTemplates.filter(item => String(item.id || '') !== template.id && item.isDefault === true).map(item => draftBlobs.setJSON(`${prefix}${String(item.id)}`, { ...item, isDefault: false })));
        }
        const now = new Date().toISOString();
        const saved = { ...template, isDefault, createdAt: typeof existing?.createdAt === 'string' ? existing.createdAt : now, updatedAt: now };
        await draftBlobs.setJSON(key, saved);
        return json({ template: saved });
      } catch (error) { return json({ error: error instanceof Error ? error.message : 'Nieprawidłowy szablon.' }, 400); }
    }
    if (request.method === 'DELETE' && templateMatch[1]) {
      try { await draftBlobs.delete(`${prefix}${templateMatch[1]}`); return json({ deleted: true }); }
      catch { return json({ error: 'Nie udało się usunąć szablonu.' }, 503); }
    }
    return json({ error: 'Niedozwolona metoda.' }, 405);
  }
  const draftMatch = url.pathname.match(/^\/v1\/admin\/allegro\/stores\/([\w-]+)\/drafts(?:\/([^/]+))?$/);
  if (draftMatch) {
    if (draftMatch[2]) {
      try { draftMatch[2] = decodeURIComponent(draftMatch[2]); } catch { return json({ error: 'Invalid product ID' }, 400); }
      if (!/^(?:[\w-]+|\d{1,12}:\d{1,12})$/.test(draftMatch[2])) return json({ error: 'Invalid product ID' }, 400);
    }
    const owned = await findOwned(draftMatch[1], user.id, getMembers);
    if (!owned) return json({ error: 'Nie znaleziono magazynu.' }, 404);
    const scopeOwnerId = owned.owner_id || user.id;
    const prefix = `allegro-draft:${scopeOwnerId}:${draftMatch[1]}:`;
    if (request.method === 'POST' && draftMatch[2] && url.searchParams.get('action') === 'publish') {
      const draft = await draftBlobs.get(`${prefix}${draftMatch[2]}`, { type: 'json' });
      if (!draft) return json({ error: 'Zapisz szkic przed publikacją.' }, 404);
      const publicationKey = `allegro-publication:${scopeOwnerId}:${draftMatch[1]}:${draftMatch[2]}`;
      const previousRow = await draftBlobs.getWithMetadata(publicationKey, { type: 'json' });
      let existing = previousRow?.data as Record<string, unknown> | null;
      const expectedPublication = existing;
      if (existing?.jobId) {
        const jobs = await listJobs(user.id, String(existing.jobId), tenant.organization_id);
        if (jobs[0]?.status === 'failed' && jobs[0].canRetry) existing = existing.previousPublication as Record<string, unknown> | null;
        else if (jobs[0] && jobs[0].status !== 'succeeded') return json({ accepted: true, job: jobs[0] }, 202);
      }
      if (existing?.state === 'submitting' || existing?.state === 'unknown') return json({ error: 'Poprzednia publikacja ma niepewny wynik. Sprawdź oferty na koncie Allegro przed ponowieniem.' }, 409);
      let replacement: Awaited<ReturnType<typeof inspectPreviousOffer>> | undefined;
      if (existing?.offerId) {
        try {
          const service = new AllegroOAuth();
          const accountId = await resolveSharedAccountId(service, user.id, getMembers);
          replacement = await inspectPreviousOffer(service, accountId, existing);
          if (!replacement.canReplace) return json({ publication: existing, alreadyPublished: true, remoteStatus: replacement.status });
          if (url.searchParams.get('replaceOfferId') !== existing.offerId || url.searchParams.get('confirmSellerId') !== replacement.sellerId) {
            return json({ publication: existing, replacementAvailable: true, previousOffer: replacement });
          }
        } catch (error) { return json({ error: error instanceof Error ? error.message : 'Nie udało się sprawdzić oferty.' }, error instanceof AllegroError ? error.status : 503); }
      } else if (url.searchParams.has('replaceOfferId')) return json({ error: 'Stan publikacji zmienił się. Sprawdź szkic ponownie.' }, 409);
      let checkedDraft;
      try {
        checkedDraft = normalizeDraft(draft);
        const issues = publicationIssues(checkedDraft);
        if (issues.length) return json({ error: `Uzupełnij przed publikacją: ${issues.join(', ')}.` }, 400);
        const sourceProduct = await loadSourceProduct(draftMatch[1], checkedDraft.productId);
        if (sourceProduct?.allegro_template_id || !checkedDraft.offerTemplate) {
          checkedDraft.offerTemplate = await loadAssignedTemplate(user.id, sourceProduct, draftMatch[1]) || null;
        }
        if (checkedDraft.offerTemplate && sourceProduct) {
          checkedDraft.description = String(sourceProduct.description || '');
          checkedDraft.shortDescription = String(sourceProduct.short_description || '');
          checkedDraft.additionalDescriptions = Object.fromEntries([1, 2, 3, 4].map(index => [`opis_dodatkowy_${index}`, String(sourceProduct[`description_additional_${index}`] || '')]));
        }
        offerPayload(checkedDraft, scopeOwnerId, draftMatch[1]);
      } catch (error) { return json({ error: error instanceof Error ? error.message : 'Nieprawidłowy szkic.' }, 400); }
      try {
        const service = new AllegroOAuth();
        const accountId = await resolveSharedAccountId(service, user.id, getMembers);
        const account = await service.status(accountId);
        if (!account.connected || !account.account?.id) throw new AllegroError('Połącz konto Allegro.', 409);
        if (replacement && account.account.id !== replacement.sellerId) throw new AllegroError('Konto Allegro zmieniło się podczas publikacji.', 409);
        const { parameters } = await loadAllegroParameters(service, accountId, checkedDraft.categoryId);
        const invalid = parameterIssues(checkedDraft, parameters);
        if (invalid.length) return json({ error: `Popraw parametry kategorii: ${invalid.map(({ parameter, reason }) => parameter.name + ' — ' + reason).join(' · ')}` }, 400);
        return json(await enqueueOperation(user.id, accountId, 'allegro.offer.publish', publicationKey, {
          organizationId: tenant.organization_id, publicationKey, productId: draftMatch[2], previousPublication: existing || null, expectedPublication: expectedPublication || null,
          parameterDefinitions: parameters.map(({ id, name }) => ({ id, name })),
          body: offerPayload(checkedDraft, scopeOwnerId, draftMatch[1]),
        }, account.account.id, request.headers.get('Idempotency-Key') || undefined), 202);
      } catch (error) {
        return json({ error: error instanceof AllegroError ? error.message : 'Nie udało się dodać publikacji do kolejki.' }, error instanceof AllegroError ? error.status : 503);
      }
    }
    if (request.method === 'GET' && !draftMatch[2]) {
      try {
        const entries = await draftBlobs.list({ prefix });
        const saved = await draftBlobs.getMany(entries.blobs.map(entry => entry.key));
        const drafts = entries.blobs.map(entry => saved.get(entry.key)).filter(Boolean);
        return json({ drafts });
      } catch { return json({ error: 'Nie udało się odczytać szkiców. Spróbuj ponownie.' }, 503); }
    }
    if (request.method === 'DELETE' && draftMatch[2]) {
      try {
        await draftBlobs.delete(`${prefix}${draftMatch[2]}`);
        return json({ deleted: true });
      } catch { return json({ error: 'Nie udało się usunąć szkicu. Spróbuj ponownie.' }, 503); }
    }
    if (request.method === 'PUT' && draftMatch[2]) {
      let draft;
      try {
        const raw = await request.text();
        if (raw.length > 100000) return json({ error: 'Szkic jest zbyt duży.' }, 413);
        draft = normalizeDraft(JSON.parse(raw));
        if (draft.productId !== draftMatch[2]) throw new Error('Identyfikator produktu nie pasuje do szkicu.');
      } catch (error) { return json({ error: error instanceof Error ? error.message : 'Nieprawidłowy szkic.' }, 400); }
      if (!await blobs.get(`product:${draftMatch[1]}:${draft.productId}`, { type: 'json' })) return json({ error: 'Nie znaleziono produktu w magazynie.' }, 404);
      try {
        const saved = { ...draft, updatedAt: new Date().toISOString() };
        await draftBlobs.setJSON(`${prefix}${draft.productId}`, saved);
        return json({ draft: saved });
      } catch { return json({ error: 'Nie udało się zapisać szkicu. Spróbuj ponownie.' }, 503); }
    }
    return json({ error: 'Niedozwolona metoda.' }, 405);
  }
  if (request.method === 'GET' && url.pathname === '/v1/admin/wordpress/stores') {
    // The registry is authoritative. Reads must never recreate deleted stores.
    return json({ restored: 0 });
  }
  if (request.method === 'GET' && url.pathname === '/v1/admin/integrations/stores') {
    try {
      const base = (process.env.PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? '').replace(/\/$/, '');
      const response = await fetch(`${base}/rest/v1/stores?organization_id=eq.${encodeURIComponent(tenant.organization_id)}&provider=in.(woocommerce,prestashop,fakturownia,csv,subiekt)&select=id,external_id,provider,name,site_url&order=updated_at.desc`, {
        headers: { apikey: process.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY ?? '', Authorization: request.headers.get('authorization') ?? '' },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error('Nie udało się odczytać rejestru integracji.');
      const registry = await response.json() as Array<{ id: string; external_id: string; provider: string; name: string; site_url: string }>;
      const active = await mapConcurrent(registry, 4, async store => {
        const connection = await findOwned(store.external_id, user.id, getMembers);
        if (!connection) return null;
        const meta = connection.metadata;
        const platform = meta.platform || 'woocommerce';
        if (platform !== store.provider) return null;
        const ready = store.provider === 'subiekt' ? meta.platform === 'subiekt' : store.provider === 'csv' ? meta.catalog_status === 'imported' : store.provider === 'fakturownia'
          ? Boolean(meta.api_token && meta.checked_at)
          : Boolean(meta.catalog_token && ['connected', 'imported'].includes(String(meta.catalog_status)));
        return ready ? { ...store, stock_writeback_enabled: store.provider === 'subiekt' && meta.stock_writeback_enabled === true } : null;
      });
      return json(active.filter(Boolean));
    } catch { return json({ error: 'Nie udało się potwierdzić aktywnych integracji. Spróbuj ponownie.' }, 503); }
  }
  if (request.method === 'POST' && url.pathname === '/v1/admin/subiekt/stores') {
    const input = await request.json().catch(() => null);
    if (typeof input?.name !== 'string' || !input.name.trim()) return json({ error: 'Podaj nazwę podmiotu i magazynu.' }, 400);
    const id = `sgt_${randomBytes(9).toString('hex')}`, token = randomBytes(32).toString('base64url'), now = new Date().toISOString();
    const connection: Connection = { owner_id: user.id, secret_hash: hash(token), metadata: { name: input.name.trim().slice(0, 100), platform: 'subiekt', site_url: `subiekt://${id}`, version: '1.89 SP1 HF1', stock_writeback_enabled: false }, created_at: now, updated_at: now };
    try {
      await blobs.setJSON(`store:${id}`, connection);
      try { await registerConnection(request, user.id, id, connection, 'subiekt'); }
      catch (error) { await blobs.delete(`store:${id}`); throw error; }
      return json({ store_id: id, api_token: token }, 201);
    } catch { return json({ error: 'Nie udało się utworzyć integracji. Sprawdź migrację 20261211180000_subiekt_provider.sql i połączenie z bazą.' }, 503); }
  }
  const subiektStoreMatch = url.pathname.match(/^\/v1\/admin\/subiekt\/stores\/([\w-]+)$/);
  if (request.method === 'GET' && subiektStoreMatch) {
    const storeId = subiektStoreMatch[1];
    try {
      const connection = await findOwned(storeId, user.id, getMembers);
      if (!connection || connection.metadata.platform !== 'subiekt') return json({ error: 'Nie znaleziono integracji Subiekt GT.' }, 404);
      const sync = await blobs.get(`subiekt-sync:${storeId}`, { type: 'json' }) as { last_received_at?: unknown; last_stock_verified_at?: unknown; received?: unknown } | null;
      return json({
        store_id: storeId,
        name: String(connection.metadata.name || 'Subiekt GT'),
        version: String(connection.metadata.version || ''),
        can_delete: connection.owner_id === user.id || tenant.role === 'owner',
        can_manage_stock_sync: ['owner', 'admin'].includes(String(tenant.role)),
        stock_writeback_enabled: connection.metadata.stock_writeback_enabled === true,
        last_received_at: typeof sync?.last_received_at === 'string' ? sync.last_received_at : null,
        last_stock_verified_at: typeof sync?.last_stock_verified_at === 'string' ? sync.last_stock_verified_at : null,
        received: sync && typeof sync.received === 'number' && Number.isSafeInteger(sync.received) && sync.received >= 0 ? sync.received : null,
      });
    } catch { return json({ error: 'Nie udało się odczytać statusu integracji Subiekt GT.' }, 503); }
  }
  if (request.method === 'PATCH' && subiektStoreMatch) {
    if (!['owner', 'admin'].includes(String(tenant.role))) return json({ error: 'Tylko administrator może włączać zapis PW/RW.' }, 403);
    const input = await request.json().catch(() => null);
    if (typeof input?.stock_writeback_enabled !== 'boolean') return json({ error: 'Wymagana jest wartość stock_writeback_enabled.' }, 400);
    const storeId = subiektStoreMatch[1];
    try {
      const owned = await findOwned(storeId, user.id, getMembers);
      if (!owned || owned.metadata.platform !== 'subiekt') return json({ error: 'Nie znaleziono integracji Subiekt GT.' }, 404);
      const stored = await blobs.getWithMetadata(`store:${storeId}`);
      const connection = stored?.data as Connection | null;
      if (!stored || !connection || connection.metadata.platform !== 'subiekt' || !connection.owner_id) return json({ error: 'Nie znaleziono integracji Subiekt GT.' }, 404);
      const updated: Connection = { ...connection, metadata: { ...connection.metadata, stock_writeback_enabled: input.stock_writeback_enabled }, updated_at: new Date().toISOString() };
      const result = await blobs.setJSON(`store:${storeId}`, updated, { onlyIfMatch: stored.etag });
      if (!result.modified) return json({ error: 'Konfiguracja zmieniła się równocześnie. Odśwież status integracji.' }, 409);
      return json({ stock_writeback_enabled: input.stock_writeback_enabled });
    } catch { return json({ error: 'Nie udało się zmienić ustawienia zapisu PW/RW.' }, 503); }
  }
  const subiektStockMatch = url.pathname.match(/^\/v1\/admin\/subiekt\/stores\/([\w-]+)\/stock$/);
  if (request.method === 'GET' && subiektStockMatch) {
    const connection = await findOwned(subiektStockMatch[1], user.id, getMembers);
    if (!connection || connection.metadata.platform !== 'subiekt') return json({ error: 'Nie znaleziono integracji Subiekt GT.' }, 404);
    const limit = Number(url.searchParams.get('limit') || 50), offset = Number(url.searchParams.get('offset') || 0), status = url.searchParams.get('status');
    if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0 || (status && !['synced', 'pending_to_subiekt', 'conflict'].includes(status))) return json({ error: 'Nieprawidłowa strona centralnego zapasu.' }, 400);
    try {
      const response = await databaseRequest('rpc/list_subiekt_inventory', { method: 'POST', body: JSON.stringify({ p_user: user.id, p_store_id: subiektStockMatch[1], p_limit: limit, p_offset: offset, p_status: status }) });
      return json(await response.json());
    } catch { return json({ error: 'Nie udało się odczytać centralnego zapasu. Sprawdź migrację Subiekta.' }, 503); }
  }
  const subiektStockAction = url.pathname.match(/^\/v1\/admin\/subiekt\/stores\/([\w-]+)\/stock\/([0-9a-f-]{36})\/(adjust|resolve)$/);
  if (request.method === 'POST' && subiektStockAction) {
    if (!['owner', 'admin'].includes(String(tenant.role))) return json({ error: 'Tylko administrator może zmieniać centralny zapas.' }, 403);
    const connection = await findOwned(subiektStockAction[1], user.id, getMembers);
    if (!connection || connection.metadata.platform !== 'subiekt') return json({ error: 'Nie znaleziono integracji Subiekt GT.' }, 404);
    const input = await request.json().catch(() => null);
    try {
      const resolve = subiektStockAction[3] === 'resolve';
      const path = resolve ? 'rpc/resolve_subiekt_inventory_conflict' : 'rpc/adjust_subiekt_inventory';
      const payload = resolve
        ? { p_user: user.id, p_item: subiektStockAction[2], p_expected_version: input?.version, p_expected_subiekt: input?.conflict_subiekt, p_expected_sellnexo: input?.conflict_sellnexo, p_winner: input?.winner }
        : { p_user: user.id, p_item: subiektStockAction[2], p_expected_version: input?.version, p_quantity: input?.on_hand, p_safety: input?.safety_stock };
      const response = await databaseRequest(path, { method: 'POST', body: JSON.stringify(payload) });
      return json(await response.json());
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (['inventory_version_conflict', 'subiekt_stock_conflict_pending', 'subiekt_stock_conflict_stale'].includes(String(code))) return json({ error: 'Stan zmienił się od ostatniego odczytu. Odśwież pozycję.' }, 409);
      if (code === 'inventory_access_denied') return json({ error: 'Brak uprawnień do centralnego zapasu.' }, 403);
      if (code === 'invalid_stock') return json({ error: 'Stan i próg bezpieczeństwa muszą być nieujemnymi liczbami całkowitymi.' }, 422);
      return json({ error: 'Nie udało się zapisać decyzji centralnego zapasu.' }, 503);
    }
  }
  if (request.method === 'POST' && url.pathname === '/v1/admin/wordpress/stores') {
    let input: Record<string, unknown>; try { input = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
    try {
      if (typeof input.name !== 'string' || !input.name.trim()) throw new Error('Nazwa sklepu jest wymagana.');
      const siteUrl = validUrl(input.site_url);
      if (typeof input.catalog_token !== 'string' || !input.catalog_token) throw new Error('Token katalogu jest wymagany.');
      const catalogResponse = await fetch(`${siteUrl}/wp-json/sellio/v1/connection`, { headers: { 'X-Sellio-Catalog-Token': input.catalog_token }, signal: AbortSignal.timeout(15_000) });
      const catalog = await catalogResponse.json().catch(() => null);
      if (!catalogResponse.ok) throw new Error(`Katalog WordPress zwrócił HTTP ${catalogResponse.status}. Sprawdź token katalogu.`);
      if (!catalog || catalog.contract_version !== '1') throw new Error('Katalog WordPress zwrócił nieprawidłowy format odpowiedzi.');
      const id = `wp_${randomBytes(9).toString('hex')}`, token = randomBytes(32).toString('base64url'), now = new Date().toISOString();
      const connection = { secret_hash: hash(token), owner_id: user.id, metadata: { name: input.name.trim().slice(0, 100), site_url: siteUrl, catalog_token: input.catalog_token, catalog_status: 'connected', catalog_checked_at: now, catalog }, created_at: now, updated_at: now };
      await blobs.setJSON(`store:${id}`, connection);
      try { await registerConnection(request, user.id, id, connection); }
      catch (error) { await blobs.delete(`store:${id}`); throw error; }
      return json({ store_id: id, api_token: token }, 201);
    } catch (error) { return json({ error: error instanceof Error ? error.message : 'Invalid request' }, 400); }
  }
  if (request.method === 'POST' && url.pathname === '/v1/admin/prestashop/stores') {
    let input: Record<string, unknown>; try { input = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
    try {
      if (typeof input.name !== 'string' || !input.name.trim()) throw new Error('Nazwa sklepu jest wymagana.');
      const siteUrl = validUrl(input.site_url);
      const catalogUrl = validUrl(input.catalog_url);
      if (new URL(catalogUrl).origin !== new URL(siteUrl).origin) throw new Error('Endpoint modułu musi należeć do podanego sklepu PrestaShop.');
      if (typeof input.catalog_token !== 'string' || !input.catalog_token) throw new Error('Token katalogu jest wymagany.');
      const checkUrl = new URL(catalogUrl); checkUrl.searchParams.set('action', 'connection');
      const catalogResponse = await fetch(checkUrl, { headers: { 'X-Sellio-Catalog-Token': input.catalog_token }, signal: AbortSignal.timeout(15_000) });
      const catalog = await catalogResponse.json().catch(() => null);
      if (!catalogResponse.ok) throw new Error(`Moduł PrestaShop zwrócił HTTP ${catalogResponse.status}. Sprawdź endpoint i token katalogu.`);
      if (!catalog || catalog.contract_version !== '1' || catalog.platform !== 'prestashop') throw new Error('Moduł PrestaShop zwrócił nieprawidłowy format odpowiedzi.');
      const id = `ps_${randomBytes(9).toString('hex')}`, token = randomBytes(32).toString('base64url'), now = new Date().toISOString();
      const connection = { secret_hash: hash(token), owner_id: user.id, metadata: { name: input.name.trim().slice(0, 100), site_url: siteUrl, catalog_url: catalogUrl, catalog_token: input.catalog_token, catalog_status: 'connected', catalog_checked_at: now, catalog, platform: 'prestashop' }, created_at: now, updated_at: now };
      await blobs.setJSON(`store:${id}`, connection);
      try { await registerConnection(request, user.id, id, connection, 'prestashop'); }
      catch (error) { await blobs.delete(`store:${id}`); throw error; }
      return json({ store_id: id, api_token: token }, 201);
    } catch (error) { return json({ error: error instanceof Error ? error.message : 'Invalid request' }, 400); }
  }
  const categoriesMatch = url.pathname.match(/^\/v1\/admin\/(wordpress|prestashop)\/stores\/([\w-]+)\/categories$/);
  if (request.method === 'GET' && categoriesMatch) {
    const presta = categoriesMatch[1] === 'prestashop';
    const connection = await findOwned(categoriesMatch[2], user.id, getMembers);
    if (!connection || (connection.metadata.platform === 'prestashop') !== presta) return json({ error: 'Nie znaleziono połączenia sklepu.' }, 404);
    try {
      const categoriesUrl = presta ? new URL(String(connection.metadata.catalog_url)) : new URL(`${String(connection.metadata.site_url).replace(/\/$/, '')}/wp-json/sellio/v1/categories`);
      if (presta) categoriesUrl.searchParams.set('action', 'categories');
      const response = await fetch(categoriesUrl, { headers: { 'X-Sellio-Catalog-Token': String(connection.metadata.catalog_token || '') }, redirect: 'error', signal: AbortSignal.timeout(15_000) });
      const categories = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(categories) || categories.some((item: any) => !/^\d+$/.test(String(item?.id)) || typeof item?.name !== 'string')) throw new Error(`Nie udało się pobrać kategorii (HTTP ${response.status}). Sprawdź aktualność wtyczki sklepu.`);
      return json({ categories });
    } catch (error) { return json({ error: error instanceof Error ? error.message : 'Nie udało się pobrać kategorii.' }, 502); }
  }
  const prestaImportMatch = url.pathname.match(/^\/v1\/admin\/prestashop\/stores\/([\w-]+)\/catalog\/import$/);
  if (request.method === 'POST' && prestaImportMatch) {
    let input: Record<string, unknown>; try { input = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
    return importCatalog(request, prestaImportMatch[1], input, user.id, getMembers);
  }
  const storeDeleteMatch = url.pathname.match(/^\/v1\/admin\/(wordpress|prestashop|csv|subiekt)\/stores\/([\w-]+)$/);
  if (request.method === 'DELETE' && storeDeleteMatch) {
    const provider = storeDeleteMatch[1] === 'wordpress' ? 'woocommerce' : storeDeleteMatch[1];
    const storeId = storeDeleteMatch[2];
    const current = await find(storeId);
    if (current && (current.metadata.platform || 'woocommerce') !== provider) return json({ error: 'Nie znaleziono połączenia tego typu.' }, 404);
    const base = (process.env.PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? '').replace(/\/$/, '');
    const headers = { apikey: process.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY ?? '', Authorization: request.headers.get('authorization') ?? '', Prefer: 'return=minimal' };
    // An orphaned registry row still belongs to its organization. Missing Blob
    // data must not prevent its owner from disconnecting it, or bypass ownership.
    {
      const storeResponse = await fetch(`${base}/rest/v1/stores?provider=eq.${provider}&external_id=eq.${encodeURIComponent(storeId)}&organization_id=eq.${encodeURIComponent(tenant.organization_id)}&select=organization_id`, { headers, signal: AbortSignal.timeout(10_000) });
      if (!storeResponse.ok) return json({ error: 'Nie udało się sprawdzić uprawnień.' }, 503);
      const storeRows = await storeResponse.json() as Array<{ organization_id?: string }>;
      if (storeRows.length !== 1 || !storeRows[0].organization_id) return json({ error: 'Brak dostępu do połączenia.' }, 403);
      const organizationId = storeRows[0].organization_id;
      if (organizationId !== tenant.organization_id) return json({ error: 'Brak dostępu do połączenia w aktywnej firmie.' }, 403);
      const membershipResponse = await fetch(`${base}/rest/v1/organization_members?organization_id=eq.${encodeURIComponent(organizationId)}&user_id=eq.${encodeURIComponent(user.id)}&role=eq.owner&select=organization_id,user_id,role`, { headers, signal: AbortSignal.timeout(10_000) });
      if (!membershipResponse.ok) return json({ error: 'Nie udało się sprawdzić uprawnień.' }, 503);
      const memberships = await membershipResponse.json() as Array<{ organization_id: string; user_id: string; role: string }>;
      if (!memberships.some(row => row.organization_id === organizationId && row.user_id === user.id && row.role === 'owner')) return json({ error: 'Tylko właściciel połączenia lub jego organizacji może je usunąć.' }, 403);
    }
    const databaseResponse = await fetch(`${base}/rest/v1/stores?provider=eq.${provider}&external_id=eq.${encodeURIComponent(storeId)}&organization_id=eq.${encodeURIComponent(tenant.organization_id)}`, { method: 'DELETE', headers, signal: AbortSignal.timeout(10_000) });
    if (!databaseResponse.ok) return json({ error: 'Nie udało się usunąć połączenia z bazy danych.' }, 503);
    // The database trigger owns cleanup in this transaction and preserves shared registrations.
    return json({ deleted: true, store_id: storeId });
  }
  const match = url.pathname.match(/^\/v1\/admin\/wordpress\/stores\/([\w-]+)\/catalog\/check$/);
  if (request.method === 'POST' && match) {
    const current = await findOwned(match[1], user.id, getMembers); if (!current) return json({ error: 'Store not found' }, 404);
    let input: Record<string, unknown>; try { input = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
    try {
      const siteUrl = validUrl(input.catalog_url); if (typeof input.catalog_token !== 'string' || !input.catalog_token) throw new Error('Token katalogu jest wymagany.');
      const response = await fetch(`${siteUrl}/wp-json/sellio/v1/connection`, { headers: { 'X-Sellio-Catalog-Token': input.catalog_token }, signal: AbortSignal.timeout(15_000) });
      const catalog = await response.json().catch(() => null);
      if (!response.ok) throw new Error(`Katalog WordPress zwrócił HTTP ${response.status}. Sprawdź token katalogu.`);
      if (!catalog || catalog.contract_version !== '1') throw new Error('Katalog WordPress zwrócił nieprawidłowy format odpowiedzi.');
      await blobs.setJSON(`store:${match[1]}`, { ...current, metadata: { ...current.metadata, catalog_status: 'connected', catalog_checked_at: new Date().toISOString(), catalog }, updated_at: new Date().toISOString() });
      return json({ connected: true, catalog });
    } catch (error) { return json({ error: error instanceof Error ? error.message : 'Catalog unavailable' }, 502); }
  }
  const importMatch = url.pathname.match(/^\/v1\/admin\/wordpress\/stores\/([\w-]+)\/catalog\/import$/);
  if (request.method === 'POST' && importMatch) {
    let input: Record<string, unknown>; try { input = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
    return importCatalog(request, importMatch[1], input, user.id, getMembers);
  }
  const productsMatch = url.pathname.match(/^\/v1\/admin\/(?:wordpress|prestashop|csv|subiekt)\/stores\/([\w-]+)\/products$/);
  if (request.method === 'GET' && productsMatch) {
    const current = await findOwned(productsMatch[1], user.id, getMembers); if (!current) return json({ error: 'Store not found' }, 404);
    const limit = Math.min(2000, Math.max(1, Number(url.searchParams.get('limit') ?? 50) || 50));
    const offset = Math.max(0, Math.floor(Number(url.searchParams.get('offset') ?? 0) || 0));
    try {
      const storeId = productsMatch[1], productPrefix = `product:${storeId}:`, overridePrefix = `product-override:${storeId}:`;
      const [productEntries, overrideEntries] = await Promise.all([listBlobEntries(productPrefix), listBlobEntries(overridePrefix)]);
      const keys = productEntries.sort((left, right) => left.key.localeCompare(right.key));
      const overrideIds = new Set(overrideEntries.map(entry => entry.key.slice(overridePrefix.length)));
      const pageKeys = keys.slice(offset, offset + limit);
      const productRecords = await blobs.getMany(pageKeys.map(entry => entry.key));
      const overrideKeys = pageKeys.flatMap(entry => {
        const product = productRecords.get(entry.key);
        const id = String(product?.id ?? entry.key.slice(productPrefix.length));
        return product && overrideIds.has(id) ? [`${overridePrefix}${id}`] : [];
      });
      const overrideRecords = await blobs.getMany(overrideKeys);
      const centralStocks = new Map<string, { on_hand: number; reserved: number; safety_stock: number; available: number }>();
      if (current.metadata.platform === 'subiekt') {
        const productIds = pageKeys.map(entry => String(productRecords.get(entry.key)?.id ?? entry.key.slice(productPrefix.length))).filter(id => /^\d{1,12}$/.test(id));
        for (let offset = 0; offset < productIds.length; offset += 100) {
          const refs = productIds.slice(offset, offset + 100).map(id => `subiekt:${productsMatch[1]}:${id}`);
          const query = new URLSearchParams({ source_kind: 'eq.external', source_ref: `in.(${refs.map(ref => `"${ref}"`).join(',')})`, select: 'source_ref,on_hand,reserved,safety_stock,available' });
          const inventoryResponse = await databaseRequest(`inventory_items?${query}`);
          const inventoryRows = await inventoryResponse.json() as Array<{ source_ref: string; on_hand: number; reserved: number; safety_stock: number; available: number }>;
          for (const row of inventoryRows) {
            const productId = row.source_ref.slice(`subiekt:${productsMatch[1]}:`.length);
            if (/^\d{1,12}$/.test(productId)) centralStocks.set(productId, { on_hand: Number(row.on_hand), reserved: Number(row.reserved), safety_stock: Number(row.safety_stock), available: Number(row.available) });
          }
        }
      }
      const products = pageKeys.map(entry => {
        const product = productRecords.get(entry.key) as Record<string, unknown> | undefined;
        if (!product) return null;
        const productId = String(product.id ?? entry.key.slice(productPrefix.length));
        const overrides = overrideIds.has(productId) ? overrideRecords.get(`${overridePrefix}${productId}`) as Record<string, unknown> | undefined : undefined;
        const merged = overrides ? { ...product, ...overrides, ...(current.metadata.platform === 'prestashop' ? { stock_quantity: product.stock_quantity, stock_status: product.stock_status } : {}) } : product;
        const central = current.metadata.platform === 'subiekt' ? centralStocks.get(productId) : undefined;
        return central ? { ...merged, stock_quantity: central.on_hand, stock_status: central.on_hand > 0 ? 'instock' : 'outofstock', central_inventory: central } : merged;
      }).filter((product): product is Record<string, unknown> => product !== null);
      products.sort((left, right) => String(left?.name ?? '').localeCompare(String(right?.name ?? ''), 'pl'));
      return json({ products, total: keys.length, store: current.metadata.name });
    } catch (error) {
      console.error('Catalog storage read failed', { storeId: productsMatch[1], error: error instanceof Error ? error.message : 'unknown' });
      return json({ error: 'Magazyn katalogu jest chwilowo niedostępny. Spróbuj ponownie za moment.' }, 503);
    }
  }
  const ordersMatch = url.pathname.match(/^\/v1\/admin\/(wordpress|prestashop)\/stores\/([\w-]+)\/orders$/);
  if (request.method === 'GET' && ordersMatch) {
    const current = await findOwned(ordersMatch[2], user.id, getMembers); if (!current) return json({ error: 'Store not found' }, 404);
    const orderKeys = (await blobs.list({ prefix: `order:${ordersMatch[2]}:` })).blobs;
    const orders = [...(await blobs.getMany(orderKeys.map(entry => entry.key))).values()]
      .sort((a, b) => String(b.modified_at || '').localeCompare(String(a.modified_at || '')));
    return json({ orders, total: orders.length, store: current.metadata.name });
  }
  const prestaStatusesMatch = url.pathname.match(/^\/v1\/admin\/prestashop\/stores\/([\w-]+)\/order-statuses$/);
  if (request.method === 'GET' && prestaStatusesMatch) {
    const current = await findOwned(prestaStatusesMatch[1], user.id, getMembers); if (!current) return json({ error: 'Store not found' }, 404);
    try {
      const target = new URL(String(current.metadata.catalog_url)); target.searchParams.set('action', 'order-statuses');
      const response = await fetch(target, { headers: { 'X-Sellio-Catalog-Token': String(current.metadata.catalog_token || '') }, signal: AbortSignal.timeout(15_000) });
      const statuses = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(statuses)) throw new Error(`PrestaShop zwrócił HTTP ${response.status}.`);
      return json({ statuses });
    } catch (error) { return json({ error: error instanceof Error ? error.message : 'Nie udało się pobrać statusów PrestaShop.' }, 502); }
  }
  const prestaStockMatch = url.pathname.match(/^\/v1\/admin\/prestashop\/stores\/([\w-]+)\/products\/([^/]+)\/stock$/);
  if (prestaStockMatch && request.method === 'GET') {
    const current = await findOwned(prestaStockMatch[1], user.id, getMembers);
    if (!current || current.metadata.platform !== 'prestashop') return json({ error: 'Store not found' }, 404);
    try {
      const id = decodeURIComponent(prestaStockMatch[2]);
      const key = `product:${prestaStockMatch[1]}:${id}`;
      const product = await blobs.get(key, { type: 'json' }) as Record<string, unknown> | null;
      if (!product) return json({ error: 'Product not found' }, 404);
      const result = await prestaStock(current.metadata, id);
      if (result.conflict) return json(result, 409);
      await blobs.setJSON(key, { ...product, stock_quantity: result.quantity, stock_status: result.quantity > 0 ? 'instock' : 'outofstock' });
      return json(result);
    } catch (error) { return json({ error: (error as Error).message }, 502); }
  }
  const prestaOrderStatusMatch = url.pathname.match(/^\/v1\/admin\/prestashop\/stores\/([\w-]+)\/orders\/(\d+)\/status$/);
  if (request.method === 'POST' && prestaOrderStatusMatch) {
    const current = await findOwned(prestaOrderStatusMatch[1], user.id, getMembers); if (!current) return json({ error: 'Store not found' }, 404);
    let input: Record<string, unknown>; try { input = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
    const status = String(input.status ?? '');
    if (!/^\d+$/.test(status)) return json({ error: 'Nieprawidłowy status zamówienia PrestaShop.' }, 400);
    try {
      const target = new URL(String(current.metadata.catalog_url)); target.searchParams.set('action', 'order-status'); target.searchParams.set('id', prestaOrderStatusMatch[2]);
      const response = await fetch(target, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Sellio-Catalog-Token': String(current.metadata.catalog_token || '') }, body: JSON.stringify({ status }), signal: AbortSignal.timeout(15_000) });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.message || data?.error || `PrestaShop zwrócił HTTP ${response.status}.`);
      return json({ order: data });
    } catch (error) { return json({ error: error instanceof Error ? error.message : 'Nie udało się zmienić statusu zamówienia PrestaShop.' }, 502); }
  }
  const orderStatusMatch = url.pathname.match(/^\/v1\/admin\/wordpress\/stores\/([\w-]+)\/orders\/(\d+)\/status$/);
  if (request.method === 'POST' && orderStatusMatch) {
    const current = await findOwned(orderStatusMatch[1], user.id, getMembers); if (!current) return json({ error: 'Store not found' }, 404);
    let input: Record<string, unknown>; try { input = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
    const status = String(input.status ?? '').replace(/^wc-/, '');
    if (!['pending', 'on-hold', 'processing', 'completed', 'cancelled', 'refunded', 'failed'].includes(status)) return json({ error: 'Nieprawidłowy status zamówienia.' }, 400);
    const siteUrl = String(current.metadata.site_url ?? ''); const catalogToken = String(current.metadata.catalog_token ?? '');
    if (!siteUrl || !catalogToken) return json({ error: 'Brakuje bezpiecznego dostępu do katalogu. Skonfiguruj połączenie WooCommerce ponownie.' }, 409);
    try {
      const response = await fetch(`${siteUrl}/wp-json/sellio/v1/orders/${orderStatusMatch[2]}/status`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Sellio-Catalog-Token': catalogToken }, body: JSON.stringify({ status }), signal: AbortSignal.timeout(15_000) });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.message || data?.error || `WooCommerce zwrócił HTTP ${response.status}.`);
      return json({ order: data });
    } catch (error) { return json({ error: error instanceof Error ? error.message : 'Nie udało się zmienić statusu zamówienia.' }, 502); }
  }
  const productMatch = url.pathname.match(/^\/v1\/admin\/(?:wordpress|prestashop|csv|subiekt)\/stores\/([\w-]+)\/products\/([^/]+)$/);
  const mediaUploadMatch = url.pathname.match(/^\/v1\/admin\/(?:wordpress|prestashop|csv|subiekt)\/stores\/([\w-]+)\/products\/([^/]+)\/media$/);
  if (mediaUploadMatch) {
    if (request.method !== 'POST') return json({ error: 'Niedozwolona metoda.' }, 405);
    const connection = await findOwned(mediaUploadMatch[1], user.id, getMembers);
    if (!connection) return json({ error: 'Nie znaleziono połączonego sklepu.' }, 404);
    const productId = decodeURIComponent(mediaUploadMatch[2]);
    if (!await blobs.get(`product:${mediaUploadMatch[1]}:${productId}`, { type: 'json' })) return json({ error: 'Nie znaleziono produktu.' }, 404);
    try {
      const input = await request.formData();
      const file = input.get('file');
      if (!file || typeof file === 'string' || !('arrayBuffer' in file)) return json({ error: 'Wybierz zdjęcie do wgrania.' }, 400);
      return json(await uploadProductImage(mediaUploadMatch[1], file), 201);
    } catch (error) { return json({ error: error instanceof Error ? error.message : 'Nie udało się wgrać zdjęcia.' }, error instanceof RangeError || error instanceof TypeError ? 400 : 502); }
  }
  if (productMatch) {
    const current = await findOwned(productMatch[1], user.id, getMembers); if (!current) return json({ error: 'Store not found' }, 404);
    const productId = decodeURIComponent(productMatch[2]);
    if (request.method === 'GET') {
      try {
        const response = await databaseRequest('rpc/catalog_product_details', { method: 'POST',
          body: JSON.stringify({ p_store: productMatch[1], p_id: productId }) });
        const data = await response.json();
        return data.product ? json(data) : json({ error: 'Product not found' }, 404);
      } catch { return json({ error: 'Nie udało się pobrać szczegółów produktu.' }, 503); }
    }
    if (request.method === 'DELETE') {
      const key = `product:${productMatch[1]}:${productId}`;
      if (!await blobs.get(key, { type: 'json' })) return json({ error: 'Product not found' }, 404);
      await Promise.all([blobs.delete(key), blobs.delete(`product-override:${productMatch[1]}:${productId}`)]);
      return json({ deleted: true, product_id: productId });
    }
    if (request.method !== 'PATCH') return json({ error: 'Niedozwolona metoda.' }, 405);
    let input: Record<string, unknown>; try { input = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
    const existing = await blobs.get(`product:${productMatch[1]}:${productId}`, { type: 'json' }) as Record<string, unknown> | null;
    if (!existing) return json({ error: 'Product not found' }, 404);
    try {
      const overrideKey = `product-override:${productMatch[1]}:${productId}`;
      const currentOverrides = await blobs.get(overrideKey, { type: 'json' }) as Record<string, unknown> | null;
      const overrides: Record<string, unknown> = { ...currentOverrides, ...productUpdate(input), sellio_modified_at: new Date().toISOString() };
      if (current.metadata.platform === 'prestashop') {
        if ('stock_quantity' in input && input.stock_quantity !== existing.stock_quantity) {
          if (!await productSyncEnabled('prestashop', productMatch[1])) return json({ error: productSyncMessage, code: 'product_sync_disabled' }, 409);
          const result = await prestaStock(current.metadata, productId, { quantity: input.stock_quantity as number, expected_quantity: input.expected_stock_quantity as number });
          if (result.conflict) return json(result, 409);
          existing.stock_quantity = result.quantity; existing.stock_status = result.quantity > 0 ? 'instock' : 'outofstock';
          await blobs.setJSON(`product:${productMatch[1]}:${productId}`, existing);
        }
        delete overrides.stock_quantity; delete overrides.stock_status;
      }
      if (current.metadata.platform === 'woocommerce') {
        if ('stock_quantity' in input && input.stock_quantity !== existing.stock_quantity) {
          if (!await productSyncEnabled('woocommerce', productMatch[1])) return json({ error: productSyncMessage, code: 'product_sync_disabled' }, 409);
          const siteUrl = new URL(String(current.metadata.site_url || ''));
          const token = String(current.metadata.catalog_token || '');
          const expected = input.expected_stock_quantity;
          if (siteUrl.protocol !== 'https:' || !token || !Number.isSafeInteger(expected)) return json({ error: 'Nie można bezpiecznie potwierdzić bieżącego stanu WooCommerce. Odśwież produkt.' }, 409);
          const response = await fetch(new URL(`/wp-json/sellio/v1/products/${encodeURIComponent(productId)}/stock`, siteUrl), {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Sellio-Catalog-Token': token },
            body: JSON.stringify({ quantity: input.stock_quantity, expected_quantity: expected }), redirect: 'error', signal: AbortSignal.timeout(15_000),
          });
          const result = await response.json().catch(() => null);
          if (response.status === 409) return json({ error: result?.message || 'Stan WooCommerce zmienił się. Odśwież produkt przed zapisem.', quantity: result?.data?.quantity ?? null }, 409);
          if (!response.ok || result?.quantity !== input.stock_quantity) return json({ error: result?.message || 'WooCommerce nie potwierdził zapisu stanu.' }, response.status >= 400 && response.status < 500 ? response.status : 502);
          existing.stock_quantity = result.quantity; existing.stock_status = result.stock_status;
          await blobs.setJSON(`product:${productMatch[1]}:${productId}`, existing);
        }
        delete overrides.stock_quantity; delete overrides.stock_status;
      }
      await blobs.setJSON(overrideKey, overrides);
      const product: Record<string, unknown> = { ...existing, ...overrides };
      let activityWarning: string | undefined;
      try {
        const id = `product-save-${randomBytes(12).toString('hex')}`;
        await writeActivity(request, user.id, tenant.organization_id, {
          id, created_at: new Date().toISOString(), module: 'Produkty', type: 'user', status: 'OK',
          action: `Zapisano produkt: ${String(product.name || productId).slice(0, 150)}`,
          details: `Magazyn: ${productMatch[1]}; produkt: ${productId}; pola: ${Object.keys(productUpdate(input)).join(', ')}`.slice(0, 500),
          ...(user.email ? { user_email: user.email } : {}),
        });
      } catch {
        activityWarning = 'Produkt zapisano w bazie, ale nie udało się dodać wpisu do historii. Sprawdź konfigurację i migracje bazy historii.';
      }
      return json({ product, ...(activityWarning ? { activityWarning } : {}) });
    } catch (error) { return json({ error: error instanceof Error ? error.message : 'Invalid request' }, 400); }
  }
  return json({ error: 'Not found' }, 404);
};
