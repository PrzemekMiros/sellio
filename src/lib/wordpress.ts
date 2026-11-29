import { authenticatedFetch, databaseFetch } from './auth';

export type WordpressStore = {
  id: string;
  external_id: string;
  name: string;
  site_url: string;
  created_at?: string;
  credentials: { backend_url: string; inventory_sync?: Record<string, unknown> };
};

export type OrderStore = WordpressStore & { provider: 'woocommerce' | 'prestashop' };

const HIDDEN_DUPLICATE_ORDER_STORE_IDS = new Set([
  '55963a29-fb18-48d6-bc74-6da746d11b92',
  'cf2c43f2-b79a-400d-bca4-d8a1d521f786',
  '53a3eb8c-d092-48e4-bc71-6dd5d70a1bc9',
  'e22339cf-5aa3-45c9-80fb-a86e9a086e2f',
]);

export async function loadOrderStores(): Promise<OrderStore[]> {
  const response = await databaseFetch('stores?provider=in.(woocommerce,prestashop)&select=id,external_id,provider,name,site_url,credentials&order=updated_at.desc');
  if (!response.ok) throw new Error('Nie udało się odczytać integracji sklepów z bazy. Spróbuj ponownie.');
  const stores = await response.json() as OrderStore[];
  const seen = new Set<string>();
  return stores.filter(store => {
    if (HIDDEN_DUPLICATE_ORDER_STORE_IDS.has(store.id)) return false;
    const site = String(store.site_url || '').trim().replace(/\/$/, '').toLowerCase();
    const key = `${store.provider}:${site || String(store.name || '').trim().toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function loadWordpressStore(): Promise<WordpressStore | null> {
  const read = async () => {
    const response = await databaseFetch('stores?provider=eq.woocommerce&select=id,external_id,name,site_url,credentials&order=updated_at.desc&limit=1');
    if (!response.ok) throw new Error('Nie udało się odczytać integracji z bazy. Spróbuj ponownie.');
    const stores = await response.json();
    return (stores[0] as WordpressStore | undefined) ?? null;
  };
  let store = await read();
  if (!store) {
    // Recover existing server connections if the old browser-side save was interrupted.
    const response = await authenticatedFetch('/v1/admin/wordpress/stores');
    if (!response.ok) throw new Error('Nie udało się przywrócić zapisanej integracji. Spróbuj ponownie.');
    store = await read();
  }
  return store;
}

export async function saveInventorySettings(store: WordpressStore, settings: Record<string, unknown>) {
  const response = await databaseFetch(`stores?id=eq.${encodeURIComponent(store.id)}&select=id`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ credentials: { ...store.credentials, inventory_sync: settings } }),
  });
  if (!response.ok || !(await response.json()).length) throw new Error('Nie udało się zapisać zasad w bazie. Spróbuj ponownie.');
}
