import { randomBytes } from 'node:crypto';
import { appOrigin } from './app-origin.ts';
import { getStore } from './app-store.ts';
import { databaseRequest } from './database-store.ts';
import { activeSlackEvents, slackEvents, slackWebhook, type SlackEvent } from '../../src/lib/slack-events.ts';

const channelScopes = ['channels:read', 'groups:read', 'chat:write', 'chat:write.public'];
const cookieName = '__Host-sellnexo-slack';
const callbackUrl = () => appOrigin() + '/api/slack/callback';
const cookie = (value: string) => `${cookieName}=${value}; Path=/; Max-Age=${value ? 600 : 0}; Secure; HttpOnly; SameSite=Lax`;
export const slackReady = () => !!(process.env.SLACK_CLIENT_ID && process.env.SLACK_CLIENT_SECRET &&
  Buffer.from(process.env.SELLIO_INTEGRATION_ENCRYPTION_KEY || '', 'base64').length === 32);

export async function beginSlack(request: Request, org: string, user: string, role: string) {
  if (request.method !== 'POST') return new Response(null, { status: 405 });
  if (!['owner', 'admin'].includes(role)) return Response.json({ error: 'Brak uprawnień do połączenia Slacka.' }, { status: 403 });
  if (!slackReady()) return Response.json({ error: 'Administrator serwera musi skonfigurować aplikację Slack.' }, { status: 503 });
  const input = await request.json().catch(() => null);
  if (!Array.isArray(input?.events) || !input.events.every((e: unknown) => typeof e === 'string' && Object.hasOwn(slackEvents, e))) {
    return Response.json({ error: 'Wybierz zdarzenia z listy.' }, { status: 400 });
  }
  try {
    const db = getStore('sellio-connector');
    const current = await db.getWithMetadata('slack:' + org);
    const state = randomBytes(32).toString('hex');
    const saved = await db.setJSON('slack-oauth:' + user, {
      org, state, channels: input.channels === true, events: [...new Set<SlackEvent>(input.events)], expires: Date.now() + 600000,
      version: current?.etag ?? null,
    });
    if (!saved.modified) throw new Error();
    const params = new URLSearchParams({ client_id: process.env.SLACK_CLIENT_ID!, scope: input.channels === true ? ['incoming-webhook', ...channelScopes].join(',') : 'incoming-webhook', redirect_uri: callbackUrl(), state });
    return Response.json({ url: 'https://slack.com/oauth/v2/authorize?' + params }, {
      headers: { 'Set-Cookie': cookie(user + '.' + state), 'Cache-Control': 'no-store' },
    });
  } catch { return Response.json({ error: 'Nie udało się rozpocząć połączenia.' }, { status: 503 }); }
}

export async function slackCallback(request: Request) {
  if (request.method !== 'GET') return new Response(null, { status: 405 });
  const finish = (status: 'connected' | 'cancelled' | 'failed') => new Response(null, { status: 303, headers: {
    Location: appOrigin() + '/admin/integracje?slack=' + status, 'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer', 'Set-Cookie': cookie(''),
  } });
  try {
    const params = new URL(request.url).searchParams;
    const value = request.headers.get('cookie')?.split(';').map(s => s.trim()).find(s => s.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
    const match = value?.match(/^([\w-]+)\.([a-f0-9]{64})$/);
    if (!slackReady() || !match || params.get('state') !== match[2]) return finish('failed');
    const user = match[1], key = 'slack-oauth:' + user;
    const db = getStore('sellio-connector');
    const pending = await db.getWithMetadata(key);
    if (!pending?.etag || pending.data.state !== match[2] || pending.data.expires <= Date.now()) return finish('failed');
    // Consume this attempt exactly once before exchanging the short-lived code.
    if (!(await db.setJSON(key, { used: true }, { onlyIfMatch: pending.etag })).modified) return finish('failed');
    if (params.get('error') === 'access_denied') return finish('cancelled');
    const code = params.get('code');
    if (!code || params.has('error')) return finish('failed');
    const { org, version, events } = pending.data;
    const query = new URLSearchParams({ organization_id: 'eq.' + org, user_id: 'eq.' + user, select: 'role' });
    const [membership] = await (await databaseRequest('organization_members?' + query)).json();
    if (!['admin', 'owner'].includes(membership?.role)) return finish('failed');
    const response = await fetch('https://slack.com/api/oauth.v2.access', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
      headers: { Authorization: 'Basic ' + Buffer.from(process.env.SLACK_CLIENT_ID + ':' + process.env.SLACK_CLIENT_SECRET).toString('base64') },
      body: new URLSearchParams({ code, redirect_uri: callbackUrl() }),
    });
    if (!response.ok) return finish('failed');
    const data = await response.json();
    const hook = data.incoming_webhook;
    if (data.ok !== true || typeof hook?.url !== 'string' || !slackWebhook.test(hook.url)) return finish('failed');
    const enhanced = pending.data.channels === true;
    if (enhanced && (typeof data.access_token !== 'string' || !data.access_token ||
        !/^T[A-Z0-9]{2,30}$/.test(data.team?.id || '') ||
        !channelScopes.every(scope => String(data.scope || '').split(',').includes(scope)))) return finish('failed');
    const saved = await db.setJSON('slack:' + org, {
      ...(enhanced ? { teamId: data.team.id } : {}),
      metadata: { webhook: hook.url, ...(enhanced ? { slack_bot_token: data.access_token } : {}) }, events: activeSlackEvents(events), team: String(data.team?.name || '').slice(0, 100),
      channel: String(hook.channel || '').slice(0, 100),
    }, version ? { onlyIfMatch: version } : { onlyIfNew: true });
    return finish(saved.modified ? 'connected' : 'failed');
  } catch { return finish('failed'); }
}

