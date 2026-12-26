export class FakturowniaError extends Error {
  status: number;
  constructor(message: string, status = 502) { super(message); this.status = status; }
}
export function fakturowniaOrigin(value: unknown) {
  if (typeof value !== 'string') throw new FakturowniaError('Podaj adres konta Fakturowni.', 422);
  let url: URL;
  try { url = new URL(value.trim()); } catch { throw new FakturowniaError('Podaj pełny adres HTTPS konta Fakturowni.', 422); }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.fakturownia\.pl$/.test(url.hostname) || (url.pathname !== '/' && url.pathname !== '') || url.search || url.hash) throw new FakturowniaError('Podaj adres w formacie https://twoja-firma.fakturownia.pl, bez dodatkowej ścieżki.', 422);
  return url.origin;
}
export async function fakturowniaRead(metadata: Record<string, unknown>, path: string, fetcher: typeof fetch = fetch) {
  const origin = fakturowniaOrigin(metadata.site_url);
  if (!/^\/(clients\.json|invoices\.json|invoices\/\d+\.pdf)(\?|$)/.test(path)) throw new FakturowniaError('Nieprawidłowa operacja.', 422);
  const token = String(metadata.api_token || '').trim();
  if (!token || token.length > 4096) throw new FakturowniaError('Uzupełnij token API w konfiguracji konta.', 422);
  let response: Response;
  try { response = await fetcher(origin + path, { headers: { Authorization: `Bearer ${token}`, Accept: path.includes('.pdf') ? 'application/pdf' : 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(15000) }); }
  catch { throw new FakturowniaError('Fakturownia nie odpowiedziała. Spróbuj ponownie.', 504); }
  if (!response.ok) throw new FakturowniaError([401,403].includes(response.status) ? 'Fakturownia odrzuciła token lub dostęp do dokumentów. Sprawdź uprawnienia konta.' : response.status === 404 ? 'Nie znaleziono dokumentu w Fakturowni.' : response.status === 429 ? 'Osiągnięto limit zapytań Fakturowni. Spróbuj za chwilę.' : 'Fakturownia jest chwilowo niedostępna.', response.status === 404 ? 404 : 502);
  return response;
}
export async function verifyFakturownia(metadata: Record<string, unknown>) {
  const data = await (await fakturowniaRead(metadata, '/invoices.json?per_page=1&page=1')).json().catch(() => null);
  if (!Array.isArray(data)) throw new FakturowniaError('Fakturownia nie potwierdziła dostępu do faktur.');
}
