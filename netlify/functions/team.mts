import type { Config } from '@netlify/functions';
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const clientConfig = { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } };

async function listAllUsers(admin: SupabaseClient) {
  const users: User[] = [];
  const perPage = 1000;
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error(error.message);
    const batch = data?.users ?? [];
    users.push(...batch);
    if (batch.length < perPage) return users;
  }
}

async function assignOrganization(admin: SupabaseClient, userId: string, fullName: string, organizationId: string, role: 'admin' | 'member') {
  const { data: oldMemberships, error: oldError } = await admin.from('organization_members').select('organization_id,role').eq('user_id', userId);
  if (oldError) throw new Error(oldError.message);
  const currentOwner = (oldMemberships ?? []).some(item => item.organization_id === organizationId && item.role === 'owner');
  const nextRole = currentOwner ? 'owner' : role;
  const { error: deleteError } = await admin.from('organization_members').delete().eq('user_id', userId);
  if (deleteError) throw new Error(deleteError.message);
  const { error: insertError } = await admin.from('organization_members').insert({ organization_id: organizationId, user_id: userId, role: nextRole });
  if (insertError) throw new Error(insertError.message);
  const { error: profileError } = await admin.from('profiles').upsert({ id: userId, full_name: fullName });
  if (profileError) throw new Error(profileError.message);
  for (const old of oldMemberships ?? []) {
    if (old.organization_id === organizationId) continue;
    const { count } = await admin.from('organization_members').select('*', { count: 'exact', head: true }).eq('organization_id', old.organization_id);
    if (count === 0) await admin.from('organizations').delete().eq('id', old.organization_id);
  }
}

function isExistingUserError(error: { code?: string; status?: number; message?: string } | null) {
  if (!error) return false;
  return error.code === 'email_exists' || error.status === 422 || /already.*registered|already exists/i.test(error.message ?? '');
}

export default async (request: Request) => {
  const url = (process.env.PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? '').replace(/\/$/, '');
  const publicKey = process.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY ?? '';
  const secretKey = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  if (!url || !publicKey || !secretKey) return json({ error: 'Brakuje konfiguracji SUPABASE_SECRET_KEY dla zarządzania użytkownikami.' }, 503);
  const publicClient = createClient(url, publicKey, clientConfig);
  const admin = createClient(url, secretKey, clientConfig);
  const { data: auth, error: authError } = await publicClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: 'Sesja wygasła. Zaloguj się ponownie.' }, 401);
  const { data: membership } = await admin.from('organization_members').select('organization_id,role').eq('user_id', auth.user.id).in('role', ['owner', 'admin']).limit(1).maybeSingle();
  if (!membership) return json({ error: 'Tylko administrator firmy może zarządzać użytkownikami.' }, 403);

  if (request.method === 'GET') {
    const { data: members, error } = await admin.from('organization_members').select('user_id,role,created_at').eq('organization_id', membership.organization_id).order('created_at');
    if (error) return json({ error: error.message }, 500);
    const rows = members ?? [];
    const userIds = rows.map(member => member.user_id);
    const { data: profiles, error: profilesError } = userIds.length
      ? await admin.from('profiles').select('id,full_name').in('id', userIds)
      : { data: [], error: null };
    if (profilesError) return json({ error: profilesError.message }, 500);
    const profileById = new Map((profiles ?? []).map(profile => [profile.id, profile.full_name]));
    let users: User[];
    try { users = await listAllUsers(admin); } catch (err) { return json({ error: err instanceof Error ? err.message : 'Nie udało się pobrać użytkowników.' }, 500); }
    const byId = new Map(users.map(user => [user.id, user]));
    return json({
      members: rows.map(member => {
        const authUser = byId.get(member.user_id);
        const fullName = profileById.get(member.user_id) ?? (typeof authUser?.user_metadata?.full_name === 'string' ? authUser.user_metadata.full_name : null);
        return {
          ...member,
          profiles: fullName ? { full_name: fullName } : null,
          email: authUser?.email ?? '',
          invited_at: authUser?.invited_at ?? null,
          last_sign_in_at: authUser?.last_sign_in_at ?? null,
        };
      }),
    });
  }
  if (request.method !== 'POST') return json({ error: 'Metoda niedozwolona.' }, 405);
  const input = await request.json().catch(() => ({})) as Record<string, unknown>;
  const email = String(input.email ?? '').trim().toLowerCase();
  const fullName = String(input.full_name ?? '').trim();
  const role = input.role === 'admin' ? 'admin' : 'member';
  if (!/^\S+@\S+\.\S+$/.test(email)) return json({ error: 'Podaj poprawny adres e-mail.' }, 400);
  if (fullName.length < 2 || fullName.length > 120) return json({ error: 'Imię i nazwisko musi mieć od 2 do 120 znaków.' }, 400);
  const redirectTo = `${new URL(request.url).origin}/logowanie?zaproszenie=1`;
  let { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, { data: { full_name: fullName }, redirectTo });

  if (inviteError && isExistingUserError(inviteError)) {
    let existing: User | undefined;
    try { existing = (await listAllUsers(admin)).find(user => user.email?.toLowerCase() === email); }
    catch (err) { return json({ error: err instanceof Error ? err.message : 'Nie udało się sprawdzić konta użytkownika.' }, 500); }
    if (!existing) return json({ error: inviteError.message }, 400);
    const { data: sameOrg } = await admin.from('organization_members').select('role').eq('organization_id', membership.organization_id).eq('user_id', existing.id).maybeSingle();
    if (!sameOrg) return json({ error: 'Użytkownik z tym adresem e-mail ma już konto w Sellio.' }, 409);

    if (!existing.email_confirmed_at) {
      const { error: deleteUserError } = await admin.auth.admin.deleteUser(existing.id);
      if (deleteUserError) return json({ error: deleteUserError.message }, 500);
      ({ data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, { data: { full_name: fullName }, redirectTo }));
    } else {
      try {
        await admin.auth.admin.updateUserById(existing.id, { user_metadata: { ...(existing.user_metadata ?? {}), full_name: fullName } });
        await assignOrganization(admin, existing.id, fullName, membership.organization_id, role);
        const { error: resetError } = await publicClient.auth.resetPasswordForEmail(email, { redirectTo });
        if (resetError) return json({ error: resetError.message }, 400);
        return json({ ok: true, message: `Ponownie wysłano link do ustawienia hasła na ${email}.` }, 200);
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Nie udało się ponowić zaproszenia.' }, 500);
      }
    }
  }

  if (inviteError || !invited.user) return json({ error: inviteError?.message || 'Nie udało się wysłać zaproszenia.' }, 400);
  try {
    await assignOrganization(admin, invited.user.id, fullName, membership.organization_id, role);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Zaproszono użytkownika, ale nie udało się przypisać go do firmy.' }, 500);
  }
  return json({ ok: true, message: `Zaproszenie zostało wysłane na ${email}.` }, 201);
};

export const config: Config = { path: '/api/team' };
