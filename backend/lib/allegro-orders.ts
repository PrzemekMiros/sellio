import { AllegroError, type AllegroOAuth } from './allegro-oauth.ts';
import { getStore } from './app-store.ts';

// Reuse the namespace allowed by app_records_namespace_check. Order and sync
// keys are distinct from the OAuth account/flow keys in this store.
const ordersStore = getStore({ name: 'sellio-allegro', consistency: 'strong' });
const sellerKey = (accountId: string, sellerId: string) => `${encodeURIComponent(accountId)}:${encodeURIComponent(sellerId)}`;
const orderPrefix = (accountId: string, sellerId: string) => `order:${sellerKey(accountId, sellerId)}:`;
const syncKey = (accountId: string, sellerId: string) => `sync:${sellerKey(accountId, sellerId)}`;

type AllegroOrder = Record<string, any> & { id: string };
type SyncState = { eventId?: string; importedAt?: string; snapshotAt?: string; allegroAccountId?: string };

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

async function activeSeller(service: AllegroOAuth, accountId: string, expectedSeller?: string) {
  const status = await service.status(accountId);
  const sellerId = status.account?.id;
  if (!status.connected || !sellerId) throw new AllegroError('Połącz najpierw konto Allegro.', 409);
  if (expectedSeller !== undefined && sellerId !== expectedSeller) throw new AllegroError('Konto Allegro zmieniło się podczas operacji. Odśwież zamówienia.', 409);
  return sellerId;
}

async function save(accountId: string, sellerId: string, order: AllegroOrder) {
  if (!order?.id) throw new AllegroError('Allegro zwróciło zamówienie bez identyfikatora.', 502);
  await ordersStore.setJSON(`${orderPrefix(accountId, sellerId)}${encodeURIComponent(order.id)}`, { ...normalizeAllegroOrder(order), allegro_seller_id: sellerId });
}

async function readAll(accountId: string, sellerId: string) {
  // Legacy order:<user>:<order> rows may already mix sellers. Never infer their
  // ownership from the last sync record; recover verified orders via Allegro.
  const entries = await ordersStore.list({ prefix: orderPrefix(accountId, sellerId) });
  const records = await ordersStore.getMany(entries.blobs.map(entry => entry.key));
  const orders = [...records.values()].filter(order => order?.allegro_seller_id === sellerId) as Array<Record<string, any>>;
  return orders.sort((a, b) => new Date(b.modified_at || b.created_at || 0).getTime() - new Date(a.modified_at || a.created_at || 0).getTime());
}

export async function listAllegroOrders(service: AllegroOAuth, accountId: string, expectedSeller?: string) {
  const sellerId = await activeSeller(service, accountId, expectedSeller);
  const orders = await readAll(accountId, sellerId);
  const sync = await ordersStore.get(syncKey(accountId, sellerId), { type: 'json' }) as SyncState | null;
  await activeSeller(service, accountId, sellerId);
  return { orders, total: orders.length, lastSync: sync?.importedAt || null };
}

type ImportCheckpoint = { offset?: number; snapshotDone?: boolean; imported?: number };
type DurableImport = { sellerId: string; strict: true; guard: () => void | Promise<void>; write: (key: string, value: unknown) => Promise<void>;
  commitEvent?: (records: Record<string, unknown>) => Promise<void>;
  checkpoint?: ImportCheckpoint; saveCheckpoint?: (checkpoint: ImportCheckpoint) => Promise<void> };

