import { getStore } from '../lib/app-store.ts';
import { jobRPC } from '../lib/jobs.ts';
import { subiektProducts, subiektStockItems } from '../lib/subiekt.ts';
import { databaseRequest } from '../lib/database-store.ts';
import { createHash, timingSafeEqual } from 'node:crypto';
import { prestaStock } from '../lib/prestashop-stock.ts';
import { syncSourceStockToMarketplaces } from '../lib/marketplace-stock-sync.ts';
import { productSyncEnabled } from '../lib/product-sync.ts';

type Connection = { owner_id?:string; secret_hash: string; metadata: Record<string, unknown>; created_at: string; updated_at: string };
const blobs = getStore('sellio-connector');
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const same = (left: string, right: string) => {
  const a = Buffer.from(left), b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
};
const bearer = (request: Request) => request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
const find = async (id: string) => (await blobs.get(`store:${id}`, { type: 'json' })) as Connection | null;
async function listProductKeys(storeId: string) {
  const listing = blobs.list({ prefix: `product:${storeId}:`, paginate: true }) as unknown as AsyncIterable<{ blobs: Array<{ key: string }> }> | Promise<{ blobs: Array<{ key: string }> }>;
  if (Symbol.asyncIterator in Object(listing)) {
    const keys: string[] = [];
    for await (const page of listing as AsyncIterable<{ blobs: Array<{ key: string }> }>) keys.push(...page.blobs.map(item => item.key));
    return keys;
  }
  return (await listing as { blobs: Array<{ key: string }> }).blobs.map(item => item.key);
}
async function syncStockToConnectedShops(sourceStoreId: string, organizationId: string, products: Record<string, unknown>[]) {
  const response = await databaseRequest(`stores?${new URLSearchParams({ organization_id: `eq.${organizationId}`, provider: 'in.(woocommerce,prestashop)', select: 'id,external_id,provider', order: 'updated_at.desc', limit: '1000' })}`);
  const stores = await response.json() as Array<{ id: string; external_id: string; provider: 'woocommerce' | 'prestashop' }>;
  if (!Array.isArray(stores)) throw new Error('Nie udało się odczytać sklepów do synchronizacji.');
  const quantities = new Map<string, number>();
  for (const product of products) {
    const sku = typeof product.sku === 'string' ? product.sku.trim() : '';
    if (sku && Number.isSafeInteger(product.stock_quantity) && Number(product.stock_quantity) >= 0 && product.manage_stock === true) quantities.set(sku, Number(product.stock_quantity));
  }
  for (const store of stores) {
    if (store.id === sourceStoreId || !store.external_id || !await productSyncEnabled(store.provider, store.external_id)) continue;
    const targetConnection = await find(store.external_id);
    if (!targetConnection || targetConnection.metadata.platform !== store.provider) continue;
    const keys = await listProductKeys(store.external_id);
    const matches = new Map<string, Array<{ key: string; product: Record<string, unknown> }>>();
    const records = await blobs.getMany(keys);
    for (const key of keys) {
      const product = records.get(key) as Record<string, unknown> | undefined;
      const sku = typeof product?.sku === 'string' ? product.sku.trim() : '';
      if (!product || !quantities.has(sku) || ![true, 'parent'].includes(product.manage_stock as boolean | string) || !Number.isSafeInteger(product.stock_quantity)) continue;
      const rows = matches.get(sku) || [];
      rows.push({ key, product }); matches.set(sku, rows);
    }
    for (const [sku, rows] of matches) {
      if (rows.length !== 1) continue; // Duplicate SKUs need an explicit product link.
      const target = rows[0]; const quantity = quantities.get(sku)!;
      if (target.product.stock_quantity === quantity) continue;
      if (store.provider === 'prestashop') {
        let updated = false;
        for (let attempt = 0; attempt < 2 && !updated; attempt++) {
          const current = await prestaStock(targetConnection.metadata, String(target.product.id));
          if (current.conflict || current.quantity === null) throw new Error(`Nie udało się potwierdzić stanu sklepu dla SKU ${sku}.`);
          if (current.quantity === quantity) { updated = true; break; }
          const result = await prestaStock(targetConnection.metadata, String(target.product.id), { quantity, expected_quantity: current.quantity });
          if (!result.conflict) updated = result.quantity === quantity;
        }
        if (!updated) throw new Error(`Nie potwierdzono zmiany stanu w sklepie ${store.external_id} dla SKU ${sku}.`);
      } else {
        const base = new URL(String(targetConnection.metadata.site_url || ''));
        const token = String(targetConnection.metadata.catalog_token || '');
        if (base.protocol !== 'https:' || !token) throw new Error('Brak bezpiecznego połączenia ze sklepem WooCommerce.');
        const productId = String(target.product.id || '');
        const read = await fetch(new URL(`/wp-json/sellio/v1/products/${encodeURIComponent(productId)}`, base), { headers: { 'X-Sellio-Catalog-Token': token }, redirect: 'error', signal: AbortSignal.timeout(10_000) });
        const current = await read.json().catch(() => null);
        if (!read.ok || !Number.isSafeInteger(current?.stock_quantity) || ![true, 'parent'].includes(current.manage_stock)) throw new Error(`Nie udało się odczytać stanu WooCommerce dla SKU ${sku}.`);
        const write = await fetch(new URL(`/wp-json/sellio/v1/products/${encodeURIComponent(productId)}/stock`, base), {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Sellio-Catalog-Token': token },
          body: JSON.stringify({ quantity, expected_quantity: current.stock_quantity }), redirect: 'error', signal: AbortSignal.timeout(10_000),
        });
        const result = await write.json().catch(() => null);
        if (!write.ok || result?.quantity !== quantity) throw new Error(`WooCommerce nie potwierdził zmiany stanu dla SKU ${sku}.`);
      }
      const latest = await blobs.getWithMetadata(target.key, { type: 'json' });
      if (!latest?.etag) continue;
      const stockFields = { stock_quantity: quantity, stock_status: quantity > 0 ? 'instock' : 'outofstock', stock_synced_at: new Date().toISOString() };
      const saved = await blobs.setJSON(target.key, { ...latest.data, ...stockFields }, { onlyIfMatch: latest.etag });
      if (!saved.modified) throw new Error(`Produkt ${sku} zmienił się podczas synchronizacji.`);
      const overrideKey = `product-override:${store.external_id}:${String(target.product.id)}`;
      const override = await blobs.getWithMetadata(overrideKey, { type: 'json' });
      if (override?.etag) {
        const overrideSaved = await blobs.setJSON(overrideKey, { ...override.data, ...stockFields }, { onlyIfMatch: override.etag });
        if (!overrideSaved.modified) throw new Error(`Nadpisanie produktu ${sku} zmieniło się podczas synchronizacji.`);
      }
    }
  }
}
async function refreshWooOrderStock(storeId: string, connection: Connection, order: Record<string, unknown>) {
  const platform = String(connection.metadata.platform || 'woocommerce');
  if (!['woocommerce', 'prestashop'].includes(platform)) return;
  const siteUrl = String(connection.metadata.site_url || '');
  const catalogToken = String(connection.metadata.catalog_token || '');
  const items = Array.isArray(order.items) ? order.items as Array<Record<string, unknown>> : [];
  if ((!siteUrl || !catalogToken) && platform === 'woocommerce' || !items.length) return;

  const ids = new Set<string>();
  for (const item of items) {
    const value = platform === 'prestashop'
      ? `${String(item.product_id || '')}${item.variation_id ? `:${String(item.variation_id)}` : ''}`
      : String(item.variation_id || item.product_id || '');
    if (platform === 'prestashop' ? /^\d{1,12}(?::\d{1,12})?$/.test(value) : /^[1-9]\d{0,11}$/.test(value)) ids.add(value);
  }
  if (!ids.size) return;

  let readProduct: (productId: string) => Promise<Record<string, unknown> | null>;
  if (platform === 'prestashop') {
    readProduct = async productId => {
      const result = await prestaStock(connection.metadata, productId);
      if (result.conflict || result.quantity === null) throw new Error(`Nie udało się odczytać stanu PrestaShop dla produktu ${productId}.`);
      return { id: productId, stock_quantity: result.quantity, stock_status: result.quantity > 0 ? 'instock' : 'outofstock', manage_stock: true };
    };
  } else {
    const base = new URL(siteUrl);
    if (base.protocol !== 'https:') throw new Error('WooCommerce catalog requires HTTPS.');
    readProduct = async productId => {
      const response = await fetch(new URL(`/wp-json/sellio/v1/products/${encodeURIComponent(productId)}`, base), {
        headers: { 'X-Sellio-Catalog-Token': catalogToken }, redirect: 'error', signal: AbortSignal.timeout(10_000),
      });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`WooCommerce product read failed: HTTP ${response.status}`);
      return await response.json() as Record<string, unknown>;
    };
  }

  const marketplaceProducts: Record<string, unknown>[] = [];
  for (const productId of ids) {
    const key = `product:${storeId}:${productId}`;
    const existing = await blobs.getWithMetadata(key, { type: 'json' });
    if (!existing || !existing.etag) continue; // Do not widen a selected catalog import.

    const source = await readProduct(productId);
    if (!source || String(source.id || '') !== productId) continue;
    let stockQuantity = source.stock_quantity;
    if (platform === 'woocommerce' && source.type === 'variable' && source.manage_stock !== true) {
      const base = new URL(siteUrl);
      const response = await fetch(new URL(`/wp-json/sellio/v1/products/${encodeURIComponent(productId)}/variations`, base), {
        headers: { 'X-Sellio-Catalog-Token': catalogToken }, redirect: 'error', signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error(`WooCommerce variations read failed: HTTP ${response.status}`);
      const variations = await response.json();
      if (Array.isArray(variations)) {
        const quantities = variations.map(variation => (variation as Record<string, unknown>).stock_quantity).filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
        if (quantities.length) stockQuantity = quantities.reduce((total, value) => total + value, 0);
      }
    }
    const stockFields = {
      ...(source.stock_quantity !== undefined ? { stock_quantity: stockQuantity } : {}),
      ...(source.stock_status !== undefined ? { stock_status: source.stock_status } : {}),
      ...(source.manage_stock !== undefined ? { manage_stock: source.manage_stock } : {}),
      ...(typeof source.modified_at === 'string' ? { modified_at: source.modified_at } : {}),
    };
    if (typeof source.stock_quantity === 'number' && Number.isSafeInteger(stockQuantity) && (source.manage_stock === true || source.manage_stock === 'parent')) {
      marketplaceProducts.push({ ...source, sku: typeof source.sku === 'string' ? source.sku : existing.data.sku, stock_quantity: stockQuantity, manage_stock: true });
    } else if (platform === 'prestashop' && Number.isSafeInteger(stockQuantity) && typeof existing.data.sku === 'string') {
      marketplaceProducts.push({ ...source, sku: existing.data.sku, stock_quantity: stockQuantity, manage_stock: true });
    }
    for (const targetKey of [key, `product-override:${storeId}:${productId}`]) {
      const target = targetKey === key ? existing : await blobs.getWithMetadata(targetKey, { type: 'json' });
      if (!target?.etag) continue;
      const result = await blobs.setJSON(targetKey, { ...target.data, ...stockFields,
        ...(targetKey === key ? { stock_synced_at: new Date().toISOString() } : {}) }, { onlyIfMatch: target.etag });
      if (!result.modified) throw new Error('WooCommerce product changed during stock refresh.');
    }
  }

  if (!marketplaceProducts.length) return;
  const provider = platform === 'prestashop' ? 'prestashop' : 'woocommerce';
  const settingsResponse = await databaseRequest(`stores?${new URLSearchParams({ external_id: `eq.${storeId}`, provider: `eq.${provider}`, select: 'id,organization_id,credentials', limit: '2' })}`);
  const settingsRows = await settingsResponse.json() as Array<{ id: string; organization_id: string; credentials?: Record<string, unknown> }>;
  if (!Array.isArray(settingsRows) || settingsRows.length !== 1) return;
  const syncSettings = settingsRows[0].credentials?.inventory_sync as Record<string, unknown> | undefined;
  if (syncSettings?.inventory_source !== settingsRows[0].id || syncSettings.sync_stock !== true) return;
  await Promise.all([
    syncStockToConnectedShops(settingsRows[0].id, String(settingsRows[0].organization_id || ''), marketplaceProducts),
    syncSourceStockToMarketplaces(settingsRows[0].organization_id, connection.owner_id, marketplaceProducts),
  ]);
}
async function reconcileSubiektStock(id: string, items: Array<{ id: string; name: string; sku: string; stock: number }>, preview = false) {
  const registered = await databaseRequest(`stores?${new URLSearchParams({ external_id: `eq.${id}`, provider: 'eq.subiekt', select: 'organization_id', limit: '2' })}`);
  const rows = await registered.json() as Array<{ organization_id: string }>;
  if (!Array.isArray(rows) || rows.length !== 1 || !rows[0].organization_id) throw new Error('Subiekt connection is not registered for an organization.');
  const response = await databaseRequest(`rpc/${preview ? 'preview_subiekt_inventory' : 'reconcile_subiekt_inventory'}`, {
    method: 'POST', body: JSON.stringify({ p_organization_id: rows[0].organization_id, p_store_id: id, p_items: items }),
  });
  return await response.json() as { accepted: number; commands: Array<Record<string, unknown>>; conflicts: Array<Record<string, unknown>>; seed_sellnexo?: unknown[]; update_sellnexo?: unknown[] };
}

export default async (request: Request) => {
  const url = new URL(request.url);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { allow: 'GET, POST, OPTIONS' } });
  const id = request.headers.get('x-sellio-store-id') ?? '';
  const connection = id ? await find(id) : null;
  if (!connection || !bearer(request) || !same(hash(bearer(request)), connection.secret_hash)) return json({ error: 'Unauthorized' }, 401);
  if (request.method === 'GET' && url.pathname === '/v1/connector/connection') return json({ service: 'sellio', api_version: '1', store_id: id, status: 'connected', stock_writeback_enabled: connection.metadata.stock_writeback_enabled === true });
  if (request.method === 'POST' && url.pathname === '/v1/connector/subiekt/products') {
    if (connection.metadata.platform !== 'subiekt') return json({ error: 'Nieprawidłowy typ integracji.' }, 403);
    const raw = await request.text();
    if (raw.length > 250000) return json({ error: 'Zbyt duża partia.' }, 413);
    let products: ReturnType<typeof subiektProducts>;
    try { products = subiektProducts(JSON.parse(raw)); } catch (error) { return json({ error: error instanceof Error ? error.message : 'Nieprawidłowe dane.' }, 422); }
    try {
      for (const product of products) await blobs.setJSON(`product:${id}:${product.id}`, product);
      const sync = await reconcileSubiektStock(id, products.map(product => ({ id: product.id, name: product.name, sku: product.sku, stock: product.stock_quantity })));
      await blobs.setJSON(`subiekt-sync:${id}`, { last_received_at: new Date().toISOString(), received: products.length });
      const enabled = connection.metadata.stock_writeback_enabled === true;
      return json({ accepted: products.length, stock_sync: { ...sync, pending_writeback: enabled ? 0 : sync.commands.length, commands: enabled ? sync.commands : [] } });
    } catch { return json({ error: 'Błąd zapisu partii. Ponów tę samą partię.' }, 503); }
  }
  if (request.method === 'POST' && url.pathname === '/v1/connector/subiekt/stock-preview') {
    if (connection.metadata.platform !== 'subiekt') return json({ error: 'Nieprawidłowy typ integracji.' }, 403);
    const raw = await request.text();
    if (raw.length > 250000) return json({ error: 'Zbyt duża partia.' }, 413);
    let items;
    try { items = subiektStockItems(JSON.parse(raw)); } catch (error) { return json({ error: error instanceof Error ? error.message : 'Nieprawidłowe dane.' }, 422); }
    try { return json(await reconcileSubiektStock(id, items, true)); }
    catch { return json({ error: 'Nie udało się przygotować podglądu synchronizacji stanów.' }, 503); }
  }
  if (request.method === 'POST' && url.pathname === '/v1/connector/subiekt/stock-sync') {
    if (connection.metadata.platform !== 'subiekt') return json({ error: 'Nieprawidłowy typ integracji.' }, 403);
    const raw = await request.text();
    if (raw.length > 250000) return json({ error: 'Zbyt duża partia.' }, 413);
    let items;
    try { items = subiektStockItems(JSON.parse(raw)); } catch (error) { return json({ error: error instanceof Error ? error.message : 'Nieprawidłowe dane.' }, 422); }
    try {
      const sync = await reconcileSubiektStock(id, items);
      const enabled = connection.metadata.stock_writeback_enabled === true;
      for (const item of items) {
        const key = `product:${id}:${item.id}`;
        const product = await blobs.get(key, { type: 'json' }) as Record<string, unknown> | null;
        if (product) await blobs.setJSON(key, { ...product, stock_quantity: item.stock, stock_status: item.stock > 0 ? 'instock' : 'outofstock', updated_at: new Date().toISOString() });
      }
      const previous = await blobs.get(`subiekt-sync:${id}`, { type: 'json' }) as Record<string, unknown> | null;
      await blobs.setJSON(`subiekt-sync:${id}`, { ...previous, last_stock_verified_at: new Date().toISOString(), verified_count: items.length });
      return json({ ...sync, pending_writeback: enabled ? 0 : sync.commands.length, commands: enabled ? sync.commands : [] });
    } catch { return json({ error: 'Nie udało się zapisać weryfikacji stanów.' }, 503); }
  }
  if (request.method === 'POST' && url.pathname === '/v1/connector/events') {
    let event: Record<string, unknown>;
    try { event = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
    const eventId = request.headers.get('idempotency-key') ?? '';
    const data = event.data as Record<string, unknown> | undefined;
    const eventType = String(event.event_type || '');
    if (!eventId || event.event_id !== eventId || event.store_id !== id || !['order.created', 'order.updated', 'order.snapshot', 'product.stock_changed'].includes(eventType) || typeof data?.id !== 'string') return json({ error: 'Invalid connector event' }, 422);
    if (eventType === 'product.stock_changed') {
      try { await refreshWooOrderStock(id, connection, { id: data.id, items: [{ product_id: data.id }] }); }
      catch { return json({ error: 'Product event was received, but stock synchronization failed; retry the same event.' }, 503); }
      return json({ accepted: true, event_id: eventId }, 202);
    }
    try { await jobRPC('ingest_shop_order', { p_store: id, p_event_id: eventId, p_event: event }); }
    catch { return json({ error: 'Order persistence failed; retry the same event.' }, 503); }
    try { await refreshWooOrderStock(id, connection, data); }
    catch { return json({ error: 'Order was received, but WooCommerce stock refresh failed; retry the same event.' }, 503); }
    // Same-version conflicts remain ineligible unless a current authenticated source read resolves them.
    const saved = await blobs.get(`order:${id}:${data.id}`, { type: 'json' });
    if (saved?.source_conflict && connection.metadata.catalog_token) {
      try {
        const presta = connection.metadata.platform === 'prestashop';
        const target = presta ? new URL(String(connection.metadata.catalog_url)) : new URL(`/wp-json/sellio/v1/orders/${encodeURIComponent(data.id)}`, String(connection.metadata.site_url));
        if (presta) { target.searchParams.set('action', 'order'); target.searchParams.set('id', data.id); }
        if (target.protocol !== 'https:') throw new Error('HTTPS required');
        const response = await fetch(target, { headers: { 'X-Sellio-Catalog-Token': String(connection.metadata.catalog_token) }, redirect: 'error', signal: AbortSignal.timeout(10000) });
        if (response.ok) await jobRPC('reconcile_shop_order', { p_store: id, p_expected: saved, p_current: await response.json() });
      } catch { /* The persisted conflict remains blocked; another source event can reconcile it. */ }
    }
    if (connection.owner_id && saved && !saved.source_conflict && saved.id===data.id && ['woocommerce','prestashop'].includes(String(connection.metadata.platform||'woocommerce'))) {
      try {
        const { automateShopOrder } = await import('../lib/order-automation.ts');
        await automateShopOrder(id,String(connection.metadata.platform||'woocommerce'),connection.owner_id,saved);
      } catch { console.warn('Order automation failed after shop order persistence'); }
    }
    return json({ accepted: true, event_id: eventId }, 202);
  }
  return json({ error: 'Not found' }, 404);
};

