import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { getStore } from './app-store.ts';
type Account = { id?: string; token: string; organization: string; sandbox: boolean; name: string };
const storage = getStore('sellio-inpost');
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
function key() {
  const value = Buffer.from(process.env.INPOST_ENCRYPTION_KEY || '', 'base64');
  if (value.length !== 32) throw new Error('Ustaw INPOST_ENCRYPTION_KEY na serwerze (32 bajty w Base64).');
  return value;
}
function seal(scope: string, value: Account | Account[]) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key(), iv);
  cipher.setAAD(Buffer.from(scope));
  const content = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), content]).toString('base64');
}
async function read(scope: string) {
  const saved = await storage.getWithMetadata(scope, { type: 'json' });
  if (!saved) return { accounts: [] as Account[], etag: undefined as string | undefined };
  const value = Buffer.from(saved.data.sealed, 'base64'), cipher = createDecipheriv('aes-256-gcm', key(), value.subarray(0, 12));
  cipher.setAAD(Buffer.from(scope)); cipher.setAuthTag(value.subarray(12, 28));
  const decoded = JSON.parse(Buffer.concat([cipher.update(value.subarray(28)), cipher.final()]).toString());
  const accounts: Account[] = Array.isArray(decoded) ? decoded : [decoded];
  return { accounts: accounts.map(account => ({ ...account, id: `${account.sandbox ? 'test' : 'live'}-${account.organization}` })), etag: saved.etag };
}
const publicAccounts = (accounts: Account[]) => ({ connected: accounts.length > 0, accounts: accounts.map(({ token, ...account }) => account) });
async function save(scope: string, accounts: Account[], etag?: string) {
  const result = await storage.setJSON(scope, { sealed: seal(scope, accounts) }, etag ? { onlyIfMatch: etag } : { onlyIfNew: true });
  if (!result.modified) throw new Error('Lista kont zmieniła się. Odśwież stronę i spróbuj ponownie.');
}
async function api(account: Account, path: string) {
  const host = account.sandbox ? 'https://sandbox-api-shipx-pl.easypack24.net' : 'https://api-shipx-pl.easypack24.net';
  const response = await fetch(host + '/v1' + path, { headers: { Authorization: `Bearer ${account.token}` }, redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ? 'InPost odrzucił token. Skopiuj token ShipX ponownie i sprawdź wybrane środowisko.' : response.status === 429 ? 'InPost otrzymał zbyt wiele zapytań. Spróbuj za chwilę.' : 'InPost jest chwilowo niedostępny. Spróbuj ponownie.');
  return response;
}
export async function inpost(request: Request, scope: string, role: string) {
  if (!['owner', 'admin'].includes(role)) return json({ error: 'Integracja InPost jest dostępna dla administratora.' }, 403);
  try {
    const url = new URL(request.url);
    if (request.method === 'POST' && url.searchParams.get('action') === 'discover') {
      key();
      const input = await request.json();
      if (typeof input.token !== 'string' || !input.token.trim() || input.token.length > 4096 || typeof input.sandbox !== 'boolean') return json({ error: 'Wklej token ShipX z Managera Paczek.' }, 422);
      const account: Account = { token: input.token.trim(), sandbox: input.sandbox, organization: '', name: '' };
      const organizations: { id: string; name: string }[] = [];
      for (let page = 1; page <= 100; page++) {
        const data = await (await api(account, `/organizations?page=${page}&per_page=100`)).json();
        if (!Array.isArray(data.items)) throw new Error('InPost nie zwrócił listy organizacji.');
        for (const row of data.items) if (/^\d{1,15}$/.test(String(row.id))) organizations.push({ id: String(row.id), name: String(row.name || row.id) });
        if (data.items.length < 100 || organizations.length >= data.count) return json({ organizations });
      }
      throw new Error('Lista organizacji jest zbyt długa. Skontaktuj się z administratorem.');
    }
    const saved = await read(scope);
    if (request.method === 'DELETE') {
      const id = url.searchParams.get('account');
      if (!id || !saved.accounts.some(account => account.id === id)) return json({ error: 'Wybierz konto do rozłączenia.' }, 404);
      const remaining = saved.accounts.filter(account => account.id !== id);
      await save(scope, remaining, saved.etag);
      return json(publicAccounts(remaining));
    }
    if (request.method === 'PUT') {
      const input = await request.json();
      if (!/^\d{1,15}$/.test(String(input.organization)) || typeof input.token !== 'string' || !input.token.trim() || input.token.length > 4096 || typeof input.sandbox !== 'boolean' || typeof input.name !== 'string' || !input.name.trim() || input.name.length > 100) return json({ error: 'Uzupełnij nazwę konta, token i wybierz organizację.' }, 422);
      const account: Account = { id: `${input.sandbox ? 'test' : 'live'}-${input.organization}`, organization: String(input.organization), token: input.token.trim(), sandbox: input.sandbox, name: input.name.trim() };
      const organization = await (await api(account, `/organizations/${account.organization}`)).json();
      if (String(organization.id) !== account.organization) throw new Error('InPost nie potwierdził organizacji.');
      const accounts = [...saved.accounts.filter(item => item.id !== account.id), account];
      await save(scope, accounts, saved.etag);
      return json(publicAccounts(accounts));
    }
    if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
    if (!url.searchParams.has('action')) return json(publicAccounts(saved.accounts));
    const account = saved.accounts.find(item => item.id === url.searchParams.get('account'));
    if (!account) return json({ error: 'Wybierz podłączone konto InPost.' }, 404);
    if (url.searchParams.get('action') === 'shipments') {
      const page = Math.max(1, Math.min(10000, Number(url.searchParams.get('page')) || 1));
      return json(await (await api(account, `/organizations/${account.organization}/shipments?page=${Math.floor(page)}&per_page=25&sort_by=id&sort_order=desc`)).json());
    }
    if (url.searchParams.get('action') === 'label') {
      const id = url.searchParams.get('id') || '';
      if (!/^\d{1,20}$/.test(id)) return json({ error: 'Nieprawidłowa przesyłka.' }, 422);
      const label = await api(account, `/organizations/${account.organization}/shipments/labels?format=pdf&shipment_ids[]=${id}`);
      if (!(label.headers.get('content-type') || '').includes('application/pdf')) throw new Error('InPost nie zwrócił etykiety PDF.');
      return new Response(await label.arrayBuffer(), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="inpost-${id}.pdf"`, 'Cache-Control': 'no-store' } });
    }
    return json({ connected: true, organization: account.organization, sandbox: account.sandbox, name: account.name });
  } catch (error) { const message = error instanceof Error ? error.message : ''; return json({ error: message.startsWith('Ustaw INPOST_ENCRYPTION_KEY') ? 'Administrator musi najpierw przygotować bezpieczne przechowywanie kont InPost. Skontaktuj się z obsługą Sellnexo.' : /^(InPost |Lista )/.test(message) ? message : 'Nie udało się połączyć z InPost. Spróbuj ponownie lub skontaktuj się z administratorem.' }, 502); }
}

