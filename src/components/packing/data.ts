import { authenticatedFetch, isLocalPreview } from '../../lib/auth';
import { loadOrderStores } from '../../lib/wordpress';
import { applyPackingCommand, initialPackingState, normalizePackingOrder, type PackingBoard, type PackingCommand } from '../../lib/packing';
export type PackingSource = { id: string; name: string; provider: string; backend: string; storeId: string };
export async function packingSources(): Promise<PackingSource[]> {
  if (isLocalPreview()) return [{ id: 'demo', name: 'Sklep demonstracyjny', provider: 'demo', backend: '', storeId: 'demo' }];
  const shops = await loadOrderStores();
  const sources = shops.map(shop => ({ id: shop.id, name: shop.name, provider: shop.provider, backend: shop.credentials.backend_url.replace(/\/$/, ''), storeId: shop.external_id }));
  const response = await authenticatedFetch('/v1/admin/allegro/status');
  if (!response.ok) throw new Error('Nie udało się sprawdzić konta Allegro. Odśwież listę źródeł.');
  const status = await response.json();
  if (status.connected) sources.push({ id: 'allegro', name: status.account?.login || 'Allegro', provider: 'allegro', backend: '', storeId: '' });
  return sources;
}
const demoKey = 'sellnexo-packing-demo-v1';
function demoOrders(products: Record<string, any>[], readyStatuses?: string[]) {
  if (!products.length) return [];
  const item = (index: number, quantity: number) => {
    const product = products[index % products.length];
    return { id: product.id, product_id: product.id, name: product.name, sku: product.sku,
      ean: product.ean || product.global_unique_id || '', shelf: product.shelf || product.location || '',
      image_url: product.images?.[0]?.url || product.images?.[0]?.src || '', quantity,
      variation_attributes: product.variation_attributes || {} };
  };
  return Array.from({ length: 6 }, (_, index) => normalizePackingOrder({
    id: `demo-${index + 1}`, number: `SN-${1041 + index}`, status: 'processing', created_at: `2026-12-19T${String(8 + index).padStart(2, '0')}:15:00Z`,
    shipping_method: ['InPost Paczkomaty', 'DPD', 'DHL'][index % 3], customer_note: index === 0 ? 'Proszę zapakować produkty osobno — to prezent.' : '',
    items: [item(index * 2, index % 2 + 1), ...(index % 2 === 0 ? [item(index * 2 + 1, 1)] : [])],
  }, readyStatuses));
}
export async function packingRequest(source: PackingSource, command?: PackingCommand): Promise<PackingBoard> {
  if (source.provider === 'demo' && isLocalPreview()) {
    // Read the same editable catalog as /demo/produkty/lista instead of separate packing fixtures.
    const response = await authenticatedFetch('/v1/admin/wordpress/stores/wp_local/products?limit=2000');
    if (!response.ok) throw new Error('Nie udało się odczytać produktów demonstracyjnych.');
    const { products } = await response.json() as { products: Record<string, any>[] };
    const raw = localStorage.getItem(demoKey);
    const state = raw ? JSON.parse(raw) : initialPackingState();
    const orders = demoOrders(products, state.readyStatuses);
    const next = command ? applyPackingCommand(state, orders, command, 'demo') : state;
    if (command) localStorage.setItem(demoKey, JSON.stringify(next));
    return { orders: demoOrders(products, next.readyStatuses), state: next };
  }
  const params = new URLSearchParams({ provider: source.provider, storeId: source.storeId });
  const response = await authenticatedFetch(`${source.backend}/v1/admin/packing?${params}`, command ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(command),
  } : {});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Nie udało się odczytać pakowania.');
  return data;
}
