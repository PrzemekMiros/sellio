import { createHash } from 'node:crypto';
import { getStore } from './app-store.ts';

type Account = { login: string; sandbox: boolean; metadata: { api_token: string } };
const json = (body: object, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
class Problem extends Error {
  readonly status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}
function check(value: unknown, message = 'Sprawdź dane przesyłki.'): asserts value {
  if (!value) throw new Problem(message);
}
function field(value: unknown, max: number, optional = false) {
  if (optional && (value == null || value === '')) return '';
  check(typeof value === 'string' && value.trim() && value.length <= max && !/[\r\n]/.test(value));
  return value.trim();
}
function address(a: Record<string, unknown>) {
  check(a && /^\d{2}-\d{3}$/.test(field(a.postcode, 6)) &&
    /^\d{9}$/.test(field(a.phone, 9)) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(field(a.email, 100)),
    'Sprawdź kod pocztowy, telefon i e-mail.');
  return { country: 'PL', person: field(a.person, 35), company: field(a.company, 35, true),
    street: field(a.street, 40), housenumber: field(a.housenumber, 5), flatnumber: field(a.flatnumber, 5, true),
    city: field(a.city, 35), postcode: a.postcode, phone: a.phone, email: a.email };
}
function shipment(input: Record<string, any>) {
  const { length, width, height, weight } = input;
  check([length, width, height].every(n => Number.isSafeInteger(n) && n > 0) && Number.isFinite(weight) && weight > 0,
    'Podaj dodatnie wymiary w pełnych centymetrach i wagę w kg.');
  const description = field(input.description, 30);
  check(/[\p{L}\p{N}]/u.test(description), 'Podaj opis zawartości.');
  return { description, shipmenttype: 'box', sender: address(input.sender), recipient: address(input.recipient),
    packs: [{ length, width, height, weight, amount: 1, type: 'ST' }], pickup: { nocourierorder: true } };
}
async function call(account: Account, apimethod: string, data: object = {}) {
  const url = account.sandbox ? 'https://api-sandbox.polkurier.pl/' : 'https://api.polkurier.pl/';
  const response = await fetch(url, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ authorization: { login: account.login, token: account.metadata.api_token }, apimethod, data }),
  });
  if (!response.ok) throw Error();
  const result = await response.json();
  if (result?.status !== 'success') {
    if (result?.error_code === 'ERROR_AUTH_DATA') throw new Problem('Sprawdź ID konta, token API i środowisko Polkuriera.');
    if (result?.error_code === 'TOO_MANY_REQUESTS') throw new Problem('Limit zapytań Polkuriera. Spróbuj później.', 429);
    if (result?.error_code === 'VALIDATION_ERROR') throw new Problem('Polkurier odrzucił dane. Sprawdź adresy i parametry paczki.');
    throw new Problem('Polkurier nie potwierdził operacji. Sprawdź dane i uprawnienia konta.', 502);
  }
  return result.response;
}
async function offers(account: Account, data: object) {
  const [carriers, prices] = await Promise.all([
    call(account, 'available_carriers', { additional_data: true }), call(account, 'order_valuation_v2', data),
  ]);
  if (!Array.isArray(carriers) || !Array.isArray(prices)) throw Error();
  const supported = new Set(carriers.filter(c => c.additional_data?.pickup?.nocourierorder?.available &&
    c.additional_data?.shipmenttype?.box?.available && !c.additional_data?.additional_fields?.some((f: {required: boolean}) => f.required))
    .map(c => c.servicecode));
  return prices.filter(p => supported.has(p.servicecode) && p.available === true && p.shipment === true &&
    Number.isFinite(p.grossprice) && p.grossprice >= 0)
    .map(p => ({ code: String(p.servicecode), name: String(p.serviceName || p.servicecode), gross: p.grossprice as number }))
    .sort((a,b) => a.gross - b.gross);
}

