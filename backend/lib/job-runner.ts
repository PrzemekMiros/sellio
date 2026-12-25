import { AllegroOAuth, AllegroError } from './allegro-oauth.ts';
import { importAllegroOrders } from './allegro-orders.ts';
import { JobLeaseLost, jobRPC, type Job } from './jobs.ts';
import { runOperation } from './operation-jobs.ts';
import type {SourceOrder} from '../../src/lib/order-office.ts';

export function failurePolicy(error: unknown, job: Pick<Job, 'retry_safe' | 'attempts'>) {
  if (!job.retry_safe) return { status: 'unknown', code: 'provider_result_unknown', delay: 0 };
  const status = error instanceof AllegroError ? (error.upstreamStatus || error.status) : 0;
  const terminal = [400, 401, 403, 404, 409, 422].includes(status);
  const retryAfter = error instanceof AllegroError ? error.retryAfter : undefined;
  return { status: terminal ? 'failed' : 'retry_wait', code: terminal ? 'integration_requires_attention' : status === 429 ? 'rate_limited' : 'temporary_failure',
    delay: Math.max(retryAfter || 0, Math.min(3600, 5 * 2 ** Math.min(job.attempts, 10)) + Math.floor(Math.random() * 5)) };
}

export async function runJob(job: Job) {
  let leaseLost = false;
  let heartbeat: Promise<void> | undefined;
  const timer = setInterval(() => {
    if (heartbeat) return;
    heartbeat = jobRPC<boolean>('touch_job', { p_id: job.id, p_token: job.lease_token })
      .then(ok => { if (!ok) leaseLost = true; }).catch(() => { leaseLost = true; }).finally(() => { heartbeat = undefined; });
  }, 20_000);
  const guard = () => { if (leaseLost) throw new JobLeaseLost('Job lease lost'); };
  try {
    if (['allegro.offer.publish', 'allegro.offer.sync', 'catalog.sync'].includes(job.kind)) {
      await runOperation(job, guard);
      return;
    }
    if (job.kind !== 'orders.allegro.import') throw new Error('Unsupported job');
    const pending = new Map<string,SourceOrder>();
    async function flush(){
      if(!pending.size)return;
      try{
        const {automateOrders}=await import('./order-automation.ts');
        await automateOrders(job.organization_id,'allegro',String(job.payload.sellerId),[...pending.values()]);
      }catch{ console.warn('Order automation failed after Allegro import'); }
      pending.clear();
    }
    function collect(key:string,value:unknown){
      const row=value as SourceOrder;
      if(key.startsWith('order:')&&row?.id)pending.set(String(row.id),row);
    }
    const result = await importAllegroOrders(new AllegroOAuth(), job.payload.accountId, {
      sellerId: job.payload.sellerId, strict: true, guard: async () => { guard(); await jobRPC('operation_job_guard', { p_id: job.id, p_token: job.lease_token }); },
      checkpoint: job.checkpoint,
      commitEvent: async records => {
        guard(); await jobRPC('commit_order_event', { p_id: job.id, p_token: job.lease_token, p_records: records });
        for(const [key,value] of Object.entries(records))collect(key,value);
        if(pending.size>=50)await flush();
      },
      saveCheckpoint: async checkpoint => {
        await flush();
        guard();
        if (!await jobRPC('checkpoint_job', { p_id: job.id, p_token: job.lease_token, p_checkpoint: checkpoint })) throw new JobLeaseLost();
      },
      write: async (key, payload) => {
        guard();
        await jobRPC('write_job_record', { p_id: job.id, p_token: job.lease_token, p_key: key, p_payload: payload });
        collect(key,payload);
        if(pending.size>=50)await flush();
      },
    }).finally(flush);
    guard();
    if ('pending' in result && result.pending) {
      await jobRPC('finish_job', { p_id: job.id, p_token: job.lease_token, p_status: 'retry_wait', p_delay: 0 });
      return;
    }
    const finished = await jobRPC('finish_job', { p_id: job.id, p_token: job.lease_token, p_status: 'succeeded',
      p_result: { imported: result.imported, events: result.events } });
    if (finished) console.log(JSON.stringify({ operationId: job.id, event: 'job_finished' }));
  } catch (error) {
    if (!leaseLost && !(error instanceof JobLeaseLost)) {
      const policy = failurePolicy(error, job);
      await jobRPC('finish_job', { p_id: job.id, p_token: job.lease_token, p_status: policy.status, p_error: policy.code, p_delay: policy.delay });
      console.log(JSON.stringify({ operationId: job.id, event: policy.status, code: policy.code }));
    }
  } finally {
    clearInterval(timer);
    await heartbeat;
  }
}
