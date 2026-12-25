import { authenticatedFetch, isLocalPreview } from './auth';
import { activeSlackEvents, type SlackEvent, type SlackStatus } from './slack-events';
const storageKey = 'sellnexo-demo-slack-v1';
export type Values = { events: SlackEvent[]; webhook?: string; channel?: string };

export async function slackRequest(method = 'GET', values?: Values): Promise<SlackStatus> {
  if (isLocalPreview()) {
    if (method === 'PUT') localStorage.setItem(storageKey, JSON.stringify({ events: values?.events, channel: values?.channel }));
    if (method === 'DELETE') localStorage.removeItem(storageKey);
    const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
    const events = activeSlackEvents(Array.isArray(saved) ? saved : saved?.events);
    return { connected: !!saved, canManage: true, events, channel: saved?.channel || '#sprzedaż', team: 'Demo' };
  }
  const response = await authenticatedFetch('/v1/admin/integrations/slack', {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values),
    signal: AbortSignal.timeout(20000),
  });
  const result = await response.json();
  if (!response.ok || !Array.isArray(result?.events)) throw Error(result?.error || 'Nie udało się odczytać konfiguracji Slacka.');
  return result;
}

