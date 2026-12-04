import { AllegroError, type AllegroOAuth } from './allegro-oauth.ts';

export async function searchAllegroProducts(service: AllegroOAuth, userId: string, phrase: string, mode: string) {
  if (!phrase.trim() || phrase.length > 200 || !['', 'GTIN'].includes(mode)) throw new AllegroError('Podaj nazwę lub EAN / GTIN produktu.', 400);
  const query = new URLSearchParams({ phrase: phrase.trim(), language: 'pl-PL' });
  if (mode) query.set('mode', mode);
  const response = await service.api(userId, `/sale/products?${query}`);
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new AllegroError('Nie udało się przeszukać katalogu Allegro. Sprawdź połączenie i uprawnienia konta.', response.status === 403 ? 403 : 502);
  if (!Array.isArray(data?.products)) throw new AllegroError('Allegro zwróciło nieprawidłowe wyniki wyszukiwania.', 502);
  return { products: data.products.filter((item: any) => typeof item.id === 'string' && typeof item.name === 'string' && typeof item.category?.id === 'string')
    .map((item: any) => ({ id: item.id, name: item.name, categoryId: item.category.id })) };
}
