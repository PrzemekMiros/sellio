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
