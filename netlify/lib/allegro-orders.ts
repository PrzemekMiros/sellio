import { AllegroError, type AllegroOAuth } from './allegro-oauth.ts';
import { getStore } from './app-store.ts';

// Reuse the namespace allowed by app_records_namespace_check. Order and sync
// keys are distinct from the OAuth account/flow keys in this store.
const ordersStore = getStore({ name: 'sellio-allegro', consistency: 'strong' });
const orderPrefix = (accountId: string) => `order:${accountId}:`;
const syncKey = (accountId: string) => `sync:${accountId}`;

type AllegroOrder = Record<string, any> & { id: string };
type SyncState = { eventId?: string; importedAt?: string; allegroAccountId?: string };

const text = (value: unknown) => typeof value === 'string' ? value : value == null ? '' : String(value);
const money = (value: any) => value && typeof value === 'object' ? { amount: text(value.amount), currency: text(value.currency) } : { amount: '', currency: '' };

function address(value: any) {
  if (!value || typeof value !== 'object') return undefined;
  return {
    first_name: text(value.firstName), last_name: text(value.lastName), company: text(value.companyName),
    address_1: [value.street, value.streetNumber].filter(Boolean).join(' '), address_2: text(value.addressLine2),
    postcode: text(value.zipCode), city: text(value.city), state: text(value.province), country: text(value.countryCode),
  };
}

function normalizeItem(item: any) {
  const price = money(item?.price || item?.originalPrice);
  return {
    id: text(item?.id), name: text(item?.offer?.name || item?.product?.name || 'Produkt Allegro'), sku: text(item?.offer?.external?.id),
    quantity: Number(item?.quantity) || 1, total: price.amount, total_tax: '', currency: price.currency,
    variation_attributes: item?.offer?.variant?.attributes || {}, offer_id: text(item?.offer?.id),
  };
}

export function normalizeAllegroOrder(order: AllegroOrder) {
  const total = money(order.summary?.totalToPay || order.summary?.total);
  const buyer = order.buyer || {};
  const fulfillmentStatus = text(order.fulfillment?.status || 'NEW');
  const paidAt = order.payment?.finishedAt || order.payment?.paidAt || '';
  const updatedAt = order.updatedAt || order.lineItems?.map((item: any) => item?.boughtAt).filter(Boolean).sort().at(-1) || '';
  return {
    id: order.id, number: order.id, source: 'Allegro', external_id: order.id,
    status: fulfillmentStatus, created_at: order.lineItems?.map((item: any) => item?.boughtAt).filter(Boolean).sort()[0] || order.updatedAt || '',
    modified_at: updatedAt, date_paid: paidAt, total: total.amount, currency: total.currency || 'PLN',
    payment_method: text(order.payment?.type || order.payment?.method), shipping_method: text(order.delivery?.method?.name),
    email: text(buyer.email), phone: text(buyer.phoneNumber),
    billing: { first_name: text(buyer.firstName), last_name: text(buyer.lastName), company: text(buyer.companyName), address_1: '', address_2: '', postcode: '', city: '', country: '' },
    shipping: address(order.delivery?.address), items: Array.isArray(order.lineItems) ? order.lineItems.map(normalizeItem) : [],
    allegro: order,
  };
}

export function checkoutFormIdFromEvent(event: Record<string, any>) {
  return text(event?.checkoutForm?.id || event?.order?.checkoutForm?.id);
}

async function save(accountId: string, order: AllegroOrder) {
  if (!order?.id) throw new AllegroError('Allegro zwróciło zamówienie bez identyfikatora.', 502);
  await ordersStore.setJSON(`${orderPrefix(accountId)}${order.id}`, normalizeAllegroOrder(order));
}

async function readAll(accountId: string) {
  const entries = await ordersStore.list({ prefix: orderPrefix(accountId) });
  const orders = (await Promise.all(entries.blobs.map(entry => ordersStore.get(entry.key, { type: 'json' })))).filter(Boolean) as Array<Record<string, any>>;
  return orders.sort((a, b) => new Date(b.modified_at || b.created_at || 0).getTime() - new Date(a.modified_at || a.created_at || 0).getTime());
}

export async function listAllegroOrders(accountId: string) {
  const orders = await readAll(accountId);
  const sync = await ordersStore.get(syncKey(accountId), { type: 'json' }) as SyncState | null;
  return { orders, total: orders.length, lastSync: sync?.importedAt || null };
}

export async function importAllegroOrders(service: AllegroOAuth, accountId: string) {
  let imported = 0, events = 0;
  let sync = await ordersStore.get(syncKey(accountId), { type: 'json' }) as SyncState | null;
  // Allegro does not support sort=-updatedAt on this resource. The API returns
  // the current checkout forms and the event stream below fills in changes.
  const recent = await service.api(accountId, '/order/checkout-forms?limit=100');
  const recentData = await recent.json().catch(() => null);
  if (!recent.ok || !Array.isArray(recentData?.checkoutForms)) throw new AllegroError(`Nie udało się pobrać zamówień Allegro (HTTP ${recent.status}).`, recent.status === 403 ? 403 : 502, 'profile_rejected', recent.status);
  for (const order of recentData.checkoutForms) { await save(accountId, order); imported++; }

  const connectedAccount = await service.status(accountId);
  const externalAccountId = connectedAccount.account?.id;
  // The local cursor belongs to the Allegro seller, not just this Sellio user.
  if (sync?.allegroAccountId && externalAccountId && sync.allegroAccountId !== externalAccountId) sync = null;

  let lastEventId = sync?.eventId;
  const eventPath = `/order/events?limit=100${sync?.eventId ? `&from=${encodeURIComponent(sync.eventId)}` : ''}`;
  let eventResponse: Response | null = null;
  try { eventResponse = await service.api(accountId, eventPath); } catch { /* recent orders are still available */ }
  if (eventResponse && !eventResponse.ok && sync?.eventId && [400, 422].includes(eventResponse.status)) {
    sync = null; lastEventId = undefined;
    try { eventResponse = await service.api(accountId, '/order/events?limit=100'); } catch { eventResponse = null; }
  }
  const eventData = await eventResponse?.json().catch(() => null);
  if (eventResponse?.ok && Array.isArray(eventData?.events)) {
    for (const event of eventData.events) {
      const id = checkoutFormIdFromEvent(event);
      lastEventId = text(event?.id) || lastEventId;
      if (!id) continue;
      let detail: Response;
      try { detail = await service.api(accountId, `/order/checkout-forms/${encodeURIComponent(id)}`); } catch { continue; }
      const order = await detail.json().catch(() => null);
      if (!detail.ok || !order?.id) continue;
      await save(accountId, order); events++;
    }
  }
  await ordersStore.setJSON(syncKey(accountId), { eventId: lastEventId, importedAt: new Date().toISOString(), ...(externalAccountId ? { allegroAccountId: externalAccountId } : {}) } satisfies SyncState);
  return { imported, events, ...(await listAllegroOrders(accountId)) };
}
