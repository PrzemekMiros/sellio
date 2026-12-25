import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { jobRPC, type Job } from './lib/jobs.ts';
import { notifySlack } from './lib/slack.ts';
import { runJob } from './lib/job-runner.ts';

const concurrency = Number(process.env.WORKER_CONCURRENCY || 4);
if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 16) throw new Error('WORKER_CONCURRENCY must be 1..16');
let stopping = false;
let lastDatabaseSuccess = 0;
const active = new Set<Promise<void>>();
let metrics = {};
let probing = false;
async function probe() {
  if (probing) return;
  probing = true;
  try { metrics = await jobRPC('job_health', {}); lastDatabaseSuccess = Date.now(); }
  catch { /* /health fails after the last successful database probe expires. */ }
  finally { probing = false; }
}
const healthTimer = setInterval(() => { void probe(); }, 30_000);
await probe();
const server = createServer((req, res) => {
  const healthy = !stopping && Date.now() - lastDatabaseSuccess < 120_000;
  res.writeHead(req.url === '/health' ? healthy ? 200 : 503 : 404, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ ok: healthy, active: active.size, ...metrics }));
}).listen(Number(process.env.WORKER_HEALTH_PORT || 9091), '127.0.0.1');
const stop = () => { stopping = true; clearInterval(healthTimer); server.close(); };
process.on('SIGTERM', stop);
process.on('SIGINT', stop);

while (!stopping) {
  if (active.size >= concurrency) { await Promise.race(active); continue; }
  try {
    const jobs = await jobRPC<Job[]>('claim_job', { p_kinds: ['orders.allegro.import', 'allegro.offer.publish', 'allegro.offer.sync', 'catalog.sync'] });
    lastDatabaseSuccess = Date.now();
    if (jobs[0]) {
      const task = runJob(jobs[0]).then(() => notifySlack(jobs[0])).catch(() => {
        console.error(JSON.stringify({ operationId: jobs[0].id, event: 'worker_storage_error' }));
      }).finally(() => active.delete(task));
      active.add(task);
    } else await delay(1000);
  } catch {
    console.error(JSON.stringify({ event: 'worker_database_unavailable' }));
    await delay(5000);
  }
}
// SIGTERM stops intake; active jobs retain heartbeats until committed.
// SIGKILL is recovered through the persisted lease and idempotent writes.
await Promise.allSettled(active);
