import { AllegroError, AllegroOAuth } from './allegro-oauth.ts';
import { EbayOAuth } from './ebay-oauth.ts';
import { productSyncEnabled } from './product-sync.ts';
import { databaseRequest } from './database-store.ts';

type StockSource = { id?: unknown; sku?: unknown; stock_quantity?: unknown; manage_stock?: unknown };

function normalizedStock(product: StockSource) {
  const sku = typeof product.sku === 'string' ? product.sku.trim() : '';
  const quantity = product.stock_quantity;
  if (!sku || sku.length > 100 || ![true, 'parent'].includes(product.manage_stock as boolean | string) || !Number.isSafeInteger(quantity) || Number(quantity) < 0) return null;
  return { id: String(product.id || ''), sku, quantity: Number(quantity) };
}

async function syncAllegro(ownerIds: string[], sku: string, quantity: number) {
  const service = new AllegroOAuth();
  let ownerId: string | undefined, accountId: string | undefined;
  for (const candidate of ownerIds) {
    if (!await productSyncEnabled('allegro', candidate)) continue;
    const status = await service.status(candidate);
    if (status.connected && status.account?.id) { ownerId = candidate; accountId = status.account.id; break; }
  }
  if (!ownerId || !accountId) return;
  const response = await service.api(ownerId, `/sale/offers?external.id=${encodeURIComponent(sku)}&limit=100`, {}, accountId);
  const page = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(page?.offers)) throw new Error('Nie udało się odczytać powiązanych ofert Allegro.');
  const offers = page.offers.filter((offer: any) => offer?.publication?.status === 'ACTIVE' && /^\d{1,30}$/.test(String(offer.id || '')));
  for (const offer of offers) {
    const updated = await service.api(ownerId, `/sale/product-offers/${offer.id}`, {
      method: 'PATCH', body: JSON.stringify({ stock: { available: quantity } }),
    }, accountId);
    if (!updated.ok && updated.status !== 202) throw new AllegroError('Allegro nie potwierdziło aktualizacji stanu oferty.', updated.status);
  }
}

async function syncEbay(ownerIds: string[], sku: string, quantity: number) {
  const service = new EbayOAuth();
  for (const ownerId of ownerIds) {
    if (!await productSyncEnabled('ebay', ownerId)) continue;
    const status = await service.status(ownerId);
    if (!status.connected) continue;
    await service.syncInventoryQuantity(ownerId, sku, quantity);
    return;
  }
}

/** Push an absolute, freshly-read source quantity to linked live marketplace offers. */
export async function syncSourceStockToMarketplaces(organizationId: string, preferredOwnerId: string | undefined, products: StockSource[]) {
  const membersResponse = await databaseRequest(`organization_members?${new URLSearchParams({ organization_id: `eq.${organizationId}`, select: 'user_id', order: 'created_at.asc' })}`);
  const members = await membersResponse.json() as Array<{ user_id: string }>;
  const ownerIds = [...new Set([preferredOwnerId, ...(Array.isArray(members) ? members.map(member => member.user_id) : [])].filter((value): value is string => Boolean(value)))];
  if (!ownerIds.length) return;
  const bySku = new Map<string, NonNullable<ReturnType<typeof normalizedStock>>>();
  const ambiguous = new Set<string>();
  for (const product of products) {
    const row = normalizedStock(product);
    if (!row) continue;
    const previous = bySku.get(row.sku);
    if (previous && previous.id !== row.id) ambiguous.add(row.sku);
    else bySku.set(row.sku, row);
  }
  const rows = [...bySku.values()].filter(row => !ambiguous.has(row.sku));
  for (const row of rows) {
    await Promise.all([syncAllegro(ownerIds, row.sku, row.quantity), syncEbay(ownerIds, row.sku, row.quantity)]);
  }
}
