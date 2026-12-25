import { slackReady } from './slack-oauth.ts';
import { getStore } from './app-store.ts';
import { databaseRequest } from './database-store.ts';
import type { Job } from './jobs.ts';
import { activeSlackEvents, slackEvents, slackWebhook, slackTestText, type SlackEvent, type SlackChannel, type SlackDispatch } from '../../src/lib/slack-events.ts';

type Connection = { teamId?: string; team?: string; channel?: string; metadata: { webhook: string; slack_bot_token?: string }; events: SlackEvent[] };
const key = (org: string) => 'slack:' + org;
const storage = () => getStore('sellio-connector');

async function deliver(webhook: string, text: string) {
  if (!slackWebhook.test(webhook)) throw Error('Invalid Slack configuration');
  const response = await fetch(webhook, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(6000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, unfurl_links: false, unfurl_media: false }),
  });
  if (!response.ok || (await response.text()).trim() !== 'ok') throw Error('Slack delivery failed');
}

export async function slackSettings(request: Request, org: string, role: string) {
  const canManage = ['admin', 'owner'].includes(role);
  const error = (message: string, status = 400) => Response.json({ error: message }, { status });
  const result = (connection?: Connection | null) => Response.json({
    connected: !!connection, events: activeSlackEvents(connection?.events), canManage, oauthReady: slackReady(),
    ...(connection?.metadata.slack_bot_token ? { channelAccess: true } : {}),
    team: connection?.team, channel: connection?.channel,
  }, { headers: { 'Cache-Control': 'no-store' } });
  if (request.method !== 'GET' && !canManage) return error('Tylko administrator lub właściciel może zmienić integrację.', 403);
  try {
    const db = storage();
    if (request.method === 'DELETE') {
      await db.delete(key(org));
      return result();
    }
    const current: Connection | null = await db.get(key(org), { type: 'json' });
    if (request.method === 'GET' && new URL(request.url).searchParams.has('channels')) {
      if (!canManage) return error('Brak uprawnień.', 403);
      if (!current?.metadata.slack_bot_token) return error('W integracjach włącz wybór kanałów Slack.', 409);
      try { return Response.json({ channels: await listChannels(current) }, { headers: { 'Cache-Control': 'no-store' } }); }
      catch { return error('Nie udało się pobrać kanałów. Sprawdź uprawnienia Slacka.', 502); }
    }
    if (request.method === 'GET') return result(current);
    if (request.method === 'POST') {
      if (!current) return error('Najpierw zapisz integrację.');
      try { await deliver(current.metadata.webhook, slackTestText); }
      catch { return error('Nie potwierdzono wysyłki. Sprawdź kanał i zapisany webhook.', 502); }
      return result(current);
    }
    if (request.method !== 'PUT') return error('Niedozwolona metoda.', 405);
    const input = await request.json().catch(() => null);
    const webhook = input?.webhook || current?.metadata.webhook;
    if (typeof webhook !== 'string' || webhook.length > 512 || !slackWebhook.test(webhook)) return error('Podaj poprawny adres Incoming Webhook Slacka.');
    if (!Array.isArray(input?.events) || !input.events.every((e: unknown) => typeof e === 'string' && Object.hasOwn(slackEvents, e))) return error('Wybierz zdarzenia z listy.');
    const events = [...new Set<SlackEvent>(input.events)];
    const connection = !input.webhook && current ? { ...current, events } : { metadata: { webhook }, events };
    const saved = await db.setJSON(key(org), connection);
    if (!saved.modified) return error('Nie zapisano zmian. Odśwież ustawienia.', 409);
    return result(connection);
  } catch { return error('Nie udało się odczytać lub zapisać ustawień Slacka. Sprawdź konfigurację serwera.', 503); }
}

const operations: Record<string, string> = {
  'orders.allegro.import': 'Import zamówień Allegro',
  'allegro.offer.publish': 'Publikacja oferty Allegro',
  'allegro.offer.sync': 'Synchronizacja oferty Allegro',
  'catalog.sync': 'Synchronizacja katalogu',
};

