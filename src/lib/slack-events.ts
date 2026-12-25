export const slackEvents = {
  attention: 'Błędy i zadania do weryfikacji',
  catalog: 'Synchronizacja katalogu',
};
export type SlackEvent = keyof typeof slackEvents;
export function activeSlackEvents(events: unknown): SlackEvent[] {
  return Array.isArray(events) ? events.filter((event): event is SlackEvent =>
    typeof event === 'string' && Object.hasOwn(slackEvents, event)) : [];
}

export type SlackChannel = { team: string; id: string; name: string };
export type SlackDispatch = { channel: SlackChannel; rule: string; subject: string };

export function parseSlackChannel(value?: SlackChannel): SlackChannel | undefined {
  if (value === undefined) return;
  if (!value || typeof value.team !== 'string' || !/^T[A-Z0-9]{2,30}$/.test(value.team) ||
      typeof value.id !== 'string' || !/^[CG][A-Z0-9]{2,30}$/.test(value.id) ||
      typeof value.name !== 'string' || !/^[^\s<>#]{1,100}$/u.test(value.name))
    throw Error('Wybierz prawidłowy kanał Slack.');
  return { team: value.team, id: value.id, name: value.name };
}

export type SlackStatus = { channelAccess?: boolean; oauthReady?: boolean; team?: string; channel?: string; connected: boolean; canManage: boolean; events: SlackEvent[] };
export const slackTestText = 'Sellnexo · Powiadomienie testowe. Połączenie ze Slackiem działa.';
export const slackWebhook = /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/;

