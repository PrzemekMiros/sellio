import type { Config } from '@netlify/functions';
import { createClient } from '@supabase/supabase-js';

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const clientConfig = { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } };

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
    const { data: members, error } = await admin.from('organization_members').select('user_id,role,created_at,profiles(full_name)').eq('organization_id', membership.organization_id).order('created_at');
    if (error) return json({ error: error.message }, 500);
    const { data: users } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    const byId = new Map(users.users.map(user => [user.id, user]));
    return json({ members: members.map(member => ({ ...member, email: byId.get(member.user_id)?.email ?? '', invited_at: byId.get(member.user_id)?.invited_at, last_sign_in_at: byId.get(member.user_id)?.last_sign_in_at })) });
  }
  if (request.method !== 'POST') return json({ error: 'Metoda niedozwolona.' }, 405);
  const input = await request.json().catch(() => ({})) as Record<string, unknown>;
  const email = String(input.email ?? '').trim().toLowerCase(); const fullName = String(input.full_name ?? '').trim(); const role = input.role === 'admin' ? 'admin' : 'member';
  if (!/^\S+@\S+\.\S+$/.test(email)) return json({ error: 'Podaj poprawny adres e-mail.' }, 400);
  if (fullName.length < 2 || fullName.length > 120) return json({ error: 'Imię i nazwisko musi mieć od 2 do 120 znaków.' }, 400);
  const redirectTo = `${new URL(request.url).origin}/logowanie?zaproszenie=1`;
  const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, { data: { full_name: fullName }, redirectTo });
  if (inviteError || !invited.user) return json({ error: inviteError?.message || 'Nie udało się wysłać zaproszenia.' }, 400);
  const { data: oldMemberships } = await admin.from('organization_members').select('organization_id').eq('user_id', invited.user.id);
  await admin.from('organization_members').delete().eq('user_id', invited.user.id);
  await admin.from('organization_members').insert({ organization_id: membership.organization_id, user_id: invited.user.id, role });
  for (const old of oldMemberships ?? []) if (old.organization_id !== membership.organization_id) {
    const { count } = await admin.from('organization_members').select('*', { count: 'exact', head: true }).eq('organization_id', old.organization_id);
    if (count === 0) await admin.from('organizations').delete().eq('id', old.organization_id);
  }
  return json({ ok: true, message: `Zaproszenie zostało wysłane na ${email}.` }, 201);
};

export const config: Config = { path: '/api/team' };
