import { databaseRequest } from './database-store.ts';

export const productSyncMessage = 'Synchronizacja produktów jest wyłączona dla tej integracji. Włącz ją w Ustawieniach → Integracje, aby pobierać produkty lub wysyłać zmiany produktów, cen i stanów.';
export type SyncProvider = 'woocommerce' | 'prestashop' | 'allegro' | 'ebay';
export function syncIdentity(provider: SyncProvider, id: string) {
  return { namespace: provider === 'allegro' ? 'sellio-allegro' : provider === 'ebay' ? 'sellio-ebay' : 'sellio-connector',
    record_key: `${provider === 'allegro' || provider === 'ebay' ? 'account' : 'store'}:${id}` };
}
export async function productSyncEnabled(provider: SyncProvider, id: string) {
  const identity = syncIdentity(provider, id);
  const response = await databaseRequest(`integration_product_sync?${new URLSearchParams({ namespace: `eq.${identity.namespace}`, record_key: `eq.${identity.record_key}`, select: 'enabled' })}`);
  const rows = await response.json();
  if (!Array.isArray(rows) || rows.length > 1 || (rows.length === 1 && typeof rows[0].enabled !== 'boolean')) throw new Error('Nie można odczytać ustawień synchronizacji produktów.');
  // New connections are off. A failed/missing migration never enables writes.
  return rows[0]?.enabled === true;
}
export async function saveProductSync(provider: SyncProvider, id: string, enabled: boolean) {
  await databaseRequest('integration_product_sync?on_conflict=namespace,record_key', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify({ ...syncIdentity(provider, id), enabled, updated_at: new Date().toISOString() }) });
}
