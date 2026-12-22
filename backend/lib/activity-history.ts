export const ACTIVITY_RETENTION_DAYS = 7;
export const activityCutoff = (now = Date.now()) => new Date(now - ACTIVITY_RETENTION_DAYS * 86400_000).toISOString();

type ActivityEvent = { id: string; created_at: string; module: string; type: string; status: string; action: string; details?: string; user_email?: string };

function activityConfig() {
  const base = (process.env.PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? '').replace(/\/$/, '');
  const key = process.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY ?? '';
  if (!base || !key) throw new Error('Brakuje publicznej konfiguracji Supabase.');
  return { base, key };
}

function activityHeaders(request?: Request, includeContentType = false) {
  const { key } = activityConfig();
  const headers = new Headers({ apikey: key });
  const authorization = request?.headers.get('authorization');
  if (authorization) headers.set('Authorization', authorization);
  if (includeContentType) headers.set('Content-Type', 'application/json');
  return headers;
}

async function activityRequest(path: string, request?: Request, init: RequestInit = {}) {
  const { base } = activityConfig();
  const headers = activityHeaders(request, Boolean(init.body));
  for (const [name, value] of new Headers(init.headers)) headers.set(name, value);
  const response = await fetch(`${base}/rest/v1/activity_events${path}`, {
    ...init, headers, redirect: 'error', signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Historia Supabase: HTTP ${response.status}.`);
  return response;
}

/** RLS limits authenticated cleanup to the current user; maintenance may remove only expired rows. */
export async function pruneActivity(request?: Request, now = Date.now()) {
  const query = new URLSearchParams({ created_at: `lt.${activityCutoff(now)}` });
  await activityRequest(`?${query}`, request, { method: 'DELETE' });
}

export async function readActivity(request: Request, organizationId: string, limit: number, offset: number, now = Date.now()) {
  // Cleanup is maintenance work. A denied/temporarily unavailable DELETE must
  // not prevent the user from reading the still-available history.
  try { await pruneActivity(request, now); } catch { /* read below remains authoritative */ }
  const query = new URLSearchParams({ organization_id: `eq.${organizationId}`, select: 'user_id,event_id,created_at,module,type,status,action,details,user_email', created_at: `gte.${activityCutoff(now)}`, order: 'created_at.desc,event_id.desc,user_id.desc', limit: String(limit), offset: String(offset) });
  const response = await activityRequest(`?${query}`, request);
  const rows = await response.json() as Array<ActivityEvent & { event_id: string; user_id: string }>;
  if (!Array.isArray(rows)) throw new Error('Invalid activity response');
  return { events: rows.map(({ event_id, user_id, ...event }) => ({ ...event, id: `${user_id}:${event_id}` })), nextOffset: rows.length ? offset + rows.length : null, retentionDays: ACTIVITY_RETENTION_DAYS };
}

export async function writeActivity(request: Request, userId: string, organizationId: string, event: ActivityEvent) {
  await activityRequest('', request, {
    method: 'POST', headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ user_id: userId, organization_id: organizationId, event_id: event.id, created_at: event.created_at, module: event.module, type: event.type, status: event.status, action: event.action, ...(event.details ? { details: event.details } : {}), ...(event.user_email ? { user_email: event.user_email } : {}) }),
  });
}

export async function deleteUserActivity(request: Request, userId: string, organizationId: string) {
  const query = new URLSearchParams({ user_id: `eq.${userId}`, organization_id: `eq.${organizationId}` });
  await activityRequest(`?${query}`, request, { method: 'DELETE' });
}
