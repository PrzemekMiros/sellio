import { test, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';

let authenticated = true;
let memberships: any[];
let count: number | null;
let ready: boolean;
let deletionError: any;
let deleted: string[];
let membershipError: any;
const query = () => {
  const chain: any = { select: (_: string, options?: any) => { chain.counting = Boolean(options?.count); return chain; }, eq: () => chain, neq: () => chain,
    then: (resolve: any) => resolve(chain.counting ? { count, error: null } : { data: memberships, error: membershipError }) };
  return chain;
};
mock.module('@supabase/supabase-js', { namedExports: { createClient: () => ({
  auth: { getUser: async () => ({ data: { user: authenticated ? { id: 'my-account', email: 'owner@example.com' } : null }, error: null }),
    admin: { deleteUser: async (id: string) => { deleted.push(id); return { error: deletionError }; } } },
  from: query, rpc: async () => ({ data: ready, error: null }),
}) } });
process.env.PUBLIC_SUPABASE_URL = 'https://test.supabase.co';
process.env.SUPABASE_SECRET_KEY = 'test-secret';
const { default: handler } = await import('../netlify/functions/account.mts');
beforeEach(() => { authenticated = true; memberships = [{ organization_id: 'my-org', role: 'owner' }]; count = 0; ready = true; deletionError = null; deleted = []; membershipError = null; });
const request = (method = 'DELETE', body: any = { confirmation: 'DELETE_MY_ACCOUNT', email: 'owner@example.com' }, headers: Record<string, string> = {}) => new Request('https://sellnexo.pl/api/account', { method, headers: { authorization: 'Bearer session', ...headers }, ...(method === 'DELETE' ? { body: JSON.stringify(body) } : {}) });
test('only the authenticated account is deleted, never a supplied target', async () => {
  assert.equal((await handler(request('DELETE', { confirmation: 'DELETE_MY_ACCOUNT', email: 'owner@example.com', user_id: 'someone-else' }))).status, 200);
  assert.deepEqual(deleted, ['my-account']);
});
test('GET only verifies eligibility', async () => { assert.equal((await handler(request('GET'))).status, 200); assert.deepEqual(deleted, []); });
test('rejects missing session, expired session and foreign origin', async () => {
  assert.equal((await handler(request('DELETE', {}, { authorization: '' }))).status, 401);
  authenticated = false; assert.equal((await handler(request())).status, 401);
  authenticated = true; assert.equal((await handler(request('DELETE', {}, { origin: 'https://other.example' }))).status, 403);
  assert.deepEqual(deleted, []);
});
test('rejects admins, multiple memberships and remaining teammates', async () => {
  memberships[0].role = 'admin'; assert.equal((await handler(request())).status, 403);
  memberships[0].role = 'owner'; memberships.push({ organization_id: 'other', role: 'member' }); assert.equal((await handler(request())).status, 403);
  memberships.pop(); count = 1; assert.equal((await handler(request())).status, 409); assert.deepEqual(deleted, []);
});
test('fails closed without cleanup migration or a reliable membership check', async () => {
  ready = false; assert.equal((await handler(request())).status, 503);
  ready = true; membershipError = { message: 'unavailable' }; assert.equal((await handler(request())).status, 503);
  membershipError = null; count = null; assert.equal((await handler(request())).status, 503); assert.deepEqual(deleted, []);
});
test('requires explicit matching confirmation', async () => {
  for (const body of [null, {}, { confirmation: 'DELETE_MY_ACCOUNT', email: 'other@example.com' }]) assert.equal((await handler(request('DELETE', body))).status, 422);
  assert.deepEqual(deleted, []);
});
test('does not retry or report success after an upstream failure', async () => {
  deletionError = { message: 'timeout' }; const response = await handler(request()); assert.equal(response.status, 503); assert.equal(deleted.length, 1); assert.equal((await response.json()).deleted, undefined);
});
