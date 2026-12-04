import { AllegroError, type AllegroOAuth } from './allegro-oauth.ts';
import type { AllegroParameterDefinition } from '../../src/lib/allegro-parameters.ts';

export async function loadAllegroParameters(service: AllegroOAuth, userId: string, categoryId: string): Promise<{ parameters: AllegroParameterDefinition[] }> {
  if (!/^\d{1,30}$/.test(categoryId)) throw new AllegroError('Podaj poprawne ID kategorii Allegro.', 400);
  const response = await service.api(userId, `/sale/categories/${categoryId}/parameters`);
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new AllegroError('Nie udało się pobrać parametrów. Sprawdź kategorię i połączenie z Allegro.', response.status === 404 ? 400 : response.status === 403 ? 403 : 502);
  if (!Array.isArray(data?.parameters) || data.parameters.some((p: any) => typeof p?.id !== 'string' || typeof p?.name !== 'string' || typeof p?.type !== 'string')) throw new AllegroError('Allegro zwróciło nieprawidłowe parametry kategorii.', 502);
  return { parameters: data.parameters };
}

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
