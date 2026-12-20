import type { DatabaseStore } from './database-store.ts';
import { AllegroError, type AllegroOAuth } from './allegro-oauth.ts';
import { listOffersWithQueue } from './allegro-publication-queue.ts';

const prefix = (account: string) => `allegro-hidden-ended:${account}:`;

/** Remove only the local list entry; Allegro does not allow deleting published offers. */
export async function hideEndedOffer(store: DatabaseStore, service: AllegroOAuth, account: string, id: string) {
  const response = await service.api(account, `/sale/product-offers/${id}`);
  if (!response.ok) throw new AllegroError('Nie udało się sprawdzić aktualnego statusu oferty.', response.status);
  const offer = await response.json();
  if (offer.publication?.status !== 'ENDED') throw new AllegroError('Można usunąć z listy tylko zakończoną ofertę. Odśwież listę i sprawdź status.', 409);
  await store.setJSON(`${prefix(account)}${id}`, { id, hiddenAt: new Date().toISOString() });
  return { pending: false };
}

export async function listVisibleOffers(store: DatabaseStore, service: AllegroOAuth, account: string, request: Request, load = listOffersWithQueue) {
  const { blobs } = await store.list({ prefix: prefix(account) });
  const hidden = new Set(blobs.map(row => row.key.slice(prefix(account).length)));
  if (!hidden.size) return load(store, service, account, request);
  const url = new URL(request.url);
  const status = url.searchParams.get('status');
  const visible = (row: any) => row.publication?.status !== 'ENDED' || !hidden.has(String(row.id));
  const all = async (query: URL) => {
    const offers: any[] = [];
    for (let offset = 0; offset < 100000; offset += 100) {
      const page = new URL(query);
      page.searchParams.set('offset', String(offset)); page.searchParams.set('limit', '100'); page.searchParams.delete('counts');
      const data = await load(store, service, account, new Request(page));
      offers.push(...data.offers);
      if (data.offers.length < 100 || offset + 100 >= data.totalCount) return [...new Map(offers.map(row => [String(row.id), row])).values()];
    }
    throw new AllegroError('Zbyt wiele ofert do odczytu. Zawęź wyszukiwanie.', 422);
  };
  const result = await load(store, service, account, request);
  let ended: any[] | undefined;
  if (!status || status === 'ENDED') {
    const rows = (await all(url)).filter(visible);
    const offset = Math.max(0, Math.min(100000, Math.floor(Number(url.searchParams.get('offset')) || 0)));
    const limit = Math.max(1, Math.min(100, Math.floor(Number(url.searchParams.get('limit')) || 50)));
    result.offers = rows.slice(offset, offset + limit); result.totalCount = rows.length;
    if (status === 'ENDED' && !url.searchParams.get('phrase') && !url.searchParams.has('external.id')) ended = rows;
  }
  if (typeof result.statusCounts?.ENDED === 'number') {
    const query = new URL(url);
    query.searchParams.set('status', 'ENDED'); query.searchParams.delete('phrase'); query.searchParams.delete('external.id');
    result.statusCounts.ENDED = (ended ?? (await all(query)).filter(visible)).length;
  }
  return result;
}
