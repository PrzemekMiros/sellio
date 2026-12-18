import { AllegroError, type AllegroOAuth } from './allegro-oauth.ts';

export async function allegroMessageRecipient(service: Pick<AllegroOAuth, 'api'>, accountId: string, orderId: string) {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(orderId)) throw new AllegroError('Podaj poprawny identyfikator zamówienia Allegro.', 400);
  const response = await service.api(accountId, `/order/checkout-forms/${orderId}`);
  if (!response.ok) throw new AllegroError(response.status === 404 ? 'Nie znaleziono zamówienia na podłączonym koncie Allegro.' : response.status === 403 ? 'Brak dostępu do zamówień. Połącz ponownie konto Allegro.' : 'Nie udało się pobrać kupującego z Allegro.', response.status);
  const order = await response.json().catch(() => null);
  if (typeof order?.buyer?.login !== 'string' || !order.buyer.login.trim()) throw new AllegroError('Zamówienie nie zawiera loginu kupującego.', 502);
  return { login: order.buyer.login.trim(), name: [order.buyer.firstName, order.buyer.lastName].filter(value => typeof value === 'string').join(' ') };
}

export function newAllegroMessage(input: unknown) {
  const body = input as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') throw new Error('Uzupełnij dane wiadomości.');
  const login = typeof body.login === 'string' ? body.login.trim() : '';
  const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!login || login.length > 100 || /\s/.test(login)) throw new Error('Podaj poprawny login kupującego Allegro.');
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(orderId)) throw new Error('Podaj identyfikator zamówienia Allegro w formacie UUID.');
  if (!text || typeof body.text !== 'string' || body.text.length > 2000) throw new Error('Wpisz wiadomość od 1 do 2000 znaków.');
  return { recipient: { login }, order: { id: orderId }, text };
}
