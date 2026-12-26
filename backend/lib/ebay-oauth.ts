import { readActiveListings, readConversationListing } from './ebay-listings.ts';
import { offerReadCaches } from './allegro-offer-cache.ts';
import { contextJson, ebayContextOrders, sameBuyer } from './message-commerce-context.ts';
import type { MessageCommerceContext } from '../../src/lib/message-commerce-context.ts';
import { getStore } from './app-store.ts';
import { appOrigin } from './app-origin.ts';
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { productSyncEnabled, productSyncMessage } from './product-sync.ts';

const cookieName = '__Host-sellio-ebay-oauth';
const legacyScopes = [
  'https://api.ebay.com/oauth/api_scope',
  'https://api.ebay.com/oauth/api_scope/commerce.identity.readonly',
  'https://api.ebay.com/oauth/api_scope/sell.account',
  'https://api.ebay.com/oauth/api_scope/sell.inventory',
  'https://api.ebay.com/oauth/api_scope/sell.fulfillment',
];
export const ebayMessageScope = 'https://api.ebay.com/oauth/api_scope/commerce.message';
const scopes = [...legacyScopes, ebayMessageScope];
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const offerPages = offerReadCaches<unknown>();
function cachedOfferPage<T>(service: { fetcher: typeof fetch }, key: string, read: () => Promise<T>): Promise<T> {
  return offerPages(service).get(key, read) as Promise<T>;
}
type Tokens = { accessToken: string; refreshToken: string; expiresAt: number };
type Account = { id: string; username: string; accountType?: string; marketplace?: string };
type EbayRecord = { clientId: string; account?: Account; tokens?: Tokens; scopes?: string[]; connectedAt?: string; checkedAt?: string; reconnect?: boolean };

export class EbayError extends Error {
  status: number;
  constructor(message: string, status = 502) { super(message); this.status = status; }
}
export function ebayCookie(value: string, age = 600) { return `${cookieName}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`; }
export function ebayConfiguration() {
  const clientId = process.env.EBAY_CLIENT_ID?.trim() || '';
  const clientSecret = process.env.EBAY_CLIENT_SECRET?.trim() || '';
  const runame = process.env.EBAY_RUNAME?.trim() || '';
  const environment = process.env.EBAY_ENVIRONMENT?.trim().toLowerCase() === 'sandbox' ? 'sandbox' : 'production';
  const apiHost = environment === 'sandbox' ? 'https://api.sandbox.ebay.com' : 'https://api.ebay.com';
  const mediaHost = environment === 'sandbox' ? 'https://apim.sandbox.ebay.com' : 'https://apim.ebay.com';
  const identityHost = environment === 'sandbox' ? 'https://apiz.sandbox.ebay.com' : 'https://apiz.ebay.com';
  const authHost = environment === 'sandbox' ? 'https://auth.sandbox.ebay.com' : 'https://auth.ebay.com';
  const key = Buffer.from(process.env.EBAY_TOKEN_ENCRYPTION_KEY || process.env.ALLEGRO_TOKEN_ENCRYPTION_KEY || '', 'base64');
  const origin = appOrigin();
  return { clientId, clientSecret, runame, key, origin, apiHost, mediaHost, identityHost, authHost, environment, redirectUri: `${origin}/api/ebay/callback`, ready: Boolean(clientId && clientSecret && runame && key.length === 32) };
}