export async function polkurier(request: Request, org: string, role: string) {
  const db = getStore('sellio-connector');
  const key = 'polkurier:' + org;
  const canManage = ['admin', 'owner'].includes(role);
  const status = (account?: Account | null) => json({ connected: !!account, canManage,
    ...(account && { sandbox: account.sandbox, login: canManage ? account.login : undefined }) });
  try {
    if (request.method === 'GET') return status(await db.get(key, { type: 'json' }));
    if (!canManage) return json({ error: 'Wymagany jest dostęp administratora lub właściciela.' }, 403);
    if (request.method === 'DELETE') { await db.delete(key); return status(); }
    if (!['POST','PUT'].includes(request.method)) return json({}, 405);
    const raw = await request.text();
    check(raw.length <= 16000);
    const input = JSON.parse(raw);
    check(input && typeof input === 'object');
    if (request.method === 'PUT') {
      check(typeof input.sandbox === 'boolean' && /^\d{1,20}$/.test(field(input.login, 20)), 'Podaj numeryczny identyfikator konta.');
      const account = { login: input.login.trim(), sandbox: input.sandbox, metadata: { api_token: field(input.token, 2048) } };
      check((await call(account, 'test_auth_api'))?.authorization === true, 'Nie potwierdzono połączenia.');
      if (!(await db.setJSON(key, account)).modified) throw Error();
      return status(account);
    }
    const account: Account | null = await db.get(key, { type: 'json' });
    check(account, 'Najpierw połącz konto Polkurier.');
    if (input.login !== account.login || input.sandbox !== account.sandbox)
      throw new Problem('Zmieniono konto lub środowisko. Odśwież stronę.', 409);
    if (input.action === 'list') {
      check(Number.isSafeInteger(input.page) && input.page > 0);
      const page = await call(account, 'get_orders', { page: input.page, pagesize: 20, search: field(input.search, 80, true) });
      return json({ total: Number(page.totalrows), rows: page.result.map((o: any) => ({
        number: o.number, courier: o.courier_name || o.courier, date: o.date, status: o.status,
        gross: o.price_gross, labels: Array.isArray(o.label) ? o.label.join(', ') : '',
      })) });
    }
    if (input.action === 'label' || input.action === 'status') {
      const orderno = field(input.number, 64);
      if (input.action === 'status') {
        const result = await call(account, 'get_status', { orderno, tracking: true });
        return json({ status: result.status, events: (result.tracking ?? []).map((e: any) => ({
          date: e.status_date, text: e.tracking_status || e.status || e.description, location: e.location,
        })) });
      }
      const result = await call(account, 'get_label', { orderno: [orderno] });
      const pdf = Buffer.from(result.file, 'base64');
      check(pdf.subarray(0,5).toString() === '%PDF-', 'Etykieta PDF nie jest jeszcze dostępna.');
      return new Response(pdf, { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="polkurier.pdf"', 'Cache-Control': 'no-store' } });
    }
    check(input.action === 'quote' || input.action === 'create');
    const data = shipment(input);
    const prices = await offers(account, data);
    if (input.action === 'quote') return json({ prices });
    check(input.confirm === true && prices.some(p => p.code === input.code && p.gross === input.gross),
      'Cena lub dostępność uległa zmianie. Wyceń ponownie.');
    const reference = field(input.reference, 50);
    const id = createHash('sha256').update(JSON.stringify([account.sandbox, account.login, reference])).digest('hex');
    const attempt = 'polkurier-order:' + org + ':' + id;
    const claim = await db.setJSON(attempt, { state: 'pending', at: Date.now() }, { onlyIfNew: true });
    if (!claim.modified) throw new Problem('Ten identyfikator przesyłki był już użyty. Sprawdź zlecenia w Polkurierze.', 409);
    try {
      const result = await call(account, 'create_order', { ...data, courier: input.code,
        external_application_id: 'Sellnexo', external_order_id: reference });
      if (!result?.order_number) throw Error();
      await db.setJSON(attempt, { state: 'created', number: result.order_number }, { onlyIfMatch: claim.etag });
      return json({ number: result.order_number, gross: result.price_gross, paid: result.is_paid });
    } catch (e) {
      if (e instanceof Problem && [400,429].includes(e.status)) {
        await db.delete(attempt);
        throw e;
      }
      throw new Problem('Wynik nadania jest niepewny. Nie ponawiaj zlecenia. Sprawdź konto Polkurier.', 502);
    }
  } catch (e) {
    return e instanceof Problem ? json({ error: e.message }, e.status) :
      json({ error: 'Nie udało się potwierdzić operacji Polkurier.' }, 502);
  }
}
