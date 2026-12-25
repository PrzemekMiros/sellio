import { authenticatedFetch } from './auth';
import { loadOrderStores, type OrderStore } from './wordpress';

export type AnalyticsOrder = { created_at?: string; total?: string | number; currency?: string };
export type AnalyticsEntry = { order: AnalyticsOrder; channel: string };
export const dayKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export function summarizeOrders(entries: AnalyticsEntry[], days: number, currency: string, now = new Date()) {
  const daily = Array.from({ length: days }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days + index + 1);
    return { key: dayKey(date), label: date.toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' }), count: 0, value: 0 };
  });
  const byDay = new Map(daily.map(day => [day.key, day]));
  const channels = new Map<string, number>();
  let omitted = 0;
  for (const { order, channel } of entries) {
    if (order.currency?.toUpperCase() !== currency) continue;
    const date = new Date(order.created_at || '');
    const value = Number(order.total);
    if (!Number.isFinite(date.getTime()) || order.total == null || order.total === '' || !Number.isFinite(value)) { omitted++; continue; }
    const day = byDay.get(dayKey(date));
    if (!day || date > now) continue;
    day.count++;
    day.value += value;
    channels.set(channel, (channels.get(channel) || 0) + 1);
  }
  return { daily, channels: [...channels].sort((a, b) => b[1] - a[1]), omitted, count: daily.reduce((sum, day) => sum + day.count, 0), value: daily.reduce((sum, day) => sum + day.value, 0) };
}

export async function loadAnalytics<T extends AnalyticsOrder = AnalyticsOrder>() {
  const stores = await loadOrderStores();
  const warnings: string[] = [];
  try {
    const response = await authenticatedFetch('/v1/admin/allegro/status');
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (data.connected && data.account?.id) stores.push({ id: `allegro:${data.account.id}`, external_id: String(data.account.id), provider: 'allegro', name: data.account.login || 'Konto Allegro', credentials: { backend_url: location.origin }, site_url: 'https://allegro.pl' });
  } catch { warnings.push('Nie udało się sprawdzić połączenia z Allegro.'); }
  const results = await Promise.allSettled(stores.map(async (store: OrderStore) => {
    const base = String(store.credentials.backend_url).replace(/\/$/, '');
    const path = store.provider === 'allegro' ? '/v1/admin/allegro/orders' : `/v1/admin/${store.provider === 'prestashop' ? 'prestashop' : 'wordpress'}/stores/${encodeURIComponent(store.external_id)}/orders`;
    const response = await authenticatedFetch(`${base}${path}`);
    const data = await response.json();
    if (!response.ok || !Array.isArray(data.orders)) throw new Error(store.name);
    if (Number(data.total) > data.orders.length) warnings.push(`Kanał ${store.name}: zestawienie obejmuje tylko pobrane zamówienia.`);
    return (data.orders as T[]).map(order => ({ order, provider:store.provider, storeId:store.external_id, channel: `${store.name} · ${store.provider === 'woocommerce' ? 'WooCommerce' : store.provider === 'prestashop' ? 'PrestaShop' : 'Allegro'}` }));
  }));
  results.forEach((result, index) => { if (result.status === 'rejected') warnings.push(`Nie pobrano zamówień: ${stores[index].name}.`); });
  return { entries: results.flatMap(result => result.status === 'fulfilled' ? result.value : []), warnings };
}
