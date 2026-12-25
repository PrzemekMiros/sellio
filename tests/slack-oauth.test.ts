import test from 'node:test';
import assert from 'node:assert/strict';
import { beginSlack, slackCallback } from '../backend/lib/slack-oauth.ts';
import { slackSettings, verifySlackChannels, sendRuleNotifications } from '../backend/lib/slack.ts';

test('Slack OAuth binds browser and company, checks roles and encrypts credentials and routes approved channel messages', async t => {
  Object.assign(process.env, {
    APP_ORIGIN: 'https://app.example.invalid', SUPABASE_URL: 'https://db.example.invalid', SUPABASE_SECRET_KEY: 'test',
    SLACK_CLIENT_ID: 'test-client', SLACK_CLIENT_SECRET: 'test-secret',
    SELLIO_INTEGRATION_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
  });
  const fixtures = new Map<string, { payload: unknown; version: number }>();
  const sent: string[] = [];
  const scope = 'incoming-webhook,channels:read,groups:read,chat:write,chat:write.public';
  let role = 'owner', exchanges = 0;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url === 'https://slack.com/api/oauth.v2.access') {
      exchanges++;
      assert.equal(init.redirect, 'error');
      assert.equal((init.body as URLSearchParams).get('code'), 'valid');
      return Response.json({ ok: true, team: { name: 'Test', id: 'T123' }, scope, access_token: 'test-token',
        incoming_webhook: { channel: '#orders', url: 'https://hooks.slack.com/services/TEST/TEST/fixture' } });
    }
    const target = new URL(url);
    if (target.hostname === 'slack.com') {
      assert.equal(new Headers(init.headers).get('authorization'), 'Bearer test-token');
      if (target.pathname === '/api/conversations.list') {
        return Response.json(target.searchParams.get('cursor') ? {
          ok: true, channels: [{ id: 'C222', name: 'magazyn', is_private: true, is_member: true }],
        } : {
          ok: true, channels: [{ id: 'C111', name: 'general' }, { id: 'C333', name: 'old', is_archived: true },
            { id: 'C444', name: 'secret', is_private: true, is_member: false }],
          response_metadata: { next_cursor: 'more' },
        });
      }
      assert.equal(target.pathname, '/api/chat.postMessage');
      sent.push(JSON.parse(String(init.body)).channel);
      return Response.json({ ok: true });
    }
    assert.equal(target.hostname, 'db.example.invalid');
    if (target.pathname.endsWith('/organization_members')) {
      assert.equal(target.searchParams.get('organization_id'), 'eq.company');
      assert.equal(target.searchParams.get('user_id'), 'eq.owner');
      return Response.json([{ role }]);
    }
    if (target.pathname.endsWith('/write_app_record')) {
      const row = JSON.parse(String(init.body)), version = fixtures.get(row.p_key)?.version || 0;
      if ((row.p_only_if_new && version) || (row.p_expected_version && row.p_expected_version !== version)) return Response.json({ modified: false });
      fixtures.set(row.p_key, { payload: row.p_payload, version: version + 1 });
      return Response.json({ modified: true });
    }
    const record = fixtures.get(target.searchParams.get('record_key')!.slice(3));
    return Response.json(record ? [record] : []);
  });
  const start = (channels = false) => new Request('https://app.example.invalid/start', { method: 'POST', body: JSON.stringify({ events: [], channels }) });
  assert.equal((await beginSlack(start(), 'company', 'owner', 'member')).status, 403);
  async function begin(channels = false) {
    const response = await beginSlack(start(channels), 'company', 'owner', 'owner');
    const url = new URL((await response.json()).url);
    assert.equal(url.searchParams.get('scope'), channels ? scope : 'incoming-webhook');
    assert.equal(url.searchParams.get('redirect_uri'), 'https://app.example.invalid/api/slack/callback');
    const cookie = response.headers.get('set-cookie')!.split(';')[0];
    const state = url.searchParams.get('state');
    return async (query = 'code=valid', browser = cookie) => {
      const result = await slackCallback(new Request('https://app.example.invalid/api/slack/callback?state=' + state + '&' + query, { headers: { cookie: browser } }));
      return new URL(result.headers.get('location')!).searchParams.get('slack');
    };
  }
  const callback = await begin();
  assert.equal(await callback('code=valid', ''), 'failed');
  assert.equal(await callback(), 'connected');
  assert.equal(await callback(), 'failed');
  assert.equal(await (await begin())('error=access_denied'), 'cancelled');
  role = 'member';
  assert.equal(await (await begin())(), 'failed');
  assert.equal(exchanges, 1);
  assert.doesNotMatch(JSON.stringify([...fixtures]), /hooks\.slack|test-token/);
  const status = await slackSettings(new Request('https://app.example.invalid/status'), 'company', 'owner');
  assert.deepEqual(await status.json(), { connected: true, events: [], oauthReady: true, canManage: true, team: 'Test', channel: '#orders' });

  role = 'owner';
  assert.equal(await (await begin(true))(), 'connected');
  const channels = new Request('https://app.example.invalid/status?channels=1');
  assert.equal((await slackSettings(channels, 'company', 'member')).status, 403);
  const a = { team: 'T123', id: 'C111', name: 'general' };
  const b = { team: 'T123', id: 'C222', name: 'magazyn' };
  assert.deepEqual(await (await slackSettings(channels, 'company', 'admin')).json(), { channels: [a, b] });
  assert.doesNotMatch(JSON.stringify([...fixtures]), /hooks\.slack|test-token/);
  await verifySlackChannels('company', [a, b]);
  await assert.rejects(verifySlackChannels('company', [{ ...a, id: 'C444' }]));
  const item = { rule: 'test', subject: 'Zamówienie 1' };
  await sendRuleNotifications('company', [a, b, a, { ...b, team: 'T999' }].map(channel => ({ channel, ...item })));
  assert.deepEqual(sent.sort(), ['C111', 'C222']);
});
