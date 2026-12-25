import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slackSettings, notifySlack } from '../backend/lib/slack.ts';
import type { Job } from '../backend/lib/jobs.ts';

test('Slack integration isolates tenants, protects secrets and only sends selected terminal events', async t => {
  process.env.SUPABASE_URL = 'https://db.example.invalid';
  process.env.SUPABASE_SECRET_KEY = 'test';
  process.env.SELLIO_INTEGRATION_ENCRYPTION_KEY = Buffer.alloc(32, 1).toString('base64');
  delete process.env.SLACK_CLIENT_ID;
  const records = new Map<string, { events: string[] }>();
  const webhook = 'https://hooks.slack.com/services/TEST/TEST/fixture';
  const sent: string[] = [];
  let status = 'succeeded';
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url === webhook) {
      assert.equal(init.redirect, 'error');
      sent.push(String(init.body));
      return new Response('ok');
    }
    const target = new URL(url);
    assert.equal(target.hostname, 'db.example.invalid');
    if (target.pathname.endsWith('/write_app_record')) {
      const row = JSON.parse(String(init.body));
      assert.ok(!JSON.stringify(row).includes(webhook));
      records.set(row.p_key, row.p_payload);
      return Response.json({ modified: true });
    }
    if (target.pathname.endsWith('/jobs')) return Response.json([{ status }]);
    const key = target.searchParams.get('record_key')!.slice(3);
    if (init.method === 'DELETE') records.delete(key);
    return Response.json(records.has(key) ? [{ payload: records.get(key) }] : []);
  });
  const call = (method: string, body?: unknown, role = 'owner', org = 'a') =>
    slackSettings(new Request('https://example.invalid/', { method, body: JSON.stringify(body) }), org, role);
  const values = { webhook, events: ['catalog', 'attention'] };
  assert.equal((await call('PUT', values, 'member')).status, 403);
  assert.equal((await call('PUT', { ...values, webhook: webhook.replace('slack.com', 'slack.com.example.invalid') })).status, 400);
  assert.equal((await call('PUT', { ...values, events: ['orders', 'offers'] })).status, 400);
  assert.equal((await call('PUT', values)).status, 200);
  assert.deepEqual(await (await call('GET')).json(), { connected: true, events: values.events, canManage: true, oauthReady: false });
  assert.equal((await (await call('GET', undefined, 'owner', 'b')).json()).connected, false);
  assert.equal((await call('POST', undefined, 'member')).status, 403);
  assert.equal(sent.length, 0);
  assert.equal((await call('POST')).status, 200);
  const job = { id: 'job-1', organization_id: 'a', attempts: 1, kind: 'orders.allegro.import', payload: { accountId: 'private' } } as Job;
  const record = [...records.values()][0];
  record.events.push('orders', 'offers');
  assert.deepEqual((await (await call('GET')).json()).events, values.events);
  await notifySlack(job);
  await notifySlack({ ...job, kind: 'allegro.offer.publish' });
  await notifySlack({ ...job, kind: 'allegro.offer.sync' });
  await notifySlack({ ...job, kind: 'catalog.sync' });
  status = 'retry_wait';
  await notifySlack(job);
  status = 'failed';
  await notifySlack(job);
  assert.equal(sent.length, 3);
  assert.ok(sent[1].includes('Synchronizacja katalogu'));
  assert.ok(sent[2].includes('Błąd'));
  assert.ok(!sent.join('').includes('private'));
  assert.equal((await call('PUT', { events: [] })).status, 200);
  assert.equal((await (await call('GET')).json()).connected, true);
  await notifySlack(job);
  assert.equal(sent.length, 3);
  assert.equal((await call('DELETE')).status, 200);
  await notifySlack(job);
  assert.equal(sent.length, 3);
});
