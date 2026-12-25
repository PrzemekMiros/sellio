import test from 'node:test';
import assert from 'node:assert/strict';
import { polkurier } from '../backend/lib/polkurier.ts';

test('Polkurier handles HTTP 200 errors, tenant credentials, quotes and duplicate attempts', async t => {
  Object.assign(process.env, { SUPABASE_URL: 'https://db.example.invalid', SUPABASE_SECRET_KEY: 'test',
    SELLIO_INTEGRATION_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64') });
  const rows = new Map<string, unknown>();
  let created = 0;
  const ok = (response: object) => Response.json({ status: 'success', response });
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const target = new URL(url);
    const body = JSON.parse(String(init.body || '{}'));
    if (target.hostname === 'db.example.invalid') {
      if (target.pathname.endsWith('/write_app_record')) {
        if (body.p_only_if_new && rows.has(body.p_key)) return Response.json({ modified: false });
        rows.set(body.p_key, body.p_payload);
        return Response.json({ modified: true, etag: '1' });
      }
      const key = target.searchParams.get('record_key')!.slice(3);
      if (init.method === 'DELETE') rows.delete(key);
      return Response.json(rows.has(key) ? [{ payload: rows.get(key), version: '1' }] : []);
    }
    assert.equal(url, 'https://api-sandbox.polkurier.pl/');
    assert.equal(init.redirect, 'error');
    if (body.authorization.token !== 'secret-fixture') return Response.json({ status: 'error', error_code: 'ERROR_AUTH_DATA' });
    switch (body.apimethod) {
      case 'test_auth_api': return ok({ authorization: true });
      case 'get_orders': return ok({ totalrows: 1, result: [{ number: '1-1', label: ['A'], recipient: { phone: 'private' } }] });
      case 'get_label': return ok({ file: Buffer.from('%PDF-1.4').toString('base64') });
      case 'get_status': return ok({ status: 'Doręczona' });
      case 'available_carriers': return ok([{ servicecode: 'DPD', additional_data: {
        pickup: { nocourierorder: { available: true } }, shipmenttype: { box: { available: true } } } }]);
      case 'order_valuation_v2': return ok([{ servicecode: 'DPD', shipment: true, available: true, grossprice: 20 }]);
      case 'create_order':
        created++;
        assert.equal(body.data.pickup.nocourierorder, true);
        assert.equal(body.data.packs[0].type, 'ST');
        if (body.data.external_order_id === 'unknown') throw Error('timeout');
        return ok({ order_number: '1-1', price_gross: 20, is_paid: true });
      default: throw Error('unexpected operation');
    }
  });
  const call = (method: string, body?: object, org = 'a', role = 'owner') =>
    polkurier(new Request('https://example.invalid/', { method, body: JSON.stringify(body) }), org, role);
  const account = { login: '48219', sandbox: true };
  const connect = { ...account, token: 'secret-fixture' };
  assert.equal((await call('PUT', connect, 'a', 'member')).status, 403);
  assert.equal((await call('PUT', { ...connect, token: 'invalid' })).status, 400);
  assert.equal((await call('PUT', connect)).status, 200);
  assert.doesNotMatch(JSON.stringify([...rows]), /secret-fixture/);
  assert.doesNotMatch(await (await call('GET')).text(), /secret-fixture/);
  assert.equal((await (await call('GET', undefined, 'b')).json()).connected, false);
  const address = { person: 'Test', street: 'Test', housenumber: '1', city: 'Poznań',
    postcode: '60-001', phone: '123456789', email: 'test@example.invalid' };
  const data = { ...account, sender: address, recipient: address, description: 'Książki', weight: 5, length: 10, width: 10, height: 10 };
  const post = (values: object) => call('POST', { ...data, ...values });
  assert.equal((await post({ action: 'list', page: 1, sandbox: false })).status, 409);
  assert.doesNotMatch(await (await post({ action: 'list', page: 1 })).text(), /private/);
  assert.equal((await post({ action: 'quote', weight: -1 })).status, 400);
  assert.equal((await (await post({ action: 'quote' })).json()).prices[0].gross, 20);
  const order = { action: 'create', code: 'DPD', reference: 'one', confirm: true, gross: 20 };
  assert.equal((await post({ ...order, confirm: false })).status, 400);
  assert.equal((await post({ ...order, gross: 10 })).status, 400);
  assert.equal(created, 0);
  assert.deepEqual((await Promise.all([post(order), post(order)])).map(r => r.status).sort(), [200, 409]);
  assert.equal(created, 1);
  assert.equal((await post({ ...order, reference: 'unknown' })).status, 502);
  assert.equal((await post({ ...order, reference: 'unknown' })).status, 409);
  assert.equal(created, 2);
  assert.equal((await post({ action: 'label', number: '1-1' })).headers.get('content-type'), 'application/pdf');
  assert.equal((await (await post({ action: 'status', number: '1-1' })).json()).status, 'Doręczona');
  assert.equal((await (await call('DELETE')).json()).connected, false);
});