/** Shared worker service. GETs can be repeated; writes are fenced and keyed by provider order ID. */
async function durableImport(service: AllegroOAuth, accountId: string, options: DurableImport) {
  const sellerId = await activeSeller(service, accountId, options.sellerId);
  const api = async (path: string) => {
    await options.guard();
    const response = await service.api(accountId, path, {}, sellerId);
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) throw new AllegroError('Nie udało się pobrać zamówień.', response.status >= 400 ? response.status : 502);
    return data;
  };
  const writeOrder = async (order: AllegroOrder) => {
    if (!order?.id) throw new AllegroError('Brak identyfikatora zamówienia.', 502);
    await activeSeller(service, accountId, sellerId);
    await options.write(`${orderPrefix(accountId, sellerId)}${encodeURIComponent(order.id)}`, { ...normalizeAllegroOrder(order), allegro_seller_id: sellerId });
  };
  let imported = options.checkpoint?.imported || 0, events = 0;
  const previousSync = await ordersStore.get(syncKey(accountId, sellerId), { type: 'json' }) as SyncState | null;
  const recentSnapshot = previousSync?.snapshotAt && Date.now() - Date.parse(previousSync.snapshotAt) < 6 * 60 * 60_000;
  for (let offset = options.checkpoint?.offset || 0; !recentSnapshot && !options.checkpoint?.snapshotDone && offset < 10000; offset += 100) {
    const page = await api(`/order/checkout-forms?limit=100&offset=${offset}`);
    if (!Array.isArray(page.checkoutForms)) throw new AllegroError('Nieprawidłowa lista zamówień.', 502);
    for (const order of page.checkoutForms) { await writeOrder(order); imported++; }
    await options.saveCheckpoint?.({ offset: offset + 100, imported, snapshotDone: page.checkoutForms.length < 100 || offset === 9900 });
    if (page.checkoutForms.length < 100) break;
    if (offset < 9900) return { imported, events, orders: [], total: imported, pending: true };
  }
  let cursor = (await ordersStore.get(syncKey(accountId, sellerId), { type: 'json' }) as SyncState | null)?.eventId;
  let resetCursor = false;
  for (;;) {
    let page;
    try { page = await api(`/order/events?limit=100${cursor ? `&from=${encodeURIComponent(cursor)}` : ''}`); }
    catch (error) {
      if (!resetCursor && cursor && error instanceof AllegroError && [400, 422].includes(error.status)) {
        cursor = undefined; resetCursor = true; continue;
      }
      throw error;
    }
    if (!Array.isArray(page.events)) throw new AllegroError('Nieprawidłowa lista zdarzeń.', 502);
    const previous = cursor;
    for (const event of page.events) {
      if (!event.id) throw new AllegroError('Brak identyfikatora zdarzenia.', 502);
      const id = checkoutFormIdFromEvent(event);
      const records: Record<string, unknown> = {};
      if (id) {
        try {
          const order = await api(`/order/checkout-forms/${encodeURIComponent(id)}`);
          if (order.id !== id) throw new AllegroError('Invalid order ID', 502);
          records[`${orderPrefix(accountId, sellerId)}${encodeURIComponent(id)}`] = { ...normalizeAllegroOrder(order), allegro_seller_id: sellerId };
          events++;
        } catch (error) {
          if (!(error instanceof AllegroError) || error.status !== 404) throw error;
          records[`exception:${sellerKey(accountId, sellerId)}:${encodeURIComponent(event.id)}`] = { event, reason: 'checkout_form_removed', needsReconciliation: true };
        }
      }
      cursor = String(event.id);
      records[syncKey(accountId, sellerId)] = { eventId: cursor, allegroAccountId: sellerId, importedAt: previousSync?.importedAt, snapshotAt: previousSync?.snapshotAt };
      await activeSeller(service, accountId, sellerId);
      if (options.commitEvent) await options.commitEvent(records);
      else for (const [key, value] of Object.entries(records)) await options.write(key, value);
    }
    if (page.events.length < 100) break;
    if (cursor === previous) throw new AllegroError('Kursor importu nie zmienił się.', 502);
  }
  await activeSeller(service, accountId, sellerId);
  await options.write(syncKey(accountId, sellerId), { eventId: cursor, importedAt: new Date().toISOString(), snapshotAt: recentSnapshot ? previousSync?.snapshotAt : new Date().toISOString(), allegroAccountId: sellerId });
  return { imported, events, orders: [], total: imported };
}

export async function importAllegroOrders(service: AllegroOAuth, accountId: string, options?: DurableImport) {
  if (options) return durableImport(service, accountId, options);
  let imported = 0, events = 0;
  const sellerId = await activeSeller(service, accountId);
  const api = (path: string) => service.api(accountId, path, {}, sellerId);
  let sync = await ordersStore.get(syncKey(accountId, sellerId), { type: 'json' }) as SyncState | null;
  // Allegro does not support sort=-updatedAt on this resource. The API returns
  // the current checkout forms and the event stream below fills in changes.
  const recent = await api('/order/checkout-forms?limit=100');
  const recentData = await recent.json().catch(() => null);
  if (!recent.ok || !Array.isArray(recentData?.checkoutForms)) throw new AllegroError(`Nie udało się pobrać zamówień Allegro (HTTP ${recent.status}).`, recent.status === 403 ? 403 : 502, 'profile_rejected', recent.status);
  await activeSeller(service, accountId, sellerId);
  for (const order of recentData.checkoutForms) { await save(accountId, sellerId, order); imported++; }

  let lastEventId = sync?.eventId;
  const eventPath = `/order/events?limit=100${sync?.eventId ? `&from=${encodeURIComponent(sync.eventId)}` : ''}`;
  let eventResponse: Response | null = null;
  try { eventResponse = await api(eventPath); } catch (error) { if (error instanceof AllegroError && [409, 429, 503].includes(error.status)) throw error; /* recent orders are still available */ }
  if (eventResponse && !eventResponse.ok && sync?.eventId && [400, 422].includes(eventResponse.status)) {
    sync = null; lastEventId = undefined;
    try { eventResponse = await api('/order/events?limit=100'); } catch (error) { if (error instanceof AllegroError && [409, 429, 503].includes(error.status)) throw error; eventResponse = null; }
  }
  const eventData = await eventResponse?.json().catch(() => null);
  if (eventResponse?.ok && Array.isArray(eventData?.events)) {
    for (const event of eventData.events) {
      const id = checkoutFormIdFromEvent(event);
      if (!id) { lastEventId = text(event?.id) || lastEventId; continue; }
      let detail: Response;
      try { detail = await api(`/order/checkout-forms/${encodeURIComponent(id)}`); } catch (error) { if (error instanceof AllegroError && [409, 429, 503].includes(error.status)) throw error; break; }
      const order = await detail.json().catch(() => null);
      if (!detail.ok || !order?.id) break;
      await save(accountId, sellerId, order); events++;
      lastEventId = text(event?.id) || lastEventId;
    }
  }
  await activeSeller(service, accountId, sellerId);
  await ordersStore.setJSON(syncKey(accountId, sellerId), { eventId: lastEventId, importedAt: new Date().toISOString(), allegroAccountId: sellerId } satisfies SyncState);
  return { imported, events, ...(await listAllegroOrders(service, accountId, sellerId)) };
}
