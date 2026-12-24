import { AllegroError, type AllegroOAuth } from './allegro-oauth.ts';
import type { AllegroParameterDefinition } from '../../src/lib/allegro-parameters.ts';

export async function listAllegroCategories(service: AllegroOAuth, userId: string, parent: string) {
  if (parent && !/^\d{1,30}$/.test(parent)) throw new AllegroError('Nieprawidłowe ID kategorii.', 400);
  const response = await service.api(userId, '/sale/categories' + (parent ? '?parent.id=' + parent : ''));
  if (!response.ok) throw new AllegroError('Nie udało się pobrać kategorii. Sprawdź połączenie z Allegro.', response.status);
  const { categories } = await response.json();
  if (!Array.isArray(categories)) throw new AllegroError('Nieprawidłowa odpowiedź Allegro.', 502);
  return { categories: categories.filter(c => /^\d+$/.test(c?.id) && typeof c.name === 'string' && typeof c.leaf === 'boolean')
    .map(({id, name, leaf}) => ({id, name, leaf})) };
}

export async function searchAllegroCategories(service: AllegroOAuth, userId: string, phrase: string) {
  const name = phrase.trim();
  const byId = /^\d+$/.test(name);
  if (!name || name.length > (byId ? 30 : 200)) throw new AllegroError('Podaj nazwę lub ID kategorii Allegro.', 400);
  const response = await service.api(userId, byId
    ? `/sale/categories/${name}`
    : `/sale/matching-categories?${new URLSearchParams({ name })}`);
  if (byId && response.status === 404) return { categories: [] };
  if (!response.ok) throw new AllegroError(response.status === 429
    ? 'Allegro ograniczyło liczbę zapytań. Spróbuj za chwilę.'
    : 'Nie udało się wyszukać kategorii Allegro. Sprawdź połączenie z kontem.', response.status === 403 ? 403 : 502);
  const data = await response.json().catch(() => null);
  const results = byId ? [data] : data?.matchingCategories;
  if (!Array.isArray(results)) throw new AllegroError('Nieprawidłowa odpowiedź Allegro.', 502);
  const categories: { id: string; name: string; path: string }[] = [];
  for (const entry of results) {
    if (typeof entry?.id !== 'string' || !/^\d{1,30}$/.test(entry.id) || typeof entry.name !== 'string' || !entry.name.trim()) continue;
    if (byId && (entry.id !== name || entry.leaf !== true)) continue;
    const parents: string[] = [];
    for (let parent = entry.parent; parent?.name && typeof parent.name === 'string'; parent = parent.parent) {
      parents.unshift(parent.name);
    }
    categories.push({ id: entry.id, name: entry.name, path: parents.join(' › ') });
  }
  return { categories };
}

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
