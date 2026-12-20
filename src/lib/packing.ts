export type PackingItem = { id: string; name: string; sku: string; ean: string; shelf: string; quantity: number; variant: string; image: string };
export type PackingOrder = { id: string; number: string; carrier: string; createdAt: string; note: string; items: PackingItem[]; eligible: boolean; snapshot: string; sourceStatus: string; sourceStatusLabel: string };
export type PackingRecord = { status: 'packing' | 'packed' | 'held'; note?: string; packedAt?: string; actor?: string; session?: string; expires?: number };
export type PackingState = { revision: number; baskets: Record<string, string | null>; records: Record<string, PackingRecord>; requireBasket: boolean; readyStatuses?: string[] };
export type PackingBoard = { orders: PackingOrder[]; state: PackingState };
export type PackingCommand = { action: string; revision?: number; orderId?: string; orderIds?: string[]; snapshot?: string; counts?: Record<string, number>; notesRead?: boolean; basketScanned?: boolean; name?: string; note?: string; enabled?: boolean; session?: string; statuses?: string[] };
export const defaultPackingStatuses = ['processing', 'new', 'ready_for_shipment', 'ready_for_pickup'];
export const blockedPackingStatuses = ['cancelled', 'canceled', 'refunded', 'failed', 'completed', 'sent', 'picked_up', 'returned'];
export const initialPackingState = (): PackingState => ({ revision: 0, baskets: {}, records: {}, requireBasket: false });
const text = (value: unknown) => value == null ? '' : String(value);
export function normalizePackingOrder(raw: Record<string, any>, readyStatuses = defaultPackingStatuses): PackingOrder {
  const items = (Array.isArray(raw.items) ? raw.items : []).filter((item: any) => !item.virtual && !item.is_virtual).map((item: any, index: number) => ({
    id: `${text(item.id || item.product_id || 'item')}:${index}`, name: text(item.name || 'Produkt'), sku: text(item.sku), ean: text(item.ean || item.barcode),
    shelf: text(item.shelf || item.location), quantity: Number(item.quantity), image: text(item.image?.src || item.image_url),
    variant: typeof item.variation_attributes === 'object' && item.variation_attributes ? Object.keys(item.variation_attributes).sort().map(key => text(item.variation_attributes[key])).join(' / ') : text(item.variant),
  }));
  const status = text(raw.status).toLowerCase();
  const allegro = raw.allegro;
  const sourceReady = !allegro && raw.source !== 'Allegro' || Boolean(allegro
    && allegro.status === 'READY_FOR_PROCESSING'
    && allegro.fulfillment?.provider?.id === 'SELLER'
    && ['NEW', 'PROCESSING', 'READY_FOR_SHIPMENT', 'READY_FOR_PICKUP'].includes(allegro.fulfillment?.status));
  // Unknown shop statuses require an explicit mapping before entering the queue.
  const eligible = !['__proto__', 'constructor', 'prototype', ''].includes(text(raw.id)) && readyStatuses.includes(status) && !blockedPackingStatuses.includes(status)
    && sourceReady && !raw.source_conflict && items.length > 0 && items.every((item: PackingItem) => Number.isInteger(item.quantity) && item.quantity > 0);
  const value = { id: text(raw.id), number: text(raw.number || raw.id), carrier: text(raw.shipping_method || 'Bez przewoźnika'), createdAt: text(raw.created_at),
    note: text(raw.customer_note || raw.note || raw.allegro?.messageToSeller), items, eligible, sourceStatus: status, sourceStatusLabel: text(raw.status_name || raw.status) };
  return { ...value, snapshot: JSON.stringify({ status, items, note: value.note, sourceVersion: raw.modified_at,
    checkoutStatus: allegro?.status, fulfillment: { status: allegro?.fulfillment?.status, providerId: allegro?.fulfillment?.provider?.id }, revision: allegro?.revision }) };
}
export const basketFor = (state: PackingState, id: string) => Object.keys(state.baskets).find(name => state.baskets[name] === id);
export function applyPackingCommand(state: PackingState, orders: PackingOrder[], command: PackingCommand, actor: string, now = Date.now()): PackingState {
  if (command.revision !== state.revision) throw new Error('Dane zmieniły się na innym stanowisku. Odśwież kolejkę.');
  const next = structuredClone(state);
  const order = orders.find(item => item.id === command.orderId);
  const record = command.orderId ? next.records[command.orderId] : undefined;
  const requireOrder = () => { if (!order?.eligible || record?.status === 'packed') throw new Error('Zamówienie nie jest już dostępne do pakowania.'); return order; };
  const checkLock = () => { if (record?.session && record.session !== command.session && (record.expires || 0) > now) throw new Error('To zamówienie pakuje inne stanowisko.'); };
  switch (command.action) {
    case 'claim': {
      const current = requireOrder(); checkLock();
      if (record?.status === 'held') throw new Error('Najpierw przywróć zamówienie z zakładki Do wyjaśnienia.');
      if (!command.session || !/^[\w-]{8,80}$/.test(command.session)) throw new Error('Brak identyfikatora stanowiska.');
      next.records[current.id] = { status: 'packing', actor, session: command.session, expires: now + 15 * 60_000 }; break;
    }
    case 'complete': {
      const current = requireOrder(); checkLock();
      if (!record?.session || record.session !== command.session || (record.expires || 0) <= now) throw new Error('Sesja pakowania wygasła. Otwórz zamówienie ponownie.');
      if (current.snapshot !== command.snapshot) throw new Error('Zamówienie zmieniło się podczas pakowania. Otwórz je ponownie.');
      if (current.items.some(item => command.counts?.[item.id] !== item.quantity)) throw new Error('Potwierdź wszystkie sztuki produktów.');
      if (current.note && !command.notesRead) throw new Error('Potwierdź przeczytanie uwag.');
      if (state.requireBasket && basketFor(state, current.id) && !command.basketScanned) throw new Error('Zeskanuj koszyk zamówienia.');
      next.records[current.id] = { status: 'packed', actor, packedAt: new Date(now).toISOString() };
      for (const name of Object.keys(next.baskets)) if (next.baskets[name] === current.id) next.baskets[name] = null;
      break;
    }
    case 'hold': {
      const current = requireOrder(); checkLock();
      if (!command.note?.trim() || command.note.length > 1000) throw new Error('Wpisz powód odłożenia (do 1000 znaków).');
      next.records[current.id] = { status: 'held', note: command.note.trim(), actor }; break;
    }
    case 'release': case 'resume': {
      const current = requireOrder(); checkLock();
      if (command.action === 'release' && record?.status === 'held') break;
      delete next.records[current.id]; break;
    }
    case 'addBasket': {
      const name = command.name?.trim().toUpperCase() || '';
      if (!/^[A-Z0-9]{1,8}$/.test(name) || Object.hasOwn(next.baskets, name)) throw new Error('Podaj unikalną nazwę koszyka: 1–8 liter lub cyfr.');
      if (Object.keys(next.baskets).length >= 100) throw new Error('Maksymalnie 100 koszyków.');
      next.baskets[name] = null; break;
    }
    case 'freeBasket': case 'deleteBasket': {
      const name = command.name || '';
      if (!Object.hasOwn(next.baskets, name)) throw new Error('Nie znaleziono koszyka.');
      const occupying = next.baskets[name];
      if (occupying && next.records[occupying]?.status === 'packing' && (next.records[occupying].expires || 0) > now) throw new Error('Koszyk jest używany na stanowisku.');
      if (command.action === 'deleteBasket' && occupying) throw new Error('Najpierw zwolnij koszyk.');
      if (command.action === 'deleteBasket') delete next.baskets[name]; else next.baskets[name] = null;
      break;
    }
    case 'assign': {
      const ids = [...new Set(command.orderIds || [])];
      if (!ids.length || ids.length > 100) throw new Error('Wybierz od 1 do 100 zamówień.');
      const free = Object.keys(next.baskets).filter(name => !next.baskets[name]).sort((a, b) => a.localeCompare(b, 'pl', { numeric: true }));
      const need = ids.filter(id => !basketFor(next, id));
      if (need.some(id => !orders.some(item => item.id === id && item.eligible) || next.records[id]?.status === 'packed' || next.records[id]?.status === 'held')) throw new Error('Wybrane zamówienie nie jest dostępne.');
      if (free.length < need.length) throw new Error(`Brakuje wolnych koszyków: ${need.length - free.length}. Dodaj lub zwolnij koszyki.`);
      need.forEach((id, index) => { next.baskets[free[index]] = id; }); break;
    }
    case 'settings': next.requireBasket = command.enabled === true; break;
    case 'statuses': {
      if (!Array.isArray(command.statuses) || command.statuses.length > 50 || command.statuses.some(status => typeof status !== 'string' || !status || status.length > 80 || blockedPackingStatuses.includes(status.toLowerCase()))) throw new Error('Wybierz poprawne statusy zamówień do realizacji.');
      next.readyStatuses = [...new Set(command.statuses.map(status => status.toLowerCase()))]; break;
    }
    default: throw new Error('Nieznana operacja pakowania.');
  }
  next.revision++;
  return next;
}
export function pickingList(orders: PackingOrder[], state: PackingState) {
  const rows = new Map<string, { key: string; item: PackingItem; quantity: number; destinations: string[] }>();
  for (const order of orders) for (const item of order.items) {
    const key = JSON.stringify([item.sku || item.ean || item.name, item.variant, item.shelf]);
    const row = rows.get(key) || { key, item, quantity: 0, destinations: [] };
    row.quantity += item.quantity;
    row.destinations.push(`${basketFor(state, order.id) ? `Koszyk ${basketFor(state, order.id)}` : `#${order.number}`} × ${item.quantity}`);
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => (a.item.shelf || '\uffff').localeCompare(b.item.shelf || '\uffff', 'pl', { numeric: true }) || a.item.name.localeCompare(b.item.name, 'pl'));
}
