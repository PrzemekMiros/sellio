import { databaseRequest } from './database-store.ts';

export type Job = {
  id: string; organization_id: string; kind: string; status: string;
  payload: { accountId: string; sellerId: string }; lease_token: string;
  attempts: number; max_attempts: number; progress: number; retry_safe: boolean;
  next_attempt_at: string; created_at: string; updated_at: string;
  error_code: string | null; result: Record<string, unknown> | null;
  checkpoint: { offset?: number; snapshotDone?: boolean; imported?: number; sent?: boolean; offerId?: string;
    invalidParameters?: { id: string; name: string }[] };
};
export async function jobRPC<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const response = await databaseRequest(`rpc/${name}`, { method: 'POST', body: JSON.stringify(args) });
  // PostgREST returns 204 for void RPCs such as write_job_record.
  if (response.status === 204) return undefined as T;
  return response.json();
}
export function publicJob(job: Job) {
  const { id, kind, status, attempts, max_attempts, progress, next_attempt_at, created_at, updated_at, error_code, result, retry_safe } = job;
  return { id, kind, status, attempts, max_attempts, progress, next_attempt_at, created_at, updated_at, error_code, result,
    ...(kind.startsWith('allegro.offer.') && error_code?.startsWith('offer_invalid') && job.checkpoint?.invalidParameters?.length
      ? { invalidParameters: job.checkpoint.invalidParameters.map(({ id, name }) => ({ id, name })) } : {}),
    canRetry: status === 'failed' && retry_safe,
    canReconcile: status === 'unknown' && ['allegro.offer.publish', 'allegro.offer.sync'].includes(kind),
    needsOfferId: kind === 'allegro.offer.publish' && !job.checkpoint?.offerId };
}
export async function listJobs(userId: string, id?: string, organizationId?: string) {
  const members = await (await databaseRequest(`organization_members?${new URLSearchParams({ user_id: `eq.${userId}`, select: 'organization_id' })}`)).json() as { organization_id: string }[];
  if (!members.length || (organizationId && !members.some(row => row.organization_id === organizationId))) return [];
  const params = new URLSearchParams({ organization_id: organizationId ? `eq.${organizationId}` : `in.(${members.map(m => m.organization_id).join(',')})`, order: 'created_at.desc', limit: '100' });
  if (id) params.set('id', `eq.${id}`);
  const jobs = await (await databaseRequest(`jobs?${params}`)).json() as Job[];
  return jobs.map(publicJob);
}
export class JobLeaseLost extends Error {}
