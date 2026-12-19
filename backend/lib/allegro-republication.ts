import { AllegroError, type AllegroOAuth } from './allegro-oauth.ts';

/** A missing offer is not interchangeable with a failed request or a different seller. */
export async function inspectPreviousOffer(service: AllegroOAuth, accountId: string, previous: Record<string, unknown>) {
  if (typeof previous.offerId !== 'string' || !/^\d{1,30}$/.test(previous.offerId)) throw new AllegroError('Nieprawidłowy numer poprzedniej oferty.', 409);
  const profileResponse = await service.api(accountId, '/me');
  const profile = await profileResponse.json().catch(() => null);
  if (!profileResponse.ok || !profile?.id) throw new AllegroError('Nie udało się potwierdzić konta Allegro. Publikacja pozostaje zablokowana.', 409);
  if (previous.sellerId && previous.sellerId !== profile.id) throw new AllegroError('Połączono inne konto Allegro niż przy poprzedniej publikacji. Połącz właściwe konto przed ponowieniem.', 409);
  const response = await service.api(accountId, `/sale/product-offers/${previous.offerId}`);
  if (response.status === 404) return { status: 'UNAVAILABLE', canReplace: true, sellerId: profile.id, login: profile.login || profile.id };
  if (!response.ok) throw new AllegroError(`Nie udało się sprawdzić poprzedniej oferty (HTTP ${response.status}). Blokada nie została zdjęta.`, response.status === 403 ? 403 : 502);
  const data = await response.json().catch(() => null);
  const status = data?.publication?.status;
  if (data?.id !== previous.offerId || !['ACTIVE', 'ACTIVATING', 'INACTIVE', 'ENDED'].includes(status)) throw new AllegroError('Allegro nie potwierdziło stanu poprzedniej oferty. Blokada pozostaje aktywna.', 502);
  return { status, canReplace: status === 'ENDED', sellerId: profile.id, login: profile.login || profile.id };
}
