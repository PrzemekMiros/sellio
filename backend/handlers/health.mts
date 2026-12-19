import { jobRPC } from '../lib/jobs.ts';

export default async () => {
  try {
    await jobRPC('job_health', {});
    return Response.json({ ok: true }, { headers: { 'cache-control': 'no-store' } });
  } catch { return Response.json({ ok: false }, { status: 503, headers: { 'cache-control': 'no-store' } }); }
};
