import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import activity from './handlers/activity-maintenance.mts';
import allegro from './handlers/allegro-maintenance.mts';
import { jobRPC } from './lib/jobs.ts';

// One replica. Run on startup to catch up after downtime; never overlap executions.
const tasks = [
  { name: 'activity', interval: 60 * 60_000, run: activity, next: 0, success: 0 },
  { name: 'allegro', interval: 6 * 60 * 60_000, run: allegro, next: 0, success: 0 },
  { name: 'operation-inputs', interval: 24 * 60 * 60_000, run: () => jobRPC('prune_operation_inputs', {}), next: 0, success: 0 },
];
let stopping = false;
const server = createServer((_req, res) => {
  const ok = !stopping && tasks.every(task => task.success && Date.now() - task.success < task.interval * 2);
  res.writeHead(ok ? 200 : 503, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ ok }));
}).listen(9092, '127.0.0.1');
const abort = new AbortController();
const stop = () => { stopping = true; abort.abort(); server.close(); };
process.once('SIGTERM', stop); process.once('SIGINT', stop);
while (!stopping) {
  for (const task of tasks) {
    if (stopping || Date.now() < task.next) continue;
    try {
      await task.run(); task.success = Date.now(); task.next = Date.now() + task.interval;
      console.info(JSON.stringify({ event: 'maintenance_completed', task: task.name }));
    } catch {
      task.next = Date.now() + 60_000;
      console.error(JSON.stringify({ event: 'maintenance_failed', task: task.name }));
    }
  }
  await delay(1000, undefined, { signal: abort.signal }).catch(() => {});
}
