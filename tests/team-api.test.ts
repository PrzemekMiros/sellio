import { test, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';

type MockUser = { id: string; email: string; email_confirmed_at?: string | null; invited_at?: string | null; last_sign_in_at?: string | null; user_metadata?: Record<string, unknown> };
const users = new Map<string, MockUser>();
const memberships: Array<{ organization_id: string; user_id: string; role: string; created_at: string }> = [];
const profiles = new Map<string, { id: string; full_name: string | null }>();
const organizations = new Set<string>();
const calls: string[] = [];
let currentAuthUserId = 'admin-1';

function createQueryBuilder(table: string) {
  const filters: Array<(row: Record<string, any>) => boolean> = [];
  let selectedColumns = '';
  let headOnly = false;
  let countMode = false;
  let action: 'select' | 'delete' | 'insert' | 'upsert' | 'update' = 'select';
  let payload: any = null;

  const exec = async (): Promise<{ data: any; error: any; count?: number }> => {
    calls.push(`${action}:${table}:${selectedColumns}`);
    if (table === 'organization_members') {
      if (selectedColumns.includes('profiles(')) {
        return { data: null, error: { message: "Could not find a relationship between 'organization_members' and 'profiles' in the schema cache" } };
      }
      if (action === 'delete') {
        for (let i = memberships.length - 1; i >= 0; i--) {
          if (filters.every(fn => fn(memberships[i]))) memberships.splice(i, 1);
        }
        return { data: null, error: null };
      }
      if (action === 'insert') {
        const items = Array.isArray(payload) ? payload : [payload];
        for (const item of items) memberships.push({ created_at: '2026-11-29T21:00:00Z', ...item });
        return { data: items, error: null };
      }
      if (action === 'update') {
        for (const row of memberships) if (filters.every(fn => fn(row))) Object.assign(row, payload);
        return { data: null, error: null };
      }
      const matched = memberships.filter(row => filters.every(fn => fn(row)));
      return { data: headOnly ? null : matched, error: null, ...(countMode ? { count: matched.length } : {}) };
    }
    if (table === 'profiles') {
      if (action === 'delete') {
        for (const [id, row] of profiles) if (filters.every(fn => fn(row))) profiles.delete(id);
        return { data: null, error: null };
      }
      if (action === 'upsert') {
        const items = Array.isArray(payload) ? payload : [payload];
        for (const item of items) profiles.set(item.id, { id: item.id, full_name: item.full_name ?? null });
        return { data: items, error: null };
      }
      const matched = [...profiles.values()].filter(row => filters.every(fn => fn(row)));
      return { data: matched, error: null };
    }
    if (table === 'organizations' && action === 'delete') {
      for (const orgId of [...organizations]) {
        if (filters.every(fn => fn({ id: orgId }))) organizations.delete(orgId);
      }
      return { data: null, error: null };
    }
    return { data: [], error: null };
  };

  const builder: any = {
    select(columns = '*', opts?: { count?: string; head?: boolean }) {
      selectedColumns = columns;
      countMode = opts?.count === 'exact';
      headOnly = Boolean(opts?.head);
      return builder;
    },
    delete() { action = 'delete'; return builder; },
    update(value: unknown) { action = 'update'; payload = value; return builder; },
    insert(value: unknown) { action = 'insert'; payload = value; return exec(); },
    upsert(value: unknown) { action = 'upsert'; payload = value; return exec(); },
    eq(col: string, val: unknown) { filters.push(row => row[col] === val); return builder; },
    in(col: string, vals: unknown[]) { filters.push(row => vals.includes(row[col])); return builder; },
    order() { return builder; },
    limit() { return builder; },
    async maybeSingle() {
      const res = await exec();
      return { data: Array.isArray(res.data) ? res.data[0] ?? null : res.data, error: res.error };
    },
    then(resolve: (value: any) => unknown, reject?: (reason: any) => unknown) {
      return exec().then(resolve, reject);
    },
  };
  return builder;
}

mock.module('@supabase/supabase-js', {
  namedExports: {
    createClient: () => ({
      from: (table: string) => createQueryBuilder(table),
      auth: {
        async getUser(token?: string) {
          if (!token) return { data: { user: null }, error: { message: 'missing token' } };
          const user = users.get(currentAuthUserId);
          return user ? { data: { user }, error: null } : { data: { user: null }, error: { message: 'invalid' } };
        },
        async resetPasswordForEmail(email: string, options?: { redirectTo?: string }) {
          calls.push(`resetPasswordForEmail:${email}:${options?.redirectTo ?? ''}`);
          return { data: {}, error: null };
        },
        admin: {
          async listUsers() {
            return { data: { users: [...users.values()], aud: 'authenticated' }, error: null };
          },
          async inviteUserByEmail(email: string, options?: { data?: Record<string, unknown>; redirectTo?: string }) {
            calls.push(`inviteUserByEmail:${email}:${options?.redirectTo ?? ''}`);
            const existing = [...users.values()].find(u => u.email === email);
            if (existing) {
              return { data: { user: null }, error: { code: 'email_exists', status: 422, message: 'A user with this email address has already been registered' } };
            }
            const id = `user-${users.size + 1}`;
            const user: MockUser = { id, email, invited_at: '2026-11-29T21:10:00Z', email_confirmed_at: null, last_sign_in_at: null, user_metadata: options?.data ?? {} };
            users.set(id, user);
            const soloOrg = `solo-${id}`;
            organizations.add(soloOrg);
            memberships.push({ organization_id: soloOrg, user_id: id, role: 'owner', created_at: '2026-11-29T21:10:00Z' });
            return { data: { user }, error: null };
          },
          async deleteUser(id: string) {
            calls.push(`deleteUser:${id}`);
            users.delete(id);
            profiles.delete(id);
            for (let i = memberships.length - 1; i >= 0; i--) {
              if (memberships[i].user_id === id) memberships.splice(i, 1);
            }
            return { data: { user: null }, error: null };
          },
          async updateUserById(id: string, attrs: { user_metadata?: Record<string, unknown> }) {
            calls.push(`updateUserById:${id}`);
            const user = users.get(id);
            if (user && attrs.user_metadata) user.user_metadata = attrs.user_metadata;
            return { data: { user }, error: null };
          },
        },
      },
    }),
  },
});

process.env.PUBLIC_SUPABASE_URL = 'https://database.example.com';
process.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'pub-key';
process.env.SUPABASE_SECRET_KEY = 'secret-key';

const { default: handler } = await import('../backend/handlers/team.mts');

beforeEach(() => {
  users.clear();
  memberships.length = 0;
  profiles.clear();
  organizations.clear();
  calls.length = 0;
  currentAuthUserId = 'admin-1';
  organizations.add('org-1');
  users.set('admin-1', { id: 'admin-1', email: 'owner@example.com', email_confirmed_at: '2026-11-29T10:00:00Z', last_sign_in_at: '2026-11-29T10:00:00Z' });
  profiles.set('admin-1', { id: 'admin-1', full_name: 'Jan Właściciel' });
  memberships.push({ organization_id: 'org-1', user_id: 'admin-1', role: 'owner', created_at: '2026-11-29T10:00:00Z' });
});

const teamReq = (method = 'GET', body?: unknown) => new Request('https://sellnexo.pl/api/team', {
  method,
  headers: { Authorization: 'Bearer token', 'Content-Type': 'application/json' },
  ...(body ? { body: JSON.stringify(body) } : {}),
});

function addTeamUser(id: string, role: string, confirmed = true) {
  users.set(id, { id, email: `${id}@example.com`, email_confirmed_at: confirmed ? '2026-11-29T10:00:00Z' : null });
  profiles.set(id, { id, full_name: 'Test User' });
  memberships.push({ organization_id: 'org-1', user_id: id, role, created_at: '2026-11-29T20:00:00Z' });
}

test('administrator can manage members but not another admin, owner or self', async () => {
  addTeamUser('actor-admin', 'admin');
  addTeamUser('other-admin', 'admin');
  addTeamUser('regular-member', 'member');
  currentAuthUserId = 'actor-admin';
  const data = await (await handler(teamReq())).json();
  assert.deepEqual(Object.fromEntries(data.members.map((member: any) => [member.user_id, member.canManage])), {
    'admin-1': false, 'actor-admin': false, 'other-admin': false, 'regular-member': true,
  });
  calls.length = 0;
  for (const method of ['PATCH', 'DELETE']) {
    const response = await handler(teamReq(method, { user_id: 'other-admin', role: 'member' }));
    assert.equal(response.status, 403);
    assert.match((await response.json()).error, /właściciel/);
  }
  assert.equal(users.has('other-admin'), true);
  assert.equal(memberships.find(member => member.user_id === 'other-admin')?.role, 'admin');
  assert.equal(calls.some(call => /^(delete|update|insert|upsert|deleteUser):/.test(call)), false);
  assert.equal((await handler(teamReq('DELETE', { user_id: 'regular-member' }))).status, 200);
  assert.equal(users.has('regular-member'), false);
});

for (const confirmed of [false, true]) {
  test(`administrator cannot modify or recreate another admin via an invitation (confirmed=${confirmed})`, async () => {
    addTeamUser('actor-admin', 'admin');
    addTeamUser('other-admin', 'admin', confirmed);
    currentAuthUserId = 'actor-admin';
    const response = await handler(teamReq('POST', { email: 'other-admin@example.com', full_name: 'New Name', role: 'member' }));
    assert.equal(response.status, 403);
    assert.equal(users.has('other-admin'), true);
    assert.equal(memberships.find(member => member.user_id === 'other-admin')?.role, 'admin');
    assert.equal(profiles.get('other-admin')?.full_name, 'Test User');
    assert.equal(calls.some(call => /^(delete|update|insert|upsert|deleteUser|updateUserById|resetPasswordForEmail):/.test(call)), false);
  });
}

test('owner can still change and remove another administrator', async () => {
  addTeamUser('other-admin', 'admin');
  const data = await (await handler(teamReq())).json();
  assert.equal(data.members.find((member: any) => member.user_id === 'other-admin').canManage, true);
  assert.equal((await handler(teamReq('PATCH', { user_id: 'other-admin', role: 'member' }))).status, 200);
  assert.equal((await handler(teamReq('PATCH', { user_id: 'other-admin', role: 'admin' }))).status, 200);
  assert.equal((await handler(teamReq('DELETE', { user_id: 'other-admin' }))).status, 200);
  assert.equal(users.has('other-admin'), false);
});

test('GET /api/team queries profiles separately without schema-cache join and merges member names', async () => {
  users.set('member-1', { id: 'member-1', email: 'anna@example.com', invited_at: '2026-11-29T20:00:00Z', last_sign_in_at: null });
  profiles.set('member-1', { id: 'member-1', full_name: 'Anna Nowak' });
  memberships.push({ organization_id: 'org-1', user_id: 'member-1', role: 'member', created_at: '2026-11-29T20:00:00Z' });

  const response = await handler(teamReq('GET'));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.members.length, 2);
  assert.deepEqual(data.members[0].profiles, { full_name: 'Jan Właściciel' });
  assert.deepEqual(data.members[1].profiles, { full_name: 'Anna Nowak' });
  assert.equal(data.members[1].email, 'anna@example.com');
  assert.equal(calls.some(c => c.includes('profiles(')), false);
});

