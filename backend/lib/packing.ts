import type { DatabaseStore } from './database-store.ts';
import { applyPackingCommand, initialPackingState, normalizePackingOrder, type PackingCommand, type PackingState } from '../../src/lib/packing.ts';

export async function packingResponse(request: Request, store: DatabaseStore, key: string, actor: string, loadOrders: () => Promise<Record<string, any>[]>, refreshOrder?: (id: string) => Promise<Record<string, any>>) {
  const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
  if (!['GET', 'POST'].includes(request.method)) return json({ error: 'Niedozwolona metoda.' }, 405);
  const saved = await store.getWithMetadata(key, { type: 'json' });
  const state: PackingState = saved?.data || initialPackingState();
  const rawOrders = await loadOrders();
  const orders = rawOrders.map(order => normalizePackingOrder(order, state.readyStatuses));
  if (request.method === 'GET') return json({ orders, state });
  const raw = await request.text();
  if (raw.length > 200_000) return json({ error: 'Zbyt duże żądanie.' }, 413);
  let command: PackingCommand;
  try { command = JSON.parse(raw); if (!command || typeof command !== 'object') throw new Error(); }
  catch { return json({ error: 'Nieprawidłowe dane.' }, 400); }
  if (['claim', 'complete'].includes(command.action)) {
    if (!command.orderId || !refreshOrder) return json({ error: 'Brak możliwości potwierdzenia aktualnego zamówienia u źródła.' }, 409);
    try {
      const current = normalizePackingOrder(await refreshOrder(command.orderId), state.readyStatuses);
      const index = orders.findIndex(order => order.id === command.orderId);
      if (index < 0 || current.id !== command.orderId || current.snapshot !== orders[index].snapshot) return json({ error: 'Zamówienie zmieniło się u źródła. Zsynchronizuj i otwórz je ponownie.' }, 409);
      orders[index] = current;
    } catch { return json({ error: 'Nie można potwierdzić aktualnego stanu zamówienia. Pakowanie wstrzymane.' }, 409); }
  }
  let next: PackingState;
  try { next = applyPackingCommand(state, orders, command, actor); }
  catch (error) { return json({ error: error instanceof Error ? error.message : 'Nie można zapisać pakowania.' }, 409); }
  const result = await store.setJSON(key, next, saved ? { onlyIfMatch: saved.etag } : { onlyIfNew: true });
  if (!result.modified) return json({ error: 'Inne stanowisko zapisało zmiany. Odśwież kolejkę przed ponowną operacją.' }, 409);
  return json({ orders: rawOrders.map(order => normalizePackingOrder(order, next.readyStatuses)), state: next });
}
