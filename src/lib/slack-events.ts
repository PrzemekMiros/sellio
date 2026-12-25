export const slackEvents = {
  attention: 'Błędy i zadania do weryfikacji',
  orders: 'Import zamówień Allegro',
  offers: 'Publikacja i synchronizacja ofert Allegro',
  catalog: 'Synchronizacja katalogu',
};
export type SlackEvent = keyof typeof slackEvents;
export type SlackStatus = { connected: boolean; canManage: boolean; events: SlackEvent[] };
export const slackTestText = 'Sellnexo · Powiadomienie testowe. Połączenie ze Slackiem działa.';
export const slackWebhook = /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/;