test('POST /api/team invites a new user, assigns org, upserts profile, and removes solo org', async () => {
  const response = await handler(teamReq('POST', { email: 'marek@example.com', full_name: 'Marek Kowalski', role: 'admin' }));
  assert.equal(response.status, 201);
  const data = await response.json();
  assert.match(data.message, /marek@example\.com/);
  assert.equal(organizations.size, 1);
  const invitedMembership = memberships.find(m => m.user_id !== 'admin-1');
  assert.equal(invitedMembership?.organization_id, 'org-1');
  assert.equal(invitedMembership?.role, 'admin');
  assert.equal(profiles.get(invitedMembership!.user_id)?.full_name, 'Marek Kowalski');
});

test('POST /api/team resends invite for unconfirmed member and recovery link for confirmed member of same org', async () => {
  users.set('pending-1', { id: 'pending-1', email: 'pending@example.com', email_confirmed_at: null, last_sign_in_at: null });
  memberships.push({ organization_id: 'org-1', user_id: 'pending-1', role: 'member', created_at: '2026-11-29T20:00:00Z' });

  const resendUnconfirmed = await handler(teamReq('POST', { email: 'pending@example.com', full_name: 'Pending User', role: 'member' }));
  assert.equal(resendUnconfirmed.status, 201);
  assert.ok(calls.includes('deleteUser:pending-1'));

  const recreated = [...users.values()].find(u => u.email === 'pending@example.com')!;
  recreated.email_confirmed_at = '2026-11-29T21:15:00Z';
  const resendConfirmed = await handler(teamReq('POST', { email: 'pending@example.com', full_name: 'Pending User', role: 'admin' }));
  assert.equal(resendConfirmed.status, 200);
  assert.ok(calls.some(c => c.startsWith('resetPasswordForEmail:pending@example.com:https://sellnexo.pl/logowanie?zaproszenie=1')));
});

