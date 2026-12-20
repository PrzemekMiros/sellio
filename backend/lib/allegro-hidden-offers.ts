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

export async function listVisibleOffers(store: DatabaseStore, service: AllegroOAuth, account: string, request: Request) {
  const { blobs } = await store.list({ prefix: prefix(account) });
  const hidden = new Set(blobs.map(row => row.key.slice(prefix(account).length)));
  return listOffersWithQueue(store, service, account, request, hidden);
}
