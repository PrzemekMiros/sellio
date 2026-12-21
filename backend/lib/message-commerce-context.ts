import type { AllegroOAuth } from './allegro-oauth.ts';
import type { MessageCommerceContext, ConversationOrder, ConversationProduct } from '../../src/lib/message-commerce-context.ts';

export class MessageContextError extends Error {
  status: number;
  constructor(message: string, status = 502) { super(message); this.status = status; }
}
const text = (value: unknown) => typeof value === 'string' ? value : '';
export const sameBuyer = (a: unknown, b: unknown) => !!text(a) && !!text(b) && text(a).toLowerCase() === text(b).toLowerCase();
const quantity = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : undefined;
export function safeImage(value: unknown) {
  try { const url = new URL(text(value)); return url.protocol === 'https:' && !url.username && !url.password ? url.href : undefined; } catch { return undefined; }
}
const amount = (value: unknown) => typeof value === 'string' && /^\d+(\.\d+)?$/.test(value) ? value : undefined;
export async function contextJson(response: Response) {
  if (!response.ok) throw new MessageContextError(response.status === 403 ? 'Brak dostępu do zamówień lub produktów. Sprawdź uprawnienia integracji.' : 'Nie udało się pobrać danych rozmowy.', response.status);
  const data = await response.json().catch(() => null);
  if (!data || typeof data !== 'object') throw new MessageContextError('Nieprawidłowa odpowiedź marketplace.');
  return data;
}
function allegroOrder(order: any, related: boolean): ConversationOrder {
  if (!text(order?.id) || !Array.isArray(order.lineItems)) throw new MessageContextError('Nieprawidłowe dane zamówienia Allegro.');
  return { id: order.id, related, status: text(order.fulfillment?.status || order.status),
    createdAt: text(order.lineItems[0]?.boughtAt), total: amount(order.summary?.totalToPay?.amount), currency: text(order.summary?.totalToPay?.currency),
    products: order.lineItems.map((item: any) => ({ id: text(item.offer?.id), name: text(item.offer?.name) || 'Produkt Allegro',
      sku: text(item.offer?.external?.id), quantity: quantity(item.quantity), price: amount(item.price?.amount), currency: text(item.price?.currency) })) };
}

export async function allegroCommerceContext(service: Pick<AllegroOAuth, 'api'>, owner: string, threadId: string, offset: number): Promise<MessageCommerceContext> {
  const get = async (path: string) => contextJson(await service.api(owner, path));
  const thread = await get(`/messaging/threads/${encodeURIComponent(threadId)}`);
  const buyer = text(thread.interlocutor?.login);
  if (!buyer || thread.id !== threadId) throw new MessageContextError('Nie można ustalić kupującego tej rozmowy.', 404);
  const result: MessageCommerceContext = { products: [], orders: [], warnings: [], nextOffset: null, scope: 'Zamówienia kupującego. Oznaczenie „Z rozmowy” wskazuje bezpośrednie powiązanie w ostatnich 20 wiadomościach.' };
  const messages = await get(`/messaging/threads/${encodeURIComponent(threadId)}/messages?limit=20&offset=0`);
  if (!Array.isArray(messages.messages)) throw new MessageContextError('Nieprawidłowa lista wiadomości.');
  const orderIds = [...new Set<string>(messages.messages.map((m: any) => text(m.relatesTo?.order?.id)).filter((id: string) => /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id)))];
  const offerIds = [...new Set<string>(messages.messages.map((m: any) => text(m.relatesTo?.offer?.id)).filter((id: string) => /^\d{1,30}$/.test(id)))];
  try {
    const orders = await get(`/order/checkout-forms?${new URLSearchParams({ 'buyer.login': buyer, limit: '20', offset: String(offset) })}`);
    if (!Array.isArray(orders.checkoutForms) || !Number.isSafeInteger(orders.totalCount)) throw new MessageContextError('Nieprawidłowa lista zamówień.');
    result.orders = orders.checkoutForms.filter((o: any) => sameBuyer(o.buyer?.login, buyer)).map((o: any) => allegroOrder(o, orderIds.includes(o.id)));
    result.nextOffset = offset + orders.checkoutForms.length < orders.totalCount ? offset + orders.checkoutForms.length : null;
    if (result.nextOffset === offset) throw new MessageContextError('Niepełna lista zamówień.');
  } catch (error) { result.warnings.push(error instanceof Error ? error.message : 'Nie udało się pobrać zamówień.'); }
  if (offset === 0) {
    for (const id of orderIds.slice(0, 5)) {
      if (result.orders.some(order => order.id === id)) continue;
      try {
        const order = await get(`/order/checkout-forms/${id}`);
        if (!sameBuyer(order.buyer?.login, buyer)) { result.warnings.push('Pominięto zamówienie, którego kupujący nie odpowiada rozmówcy.'); continue; }
        result.orders.push(allegroOrder(order, true));
      } catch { result.warnings.push(`Nie udało się pobrać zamówienia ${id}.`); }
    }
    for (const id of offerIds.slice(0, 5)) {
      try {
        const offer = await get(`/sale/product-offers/${id}`);
        result.products.push({ id, name: text(offer.name) || `Oferta ${id}`, imageUrl: safeImage(offer.images?.[0]),
          sku: text(offer.external?.id), price: amount(offer.sellingMode?.price?.amount), currency: text(offer.sellingMode?.price?.currency) });
      } catch { result.products.push({ id, name: `Oferta ${id}` }); result.warnings.push(`Szczegóły oferty ${id} są niedostępne.`); }
    }
    if (offerIds.length > 5 || orderIds.length > 5) result.warnings.push('Pokazano do 5 bezpośrednich powiązań każdego rodzaju z ostatnich wiadomości.');
  }
  result.orders.sort((a, b) => Number(b.related) - Number(a.related));
  return result;
}

export function ebayContextOrders(data: any, buyer: string): ConversationOrder[] {
  if (!Array.isArray(data?.orders) || !Number.isSafeInteger(data.total) || data.total < 0) throw new MessageContextError('Nieprawidłowa lista zamówień eBay.');
  return data.orders.filter((order: any) => sameBuyer(order.buyer?.username, buyer)).map((order: any) => {
    if (!text(order.orderId) || !Array.isArray(order.lineItems)) throw new MessageContextError('Nieprawidłowe zamówienie eBay.');
    return { id: order.orderId, related: false, createdAt: text(order.creationDate), status: text(order.orderFulfillmentStatus),
      total: amount(order.pricingSummary?.total?.value), currency: text(order.pricingSummary?.total?.currency),
      products: order.lineItems.map((item: any): ConversationProduct => ({ id: text(item.legacyItemId), name: text(item.title) || 'Produkt eBay',
        sku: text(item.sku), quantity: quantity(item.quantity), price: amount(item.lineItemCost?.value), currency: text(item.lineItemCost?.currency) })) };
  });
}
