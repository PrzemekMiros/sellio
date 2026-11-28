import { AllegroError, AllegroOAuth } from './allegro-oauth.ts';

export type AllegroSetting = { id: string; name: string };

function normalizeList(value: unknown, key: string): AllegroSetting[] {
  const source = value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : null;
  if (!Array.isArray(source)) throw new AllegroError('Allegro zwróciło nieprawidłową listę ustawień sprzedaży.', 502);
  return source.flatMap(item => {
    if (!item || typeof item !== 'object') return [];
    const row = item as Record<string, unknown>;
    return typeof row.id === 'string' && typeof row.name === 'string' && row.id.length <= 200 && row.name.length <= 500
      ? [{ id: row.id, name: row.name }] : [];
  }).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
}

async function read(service: AllegroOAuth, userId: string, path: string, key: string) {
  const response = await service.api(userId, path);
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new AllegroError(`Nie udało się pobrać ustawień Allegro (HTTP ${response.status}).`, response.status === 403 ? 403 : 502, 'profile_rejected', response.status);
  return normalizeList(data, key);
}

export async function loadAllegroSettings(service: AllegroOAuth, userId: string) {
  const [shippingRates, returnPolicies, impliedWarranties] = await Promise.all([
    read(service, userId, '/sale/shipping-rates', 'shippingRates'),
    read(service, userId, '/after-sales-service-conditions/return-policies', 'returnPolicies'),
    read(service, userId, '/after-sales-service-conditions/implied-warranties', 'impliedWarranties')
  ]);
  return { shippingRates, returnPolicies, impliedWarranties };
}
