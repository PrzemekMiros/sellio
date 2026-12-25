import { getStore } from '../lib/app-store.ts';
import { jobRPC } from '../lib/jobs.ts';
import { subiektProducts } from '../lib/subiekt.ts';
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

export default async (request: Request) => {
  const url = new URL(request.url);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { allow: 'GET, POST, OPTIONS' } });
  const id = request.headers.get('x-sellio-store-id') ?? '';
  const connection = id ? await find(id) : null;
  if (!connection || !bearer(request) || !same(hash(bearer(request)), connection.secret_hash)) return json({ error: 'Unauthorized' }, 401);
  if (request.method === 'GET' && url.pathname === '/v1/connector/connection') return json({ service: 'sellio', api_version: '1', store_id: id, status: 'connected' });
  if (request.method === 'POST' && url.pathname === '/v1/connector/subiekt/products') {
    if (connection.metadata.platform !== 'subiekt') return json({ error: 'Nieprawidłowy typ integracji.' }, 403);
    const raw = await request.text();
    if (raw.length > 250000) return json({ error: 'Zbyt duża partia.' }, 413);
    let products;
    try { products = subiektProducts(JSON.parse(raw)); } catch (error) { return json({ error: error instanceof Error ? error.message : 'Nieprawidłowe dane.' }, 422); }
    try {
      for (const product of products) await blobs.setJSON(`product:${id}:${product.id}`, product);
      await blobs.setJSON(`subiekt-sync:${id}`, { last_received_at: new Date().toISOString(), received: products.length });
      return json({ accepted: products.length });
    } catch { return json({ error: 'Błąd zapisu partii. Ponów tę samą partię.' }, 503); }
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

