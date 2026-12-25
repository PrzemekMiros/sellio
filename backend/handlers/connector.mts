import { getStore } from '../lib/app-store.ts';
import { jobRPC } from '../lib/jobs.ts';
import { subiektProducts, subiektStockItems } from '../lib/subiekt.ts';
import { databaseRequest } from '../lib/database-store.ts';
import { createHash, timingSafeEqual } from 'node:crypto';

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
    if (!eventId || event.event_id !== eventId || event.store_id !== id || !['order.created', 'order.updated', 'order.snapshot'].includes(String(event.event_type)) || typeof data?.id !== 'string') return json({ error: 'Invalid connector event' }, 422);
    try { await jobRPC('ingest_shop_order', { p_store: id, p_event_id: eventId, p_event: event }); }
    catch { return json({ error: 'Order persistence failed; retry the same event.' }, 503); }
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