export class EbayOAuth {
  config = ebayConfiguration();
  storage = getStore({ name: 'sellio-ebay', consistency: 'strong' });
  fetcher: typeof fetch;
  constructor(fetcher: typeof fetch = fetch) { this.fetcher = fetcher; }
  private requireConfig() {
    if (!this.config.ready) {
      throw new EbayError('Administrator musi skonfigurować EBAY_CLIENT_ID, EBAY_CLIENT_SECRET, EBAY_RUNAME oraz 32-bajtowy EBAY_TOKEN_ENCRYPTION_KEY na serwerze.', 503);
    }
  }
  private seal(userId: string, record: EbayRecord) {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', this.config.key, iv); cipher.setAAD(Buffer.from(userId));
    const body = Buffer.concat([cipher.update(JSON.stringify(record), 'utf8'), cipher.final()]);
    return { sealed: Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64'),
      ...(record.account ? { subjectHash: createHash('sha256').update(JSON.stringify([this.config.environment, this.config.clientId, record.account.id])).digest('hex') } : {}) };
  }
  private async read(userId: string): Promise<EbayRecord | null> {
    const value = await this.storage.get(`account:${userId}`, { type: 'json' }) as { sealed?: string } | null;
    return this.openRecord(userId, value);
  }
  private openRecord(userId: string, value: { sealed?: string } | null): EbayRecord | null {
    if (!value?.sealed) return null;
    try {
      const data = Buffer.from(value.sealed, 'base64'), decipher = createDecipheriv('aes-256-gcm', this.config.key, data.subarray(0, 12));
      decipher.setAAD(Buffer.from(userId)); decipher.setAuthTag(data.subarray(12, 28));
      const record = JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8')) as EbayRecord;
      return record.clientId === this.config.clientId ? record : null;
    } catch { throw new EbayError('Nie można odczytać zapisanego połączenia eBay.', 503); }
  }
  private write(userId: string, record: EbayRecord) { return this.storage.setJSON(`account:${userId}`, this.seal(userId, record)); }
  async deletionTargets(ebayUserId: string) {
    if (!this.config.clientId || this.config.key.length !== 32) throw new EbayError('Missing deletion configuration', 503);
    const targets: { key: string; version: string }[] = [];
    // Legacy profiles are encrypted and have no subject index. Read through the
    // existing encryption layer, and fence deletion by the version we inspected.
    for await (const page of this.storage.list({ prefix: 'account:', paginate: true })) {
      for (const { key } of page.blobs) {
        const row = await this.storage.getWithMetadata(key, { type: 'json' });
        if (row && this.openRecord(key.slice('account:'.length), row.data)?.account?.id === ebayUserId) targets.push({ key, version: row.etag });
      }
    }
    return targets;
  }
  async status(userId: string) {
    if (!this.config.ready) return { configured: false, connected: false, account: null, redirectUri: this.config.redirectUri };
    const record = await this.read(userId);
    return { configured: true, environment: this.config.environment, connected: Boolean(record?.tokens && record.account), reconnect: Boolean(record?.reconnect), account: record?.account || null, connectedAt: record?.connectedAt || null, checkedAt: record?.checkedAt || null, redirectUri: this.config.redirectUri };
  }
  async start(userId: string) {
    this.requireConfig();
    const state = randomBytes(32).toString('base64url');
    await this.storage.setJSON(`state:${digest(state)}`, { userId, expiresAt: Date.now() + 600_000 });
    const url = new URL(`${this.config.authHost}/oauth2/authorize`);
    url.search = new URLSearchParams({ client_id: this.config.clientId, redirect_uri: this.config.runame, response_type: 'code', scope: scopes.join(' '), state, locale: 'pl-PL' }).toString();
    return { url: url.href, cookie: ebayCookie(state) };
  }
  private async token(params: Record<string, string>) {
    let response: Response;
    try { response = await this.fetcher(`${this.config.apiHost}/identity/v1/oauth2/token`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000), headers: { Authorization: `Basic ${Buffer.from(`${this.config.clientId}:${this.config.clientSecret}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params).toString() }); }
    catch { throw new EbayError('Serwer autoryzacji eBay nie odpowiedział.'); }
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new EbayError(data?.error === 'invalid_grant' ? 'Zgoda eBay wygasła lub została cofnięta. Połącz konto ponownie.' : `eBay odrzucił autoryzację (HTTP ${response.status}).`, response.status === 401 ? 401 : 502);
    if (typeof data?.access_token !== 'string' || !Number.isFinite(data.expires_in)) throw new EbayError('eBay zwrócił nieprawidłową odpowiedź autoryzacji.');
    return { accessToken: data.access_token as string, refreshToken: String(data.refresh_token || params.refresh_token || ''), expiresAt: Date.now() + Number(data.expires_in) * 1000 };
  }
  private async profile(accessToken: string): Promise<Account> {
    const response = await this.fetcher(`${this.config.identityHost}/commerce/identity/v1/user/`, { headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (!response) throw new EbayError('Nie udało się połączyć z API eBay.');
    if (!response.ok) throw new EbayError(`Nie udało się odczytać konta eBay (HTTP ${response.status}).`, response.status === 401 ? 401 : 502);
    const data = await response.json().catch(() => null);
    if (typeof data?.userId !== 'string' || typeof data?.username !== 'string') throw new EbayError('eBay zwrócił nieprawidłowe dane konta.');
    return { id: data.userId, username: data.username, accountType: data.accountType, marketplace: data.registrationMarketplaceId };
  }
  async callback(request: Request) {
    this.requireConfig(); const url = new URL(request.url), state = url.searchParams.get('state') || '';
    const cookie = (request.headers.get('cookie') || '').split(';').map(value => value.trim()).find(value => value.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1) || '';
    if (!state || state.length !== cookie.length || !timingSafeEqual(Buffer.from(state), Buffer.from(cookie))) throw new EbayError('Sesja połączenia eBay wygasła. Rozpocznij ponownie.', 400);
    const key = `state:${digest(state)}`, pending = await this.storage.get(key, { type: 'json' }) as { userId?: string; expiresAt?: number } | null;
    await this.storage.delete(key);
    if (!pending?.userId || Number(pending.expiresAt) < Date.now()) throw new EbayError('Próba połączenia eBay wygasła lub została już użyta.', 400);
    if (url.searchParams.has('error')) throw new EbayError('Nie udzielono zgody na połączenie z eBay.', 400);
    const code = url.searchParams.get('code'); if (!code || code.length > 4096) throw new EbayError('Brak kodu autoryzacji eBay.', 400);
    const tokens = await this.token({ grant_type: 'authorization_code', code, redirect_uri: this.config.runame });
    const account = await this.profile(tokens.accessToken), now = new Date().toISOString();
    await this.write(pending.userId, { clientId: this.config.clientId, account, tokens, scopes, connectedAt: now, checkedAt: now });
    return account;
  }
  private async activeToken(userId: string) {
    this.requireConfig(); const record = await this.read(userId);
    if (!record?.tokens || !record.account) throw new EbayError('Połącz najpierw konto eBay.', 409);
    if (record.reconnect) throw new EbayError('Połącz konto eBay ponownie.', 409);
    if (record.tokens.expiresAt > Date.now() + 60_000) return record.tokens.accessToken;
    try {
      const tokens = await this.token({ grant_type: 'refresh_token', refresh_token: record.tokens.refreshToken, scope: (record.scopes || legacyScopes).join(' ') });
      await this.write(userId, { ...record, tokens }); return tokens.accessToken;
    } catch (error) { await this.write(userId, { ...record, reconnect: true }); throw error; }
  }
  async messagePage(userId: string, query: URLSearchParams) {
    this.requireConfig();
    const record = await this.read(userId);
    if (!record?.tokens || !record.account || record.reconnect) throw new EbayError('Połącz konto eBay w Integracjach, aby pobierać wiadomości.', 409);
    if (!record.scopes?.includes(ebayMessageScope)) throw new EbayError('Połącz ponownie konto eBay w Integracjach i zatwierdź dostęp do wiadomości.', 409);
    const token = await this.activeToken(userId);
    const id = query.get('conversationId');
    const offsetText = query.get('offset') || '0';
    const type = query.get('type') || 'FROM_MEMBERS';
    const status = query.get('status') || 'ACTIVE';
    if (!/^\d{1,7}$/.test(offsetText) || Number(offsetText) % 25 !== 0
      || !['FROM_MEMBERS', 'FROM_EBAY'].includes(type)
      || !['ACTIVE', 'ARCHIVED', 'DELETED', 'READ', 'UNREAD'].includes(status)
      || (id !== null && (!id.trim() || id.length > 256))) throw new EbayError('Nieprawidłowe parametry listy wiadomości.', 400);
    const params = new URLSearchParams({ conversation_type: type, limit: '25', offset: offsetText });
    if (!id) params.set('conversation_status', status);
    const path = id ? `conversation/${encodeURIComponent(id)}` : 'conversation';
    let response: Response;
    try { response = await this.fetcher(`${this.config.apiHost}/commerce/message/v1/${path}?${params}`, {
      method: 'GET', headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      redirect: 'error', signal: AbortSignal.timeout(15000),
    }); } catch { throw new EbayError('eBay nie odpowiedział. Spróbuj odświeżyć wiadomości.', 502); }
    if (response.status === 401) throw new EbayError('Zgoda eBay wygasła. Połącz konto ponownie w Integracjach.', 409);
    if (response.status === 403) throw new EbayError('eBay odmówił dostępu do wiadomości. Sprawdź dostęp aplikacji do Message API i połącz konto ponownie z uprawnieniem commerce.message.', 403);
    if (response.status === 429) throw new EbayError('Limit zapytań eBay został osiągnięty. Odczekaj przed odświeżeniem.', 429);
    if (response.status === 404) throw new EbayError('Nie znaleziono rozmowy eBay.', 404);
    if (!response.ok) throw new EbayError(`Nie udało się pobrać wiadomości eBay (HTTP ${response.status}).`, 502);
    const data = await response.json().catch(() => null);
    const items = id ? data?.messages : data?.conversations;
    if (!Array.isArray(items) || !Number.isSafeInteger(data?.total) || data.total < 0 || items.length > 25) throw new EbayError('eBay zwrócił nieprawidłową listę wiadomości.', 502);
    return { data, account: { id: record.account.id, username: record.account.username }, offset: Number(offsetText) };
  }
  async commerceContext(userId: string, conversationId: string, conversationOffset = 0, offset = 0): Promise<MessageCommerceContext> {
    // Read the authorized conversation page; never trust a buyer or listing ID supplied by the browser.
    const page = await this.messagePage(userId, new URLSearchParams({ offset: String(conversationOffset) }));
    const conversation = page.data.conversations.find((row: any) => row.conversationId === conversationId);
    if (!conversation) throw new EbayError('Rozmowa zmieniła pozycję lub jest niedostępna. Odśwież listę rozmów.', 404);
    const latest = conversation.latestMessage;
    const buyer = sameBuyer(latest?.senderUsername, page.account.username) || sameBuyer(latest?.senderUsername, page.account.id)
      ? latest?.recipientUsername : latest?.senderUsername;
    if (typeof buyer !== 'string' || !buyer || sameBuyer(buyer, page.account.username) || sameBuyer(buyer, page.account.id)) throw new EbayError('Nie można ustalić kupującego tej rozmowy.');
    const token = await this.activeToken(userId);
    const result: MessageCommerceContext = { orders: [], products: [], warnings: [], nextOffset: null,
      scope: 'Zamówienia tego kupującego z ostatnich 90 dni.' };
    if (offset === 0 && conversation.referenceType === 'LISTING' && /^\d{1,30}$/.test(conversation.referenceId || '')) {
      try { result.products.push(await readConversationListing(this.fetcher, this.config.apiHost, token, conversation.referenceId, page.account.username)); }
      catch { result.products.push({ id: conversation.referenceId, name: `Oferta ${conversation.referenceId}` }); result.warnings.push('Szczegóły produktu z rozmowy są niedostępne.'); }
    }
    try {
      const since = new Date(Date.now() - 90 * 86400000).toISOString();
      const query = new URLSearchParams({ limit: '200', offset: String(offset), filter: `creationdate:[${since}..]` });
      const response = await this.fetcher(`${this.config.apiHost}/sell/fulfillment/v1/order?${query}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(15000),
      });
      const data = await contextJson(response);
      result.orders = ebayContextOrders(data, buyer);
      const next = offset + data.orders.length;
      if (next < data.total && next <= offset) throw new EbayError('Niepełna lista zamówień eBay.');
      result.nextOffset = next < data.total ? next : null;
    } catch (error) { result.warnings.push(error instanceof Error ? error.message : 'Nie udało się pobrać zamówień eBay.'); }
    return result;
  }
  async activeListings(userId: string, offset = 0, cached = false) {
    const token = await this.activeToken(userId);
    const read = async () => ({ ...await readActiveListings(this.fetcher, this.config.apiHost, token, offset), environment: this.config.environment });
    return cached ? cachedOfferPage(this, JSON.stringify([userId, this.config.apiHost, digest(token), 'listings', offset]), read) : read();
  }
  async reply(userId: string, input: unknown, files: File[] = []) {
    const body = input as { conversationId?: unknown; recipient?: unknown; text?: unknown } | null;
    const validId = (value: unknown): value is string => typeof value === 'string' && !!value.trim() && value.length <= 256 && !/[\s\u0000-\u001f]/u.test(value);
    const hasConversation = body?.conversationId !== undefined;
    const hasRecipient = body?.recipient !== undefined;
    if (!body || hasConversation === hasRecipient || !validId(hasConversation ? body.conversationId : body.recipient)
      || typeof body.text !== 'string' || !body.text.trim() || body.text.length > 2000) {
      throw new EbayError('Wybierz rozmowę albo podaj login odbiorcy i wpisz wiadomość o długości od 1 do 2000 znaków.', 400);
    }
    this.requireConfig();
    const record = await this.read(userId);
    if (!record?.tokens || !record.account || record.reconnect) throw new EbayError('Połącz konto eBay w Integracjach, aby odpowiadać na wiadomości.', 409);
    if (!record.scopes?.includes(ebayMessageScope)) throw new EbayError('Połącz ponownie konto eBay w Integracjach i zatwierdź dostęp do wiadomości.', 409);
    const token = await this.activeToken(userId);
    const messageMedia: { mediaName: string; mediaType: 'IMAGE'; mediaUrl: string }[] = [];
    for (const file of files) {
      const form = new FormData(); form.set('image', file, file.name);
      let upload: Response;
      try {
        upload = await this.fetcher(`${this.config.mediaHost}/commerce/media/v1_beta/image/create_image_from_file`, {
          method: 'POST', headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, body: form,
          redirect: 'error', signal: AbortSignal.timeout(20000),
        });
      } catch { throw new EbayError('Nie udało się przesłać zdjęcia do eBay. Wiadomość nie została wysłana.', 502); }
      if (!upload.ok) {
        const suffix = ' Wiadomość nie została wysłana.';
        if (upload.status === 401) throw new EbayError('Zgoda eBay wygasła. Połącz konto ponownie w Integracjach.' + suffix, 409);
        if (upload.status === 403) throw new EbayError('eBay odmówił przesłania zdjęcia. Sprawdź dostęp aplikacji do Media API i uprawnienie sell.inventory.' + suffix, 403);
        if (upload.status === 429) throw new EbayError('Limit przesyłania zdjęć do eBay został osiągnięty. Odczekaj przed ponowną próbą.' + suffix, 429);
        if ([400, 413, 415, 422].includes(upload.status)) throw new EbayError('eBay odrzucił zdjęcie. Sprawdź format, rozmiar i wymiary obrazu.' + suffix, 422);
        throw new EbayError(`Usługa przesyłania zdjęć eBay jest niedostępna (HTTP ${upload.status}). Spróbuj ponownie później.` + suffix, 502);
      }
      const image = await upload.json().catch(() => null);
      let imageUrl: URL;
      try { imageUrl = new URL(image?.imageUrl); } catch { throw new EbayError('eBay nie potwierdził adresu zdjęcia. Wiadomość nie została wysłana.', 502); }
      if (imageUrl.protocol !== 'https:' || imageUrl.username || imageUrl.password || !imageUrl.hostname.endsWith('.ebayimg.com')) throw new EbayError('eBay zwrócił nieprawidłowy adres zdjęcia. Wiadomość nie została wysłana.', 502);
      messageMedia.push({ mediaName: file.name.slice(0, 100), mediaType: 'IMAGE', mediaUrl: imageUrl.href });
    }
    const uncertain = 'Nie udało się potwierdzić wysłania. Odśwież rozmowę i sprawdź wiadomości w eBay przed ponowną próbą, aby nie wysłać odpowiedzi dwukrotnie.';
    let response: Response;
    try {
      response = await this.fetcher(`${this.config.apiHost}/commerce/message/v1/send_message`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...(hasConversation ? { conversationId: body.conversationId } : { otherPartyUsername: body.recipient }), messageText: body.text.trim(), ...(messageMedia.length ? { messageMedia } : {}) }),
        redirect: 'error', signal: AbortSignal.timeout(15000),
      });
    } catch { throw new EbayError(uncertain, 502); }
    if (response.status === 401) throw new EbayError('Zgoda eBay wygasła. Połącz konto ponownie w Integracjach.', 409);
    if (response.status === 403) throw new EbayError('eBay odmówił wysłania. Sprawdź dostęp aplikacji do Message API i uprawnienie commerce.message.', 403);
    if (response.status === 429) throw new EbayError('Limit zapytań eBay został osiągnięty. Odczekaj przed ponowną próbą.', 429);
    if (response.status === 400) throw new EbayError('eBay odrzucił wiadomość. Sprawdź treść, login odbiorcy i dostępność rozmowy.', 400);
    if (response.status === 404) throw new EbayError('Nie znaleziono rozmowy eBay.', 404);
    if (!response.ok) throw new EbayError(uncertain, 502);
    const data = await response.json().catch(() => null);
    if (typeof data?.messageId !== 'string' || !data.messageId || typeof data?.messageBody !== 'string') throw new EbayError(uncertain, 502);
    return { messageId: data.messageId as string };
  }
  async inventoryOffers(userId: string, offset = 0, cached = false) {
    const token = await this.activeToken(userId);
    const read = () => this.readInventoryOffers(token, offset);
    return cached ? cachedOfferPage(this, JSON.stringify([userId, this.config.apiHost, digest(token), 'inventory', offset]), read) : read();
  }
  async syncInventoryQuantity(userId: string, sku: string, quantity: number) {
    if (!await productSyncEnabled('ebay', userId)) throw new EbayError(productSyncMessage, 409);
    if (!sku.trim() || sku.length > 100 || !Number.isSafeInteger(quantity) || quantity < 0) throw new EbayError('Nieprawidłowy SKU lub stan produktu.', 422);
    const token = await this.activeToken(userId);
    const getOffers = async (offset: number) => {
      const response = await this.fetcher(`${this.config.apiHost}/sell/inventory/v1/offer?${new URLSearchParams({ sku, limit: '100', offset: String(offset) })}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(15_000),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(data?.offers)) throw new EbayError(`Nie udało się odczytać ofert eBay dla SKU ${sku}.`, response.status || 502);
      if (!Number.isSafeInteger(data.total) || data.total < 0) throw new EbayError(`Niekompletna lista ofert eBay dla SKU ${sku}.`, 502);
      return data as { offers: Array<{ offerId?: string; status?: string }>; total: number };
    };
    const offers: Array<{ offerId: string; availableQuantity: number }> = [];
    let offset = 0;
    while (true) {
      const page = await getOffers(offset);
      for (const offer of page.offers) if (offer.status === 'PUBLISHED' && typeof offer.offerId === 'string') offers.push({ offerId: offer.offerId, availableQuantity: quantity });
      if (offset + page.offers.length >= page.total || page.offers.length === 0) break;
      offset += page.offers.length;
      if (offset > 2000) throw new EbayError(`Lista ofert eBay dla SKU ${sku} przekracza limit synchronizacji.`, 422);
    }
    if (!offers.length) return { updated: 0 };
    const response = await this.fetcher(`${this.config.apiHost}/sell/inventory/v1/bulk_update_price_quantity`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests: [{ sku, shipToLocationAvailability: { quantity }, offers }] }),
      redirect: 'error', signal: AbortSignal.timeout(20_000),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(result?.responses) || result.responses.some((row: any) => !Number.isSafeInteger(row.statusCode) || row.statusCode < 200 || row.statusCode >= 300 || row.errors?.length)) {
      throw new EbayError(`eBay nie potwierdził aktualizacji stanu dla SKU ${sku}.`, response.status || 502);
    }
    return { updated: offers.length };
  }
  private async readInventoryOffers(token: string, offset: number) {
    const get = async (path: string) => {
      let response: Response;
      try {
        // Node fetch otherwise sends Accept-Language: *, which Inventory rejects (25709).
        response = await this.fetcher(`${this.config.apiHost}/sell/inventory/v1/${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Accept-Language': 'en-US' }, redirect: 'error', signal: AbortSignal.timeout(15_000) });
      } catch { throw new EbayError('eBay nie odpowiedział podczas pobierania Inventory. Spróbuj ponownie.', 504); }
      if (response.status === 204) return { inventoryItems: [], offers: [], total: 0 };
      const body = await response.json().catch(() => null);
      if (response.status === 404 && path.startsWith('offer?')
        && body?.errors?.length && body.errors.every((error: { errorId?: number }) => error.errorId === 25713)) return { offers: [], total: 0 };
      if (!response.ok) {
        if (response.status === 429) throw new EbayError('Limit eBay. Spróbuj ponownie później.', 429);
        if ([401, 403].includes(response.status)) throw new EbayError('eBay odmówił dostępu do Inventory. Połącz konto ponownie w Integracjach z uprawnieniem sell.inventory.', 409);
        const codes = (Array.isArray(body?.errors) ? body.errors : []).map((error: { errorId?: number }) => error.errorId).filter(Number.isSafeInteger).slice(0, 3);
        const fields = [...new Set((Array.isArray(body?.errors) ? body.errors : []).flatMap((error: any) =>
          (Array.isArray(error.parameters) ? error.parameters : [])
            .filter((parameter: any) => parameter?.name === 'fieldName' && ['sku', 'limit', 'offset', 'marketplace_id', 'format'].includes(parameter.value))
            .map((parameter: any) => parameter.value as string)))];
        const operation = path.startsWith('offer?') ? 'getOffers' : 'getInventoryItems';
        throw new EbayError(`Nie udało się pobrać ofert eBay (HTTP ${response.status}${codes.length ? `, kod ${codes.join(', ')}` : ''}). Operacja: ${operation}.${fields.length ? ` Nieprawidłowe pole: ${fields.join(', ')}.` : ''}`, 502);
      }
      if (!body || typeof body !== 'object') throw new EbayError('eBay zwrócił nieprawidłową odpowiedź Inventory.', 502);
      return body;
    };
    const page = await get(`inventory_item?limit=20&offset=${offset}`);
    const items = page.inventoryItems || [];
    if (!Array.isArray(items) || !Number.isSafeInteger(page.total) || page.total < 0 || (offset < page.total && !items.length)) {
      throw new EbayError('Niekompletna lista produktów Inventory.');
    }
    const groups: any[][] = new Array(items.length);
    let nextItem = 0;
    let stopped = false;
    // A worker immediately picks up the next SKU instead of waiting for the slowest
    // request in each group of four. Keep the provider concurrency bounded.
    const workers = Array.from({ length: Math.min(4, items.length) }, async () => {
      while (!stopped && nextItem < items.length) {
        const index = nextItem++;
        const item = items[index];
        const rows: any[] = [];
        let offerPage = 0;
        try {
          while (true) {
            const result = await get(`offer?sku=${encodeURIComponent(item.sku)}&limit=100&offset=${offerPage}`);
            if (!Array.isArray(result.offers)) throw new EbayError('Niekompletna lista ofert eBay.');
            for (const offer of result.offers) rows.push({ id: offer.offerId, listingId: offer.listing?.listingId, sku: item.sku, name: item.product?.title || item.sku, description: '', quantity: offer.availableQuantity ?? 0, price: Number(offer.pricingSummary?.price?.value || 0), currency: offer.pricingSummary?.price?.currency || '', status: offer.status === 'PUBLISHED' ? 'active' : 'draft', remote: true, imageUrl: item.product?.imageUrls?.[0] });
            if (rows.length >= (result.total ?? rows.length)) break;
            if (!result.offers.length || offerPage >= 999) throw new EbayError('Niekompletna lista ofert eBay.');
            // getOffers uses page numbers, unlike getInventoryItems' record offsets.
            offerPage++;
          }
          groups[index] = rows;
        } catch (error) { stopped = true; throw error; }
      }
    });
    const results = await Promise.allSettled(workers);
    const failed = results.find(result => result.status === 'rejected');
    if (failed?.status === 'rejected') throw failed.reason;
    const offers = groups.flat();
    return { offers, total: page.total || 0, nextOffset: offset + (page.inventoryItems?.length || 0), environment: this.config.environment };
  }
  async check(userId: string) {
    const record = await this.read(userId), account = await this.profile(await this.activeToken(userId));
    if (!record?.tokens) throw new EbayError('Połącz najpierw konto eBay.', 409);
    await this.write(userId, { ...record, account, checkedAt: new Date().toISOString(), reconnect: false }); return this.status(userId);
  }
  async disconnect(userId: string) { this.requireConfig(); await this.storage.delete(`account:${userId}`); return { disconnected: true }; }
}
