import { databaseRequest } from './database-store.ts';

export const ACTIVITY_RETENTION_DAYS = 7;
export const activityCutoff = (now = Date.now()) => new Date(now - ACTIVITY_RETENTION_DAYS * 86400_000).toISOString();

function activityQuery(userId?: string) {
  const query = new URLSearchParams({ namespace: 'eq.sellio-activity' });
  if (userId !== undefined) {
    if (!/^[a-zA-Z0-9-]+$/.test(userId)) throw new Error('Invalid activity owner');
    query.set('record_key', `like.user:${userId}:event:*`);
  }
  return query;
}

/** Only this namespace is subject to the seven-day policy, never orders or catalog data. */
export async function pruneActivity(userId?: string, now = Date.now()) {
  const query = activityQuery(userId);
  query.set('created_at', `lt.${activityCutoff(now)}`);
  await databaseRequest(`app_records?${query}`, { method: 'DELETE' });
}

export async function readActivity(userId: string, limit: number, offset: number, now = Date.now()) {
  const query = activityQuery(userId);
  query.set('created_at', `gte.${activityCutoff(now)}`);
  query.set('select', 'payload');
  query.set('order', 'created_at.desc,record_key.desc');
  query.set('limit', String(limit));
  query.set('offset', String(offset));
  const response = await databaseRequest(`app_records?${query}`);
  const rows = await response.json() as Array<{ payload: unknown }>;
  if (!Array.isArray(rows)) throw new Error('Invalid activity response');
  // An extra empty page also handles a database row cap smaller than the requested limit.
  return { events: rows.map(row => row.payload), nextOffset: rows.length ? offset + rows.length : null, retentionDays: ACTIVITY_RETENTION_DAYS };
}
