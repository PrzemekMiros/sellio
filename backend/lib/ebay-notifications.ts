import { createHash, createPublicKey, verify } from 'node:crypto';
import { appOrigin } from './app-origin.ts';
import { ebayConfiguration, EbayOAuth } from './ebay-oauth.ts';
import { databaseRequest } from './database-store.ts';

export const ebayDeletionPath = '/api/ebay/account-deletion';
export const ebaySubjectHash = (environment: string, clientId: string, userId: string) =>
  createHash('sha256').update(JSON.stringify([environment, clientId, userId])).digest('hex');

const keys = new Map<string, { expires: number; value: Promise<string> }>();
async function publicKey(kid: string, fetcher: typeof fetch) {
  const config = ebayConfiguration();
  if (!config.clientId || !config.clientSecret) throw new Error('Missing notification credentials');
  const cacheKey = JSON.stringify([config.apiHost, config.clientId, kid]);
  const cached = keys.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.value;
  const value = (async () => {
    const response = await fetcher(`${config.apiHost}/identity/v1/oauth2/token`, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { Authorization: `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', scope: 'https://api.ebay.com/oauth/api_scope' }).toString(),
    });
    if (!response.ok) throw new Error('Notification token unavailable');
    const token = (await response.json()).access_token;
    if (typeof token !== 'string' || !token) throw new Error('Invalid notification token');
    const result = await fetcher(`${config.apiHost}/commerce/notification/v1/public_key/${encodeURIComponent(kid)}`, {
      redirect: 'error', signal: AbortSignal.timeout(10000), headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    });
    if (!result.ok) throw new Error('Notification key unavailable');
    const key = (await result.json()).key;
    if (typeof key !== 'string' || key.length > 10000) throw new Error('Invalid notification key');
    const pem = key.trim().match(/^-----BEGIN PUBLIC KEY-----\s*([A-Za-z0-9+/=\s]+?)\s*-----END PUBLIC KEY-----$/);
    if (!pem) throw new Error('Invalid notification key format');
    return `-----BEGIN PUBLIC KEY-----\n${pem[1].replace(/\s/g, '').match(/.{1,64}/g)!.join('\n')}\n-----END PUBLIC KEY-----\n`;
  })();
  if (keys.size >= 100) keys.delete(keys.keys().next().value!);
  keys.set(cacheKey, { expires: Date.now() + 3600000, value });
  try { return await value; } catch (error) { if (keys.get(cacheKey)?.value === value) keys.delete(cacheKey); throw error; }
}

export async function verifyEbayNotification(payload: unknown, header: string, fetcher: typeof fetch = fetch) {
  let signature: any;
  try {
    if (!header || header.length > 4096 || !/^[A-Za-z0-9+/]+={0,2}$/.test(header)) return false;
    signature = JSON.parse(Buffer.from(header, 'base64').toString('utf8'));
    if (typeof signature.kid !== 'string' || !/^[\w-]{1,200}$/.test(signature.kid)
      || typeof signature.signature !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(signature.signature)) return false;
  } catch { return false; }
  const key = createPublicKey(await publicKey(signature.kid, fetcher));
  if (key.asymmetricKeyType !== 'ec') return false;
  // eBay's Event Notification SDK specifies SHA-1 over JSON.stringify(payload).
  // This is provider interoperability, not a configurable algorithm from the request.
  return verify('sha1', Buffer.from(JSON.stringify(payload)), key, Buffer.from(signature.signature, 'base64'));
}

export async function eraseEbayAccount(userId: string) {
  const service = new EbayOAuth();
  const targets = await service.deletionTargets(userId);
  const subject = ebaySubjectHash(service.config.environment, service.config.clientId, userId);
  await databaseRequest('rpc/erase_ebay_marketplace_account', { method: 'POST', body: JSON.stringify({ p_subject: subject, p_accounts: targets }) });
}

export function createEbayDeletionHandler(deps = { verify: verifyEbayNotification, erase: eraseEbayAccount }) {
  return async (request: Request): Promise<Response> => {
    const headers = { 'Cache-Control': 'no-store' };
    const reply = (error: string, status: number) => Response.json({ error }, { status, headers });
    if (!['GET', 'POST'].includes(request.method)) return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET, POST' } });
    const token = process.env.EBAY_DELETION_VERIFICATION_TOKEN || '';
    if (!/^[\w-]{32,80}$/.test(token)) return reply('Notification endpoint is not configured', 503);
    if (request.method === 'GET') {
      const codes = new URL(request.url).searchParams.getAll('challenge_code');
      if (codes.length !== 1 || !codes[0] || codes[0].length > 1024) return reply('Invalid challenge', 400);
      const challengeResponse = createHash('sha256').update(codes[0] + token + appOrigin() + ebayDeletionPath).digest('hex');
      return Response.json({ challengeResponse }, { headers });
    }
    if (!(request.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) return reply('Expected JSON', 415);
    if (Number(request.headers.get('content-length')) > 65536) return reply('Payload too large', 413);
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 65536) return reply('Payload too large', 413);
    let payload: any;
    try { payload = JSON.parse(raw); } catch { return reply('Invalid JSON', 400); }
    const id = payload?.notification?.data?.userId;
    if (payload?.metadata?.topic !== 'MARKETPLACE_ACCOUNT_DELETION' || payload?.metadata?.schemaVersion !== '1.0'
      || typeof id !== 'string' || !id.trim() || id.length > 256
      || typeof payload?.notification?.notificationId !== 'string' || !payload.notification.notificationId || payload.notification.notificationId.length > 256) return reply('Invalid notification', 400);
    try {
      if (!await deps.verify(payload, request.headers.get('x-ebay-signature') || '')) return reply('Invalid signature', 412);
      // Acknowledge only after the transactional deletion commits. Failures remain retryable.
      await deps.erase(id);
      return new Response(null, { status: 204, headers });
    } catch { return reply('Notification processing unavailable', 503); }
  };
}