test('POST /api/team refuses to steal a user belonging to a different organization', async () => {
  organizations.add('org-other');
  users.set('other-1', { id: 'other-1', email: 'other@example.com', email_confirmed_at: '2026-11-29T12:00:00Z' });
  memberships.push({ organization_id: 'org-other', user_id: 'other-1', role: 'owner', created_at: '2026-11-29T12:00:00Z' });

  const response = await handler(teamReq('POST', { email: 'other@example.com', full_name: 'Other Owner', role: 'member' }));
  assert.equal(response.status, 409);
});

test('PATCH /api/team changes a member role but protects owner and current user', async () => {
  users.set('member-1', { id: 'member-1', email: 'member@example.com' });
  memberships.push({ organization_id: 'org-1', user_id: 'member-1', role: 'member', created_at: '2026-11-29T20:00:00Z' });
  const changed = await handler(teamReq('PATCH', { user_id: 'member-1', role: 'admin' }));
  assert.equal(changed.status, 200);
  assert.equal(memberships.find(item => item.user_id === 'member-1')?.role, 'admin');
  assert.equal((await handler(teamReq('PATCH', { user_id: 'admin-1', role: 'member' }))).status, 409);
  memberships.find(item => item.user_id === 'member-1')!.role = 'member';
  currentAuthUserId = 'member-1';
  assert.equal((await handler(teamReq('PATCH', { user_id: 'admin-1', role: 'member' }))).status, 403);
});

test('DELETE /api/team removes a member account and protects the owner', async () => {
  users.set('member-1', { id: 'member-1', email: 'member@example.com' });
  profiles.set('member-1', { id: 'member-1', full_name: 'Member User' });
  memberships.push({ organization_id: 'org-1', user_id: 'member-1', role: 'member', created_at: '2026-11-29T20:00:00Z' });
  const removed = await handler(teamReq('DELETE', { user_id: 'member-1' }));
  assert.equal(removed.status, 200);
  assert.equal(users.has('member-1'), false); assert.equal(profiles.has('member-1'), false);
  assert.equal(memberships.some(item => item.user_id === 'member-1'), false);
  assert.equal((await handler(teamReq('DELETE', { user_id: 'admin-1' }))).status, 409);
});
