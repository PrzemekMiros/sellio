import { authenticatedFetch, databaseFetch } from './auth';

export type WordpressStore = {
  id: string;
  external_id: string;
  name: string;
  site_url: string;
  created_at?: string;
  credentials: { backend_url: string; inventory_sync?: Record<string, unknown> };
};

export type OrderStore = WordpressStore & { provider: 'woocommerce' | 'prestashop' | 'allegro' };

const HIDDEN_DUPLICATE_ORDER_STORE_IDS = new Set([
  '55963a29-fb18-48d6-bc74-6da746d11b92',
  'cf2c43f2-b79a-400d-bca4-d8a1d521f786',
  '53a3eb8c-d092-48e4-bc71-6dd5d70a1bc9',
  'e22339cf-5aa3-45c9-80fb-a86e9a086e2f',
]);

export async function loadOrderStores(): Promise<OrderStore[]> {
  const activeResponse = await authenticatedFetch('/v1/admin/integrations/stores');
  const activePayload = await activeResponse.json().catch(() => null) as { error?: unknown } | Array<{ id: string }> | null;
  if (!activeResponse.ok) {
    const message = activePayload && !Array.isArray(activePayload) && typeof activePayload.error === 'string'
      ? activePayload.error
      : `Nie udało się potwierdzić aktywnych integracji (HTTP ${activeResponse.status}). Spróbuj ponownie.`;
    throw new Error(message);
  }
  const active = activePayload;
  if (!Array.isArray(active)) throw new Error('Nieprawidłowa odpowiedź aktywnych integracji.');
  const activeIds = new Set(active.map(store => store.id));
  if (!activeIds.size) return [];
  const response = await databaseFetch('stores?provider=in.(woocommerce,prestashop)&select=id,external_id,provider,name,site_url,credentials&order=updated_at.desc');
  if (!response.ok) throw new Error('Nie udało się odczytać integracji sklepów z bazy. Spróbuj ponownie.');
  const stores = await response.json() as OrderStore[];
  const seen = new Set<string>();
  return stores.filter(store => {
    if (!activeIds.has(store.id) || HIDDEN_DUPLICATE_ORDER_STORE_IDS.has(store.id)) return false;
    const site = String(store.site_url || '').trim().replace(/\/$/, '').toLowerCase();
    const key = `${store.provider}:${site || String(store.name || '').trim().toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function loadWordpressStore(): Promise<WordpressStore | null> {
  // An empty registry is valid after disconnecting stores. Reading it must not
  // recreate connections from historical connector records.
  return (await loadOrderStores()).find(store => store.provider === 'woocommerce') ?? null;
}

export async function saveInventorySettings(store: WordpressStore, settings: Record<string, unknown>) {
  const response = await databaseFetch(`stores?id=eq.${encodeURIComponent(store.id)}&select=id`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ credentials: { ...store.credentials, inventory_sync: settings } }),
  });
  if (!response.ok || !(await response.json()).length) throw new Error('Nie udało się zapisać zasad w bazie. Spróbuj ponownie.');
}
