import { slackReady } from './slack-oauth.ts';
import { getStore } from './app-store.ts';
import { databaseRequest } from './database-store.ts';
import type { Job } from './jobs.ts';
import { activeSlackEvents, slackEvents, slackWebhook, slackTestText, type SlackEvent } from '../../src/lib/slack-events.ts';

type Connection = { team?: string; channel?: string; metadata: { webhook: string }; events: SlackEvent[] };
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
    const connection = { metadata: { webhook }, events, ...(input.webhook ? {} : { team: current?.team, channel: current?.channel }) };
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