export async function notifySlack(job: Job) {
  try {
    const operation = operations[job.kind];
    if (!operation) return;
    const config: Connection | null = await storage().get(key(job.organization_id), { type: 'json' });
    if (!config) return;
    const events = activeSlackEvents(config.events);
    const onSuccess = job.kind === 'catalog.sync' && events.includes('catalog');
    const onError = events.includes('attention');
    if (!onSuccess && !onError) return;
    // Read the committed state, including retries promoted to terminal failures by the database.
    const params = new URLSearchParams({ id: 'eq.' + job.id, organization_id: 'eq.' + job.organization_id,
      attempts: 'eq.' + job.attempts, select: 'status', limit: '1' });
    const [row] = await (await databaseRequest('jobs?' + params)).json() as { status: string }[];
    if (!row || !['succeeded', 'failed', 'unknown'].includes(row.status)) return;
    if (row.status === 'succeeded' ? !onSuccess : !onError) return;
    const status = row.status === 'succeeded' ? 'Zakończono' : row.status === 'failed' ? 'Błąd' : 'Wymaga weryfikacji';
    await deliver(config.metadata.webhook, `Sellnexo · ${status} · ${operation}\nZadanie ${job.id}\nhttps://app.sellnexo.pl/admin/zadania`);
  } catch {
    // The operation has already finished. Do not retry it or log URLs from fetch errors.
    console.warn(JSON.stringify({ operationId: job.id, event: 'slack_notification_failed' }));
  }
}

async function listChannels(connection: Connection): Promise<SlackChannel[]> {
  const channels = new Map<string, SlackChannel>();
  const signal = AbortSignal.timeout(12000);
  let cursor = '';
  do {
    const query = new URLSearchParams({ types: 'public_channel,private_channel', exclude_archived: 'true', limit: '200', cursor });
    const response = await fetch('https://slack.com/api/conversations.list?' + query, {
      headers: { Authorization: 'Bearer ' + connection.metadata.slack_bot_token }, signal, redirect: 'error',
    });
    if (!response.ok) throw Error();
    const data = await response.json();
    if (!data.ok || !Array.isArray(data.channels)) throw Error();
    for (const c of data.channels) {
      if (!c.is_archived && (!c.is_private || c.is_member) && !c.is_im && !c.is_mpim && c.name)
        channels.set(c.id, { id: c.id, name: c.name, team: connection.teamId! });
    }
    cursor = data.response_metadata?.next_cursor || '';
  } while (cursor);
  return [...channels.values()].sort((a, b) => a.name.localeCompare(b.name, 'pl'));
}

// Recheck only new/changed destinations. A revoked token must not block unrelated edits.
export async function verifySlackChannels(org: string, destinations: SlackChannel[]) {
  if (!destinations.length) return;
  const connection: Connection | null = await storage().get(key(org), { type: 'json' });
  if (!connection?.metadata.slack_bot_token) throw Error('Włącz wybór kanałów w integracji Slack.');
  const available = await listChannels(connection).catch(() => { throw Error('Nie udało się potwierdzić kanału Slack.'); });
  if (!destinations.every(d => available.some(c => c.team === d.team && c.id === d.id && c.name === d.name)))
    throw Error('Kanał Slack jest niedostępny. Wybierz kanał ponownie.');
}

// Called only after the optimistic write succeeds. Never retry a committed business operation.
export async function sendRuleNotifications(org: string, pending: SlackDispatch[]) {
  if (!pending.length) return;
  try {
    const connection: Connection | null = await storage().get(key(org), { type: 'json' });
    if (!connection?.metadata.slack_bot_token) throw Error();
    const groups = new Map<string, string[]>();
    for (const { channel, rule, subject } of pending) {
      if (channel.team !== connection.teamId) {
        console.warn('slack_rule_workspace_changed');
        continue;
      }
      const lines = groups.get(channel.id) ?? [];
      lines.push((rule + ' · ' + subject).replace(/[\r\n]/g, ' '));
      groups.set(channel.id, lines);
    }
    const signal = AbortSignal.timeout(6000);
    await Promise.all([...groups].map(async ([channel, lines]) => {
      try {
        const summary = lines.join('\n');
        const text = 'Sellnexo · ' + (summary.length > 2900 ? lines.length + ' zdarzeń\n' + summary.slice(0, 2850) + '…' : summary);
        const response = await fetch('https://slack.com/api/chat.postMessage', {
          method: 'POST', redirect: 'error', signal,
          headers: { Authorization: 'Bearer ' + connection.metadata.slack_bot_token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ channel, text, mrkdwn: false, parse: 'none', unfurl_links: false, unfurl_media: false,
            blocks: [{ type: 'section', text: { type: 'plain_text', text } }] }),
        });
        if (!response.ok || !(await response.json()).ok) throw Error();
      } catch { console.warn('slack_rule_delivery_failed'); }
    }));
  } catch { console.warn('slack_rule_connection_unavailable'); }
}

