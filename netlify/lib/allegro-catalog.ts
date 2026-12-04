import { AllegroError, type AllegroOAuth } from './allegro-oauth.ts';
import type { AllegroParameterDefinition } from '../../src/lib/allegro-parameters.ts';

export async function loadAllegroParameters(service: AllegroOAuth, userId: string, categoryId: string): Promise<{ parameters: AllegroParameterDefinition[] }> {
  if (!/^\d{1,30}$/.test(categoryId)) throw new AllegroError('Podaj poprawne ID kategorii Allegro.', 400);
  const response = await service.api(userId, `/sale/categories/${categoryId}/parameters`);
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const reason = response.status === 404 ? 'Allegro nie udostępnia parametrów dla tego ID kategorii. W sekcji „Wyszukaj produkt w katalogu Allegro” wyszukaj produkt po EAN lub nazwie i wybierz właściwy wynik — jego kategoria zostanie wpisana automatycznie. ID ze strony Allegro może nie być aktualną kategorią do wystawiania.'
      : response.status === 401 ? 'Allegro odrzuciło autoryzację. Odnów połączenie w Integracjach.'
      : response.status === 403 ? 'Allegro odmówiło dostępu do parametrów dla tego połączenia.'
      : response.status === 429 ? 'Allegro ograniczyło liczbę zapytań. Spróbuj ponownie za chwilę.' : 'Nie udało się pobrać parametrów z Allegro.';
    const details = Array.isArray(data?.errors) ? data.errors.map((error: any) => typeof error?.userMessage === 'string' ? error.userMessage : typeof error?.code === 'string' ? error.code : '').filter(Boolean).slice(0, 3).join(' ').slice(0, 600) : '';
    throw new AllegroError(`${reason} (kategoria ${categoryId}, HTTP ${response.status})${details ? ` ${details}` : ''}`, response.status === 404 ? 400 : response.status === 403 ? 403 : 502, 'profile_rejected', response.status);
  }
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
