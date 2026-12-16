import type { Config } from '@netlify/functions';
import { createClient } from '@supabase/supabase-js';

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const options = { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } };

export default async (request: Request) => {
  if (!['GET', 'DELETE'].includes(request.method)) return json({ error: 'Metoda niedozwolona.' }, 405);
  const token = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: 'Zaloguj się ponownie.' }, 401);
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return json({ error: 'Niedozwolone źródło żądania.' }, 403);
  const url = process.env.PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '';
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !key) return json({ error: 'Usuwanie kont nie jest jeszcze skonfigurowane.' }, 503);
  try {
    const admin = createClient(url, key, options);
    const { data: auth, error: authError } = await admin.auth.getUser(token);
    if (authError || !auth.user) return json({ error: 'Sesja wygasła. Zaloguj się ponownie.' }, 401);
    const { data: memberships, error: membershipError } = await admin.from('organization_members').select('organization_id,role').eq('user_id', auth.user.id);
    if (membershipError) return json({ error: 'Nie udało się sprawdzić uprawnień konta.' }, 503);
    if (memberships?.length !== 1 || memberships[0].role !== 'owner') return json({ error: 'Ta operacja jest dostępna dla konta głównego jednej firmy.' }, 403);
    const organizationId = memberships[0].organization_id;
    const { count, error: countError } = await admin.from('organization_members').select('user_id', { count: 'exact', head: true }).eq('organization_id', organizationId).neq('user_id', auth.user.id);
    if (countError || count === null) return json({ error: 'Nie udało się sprawdzić członków firmy.' }, 503);
    if (count > 0) return json({ error: 'Przed usunięciem konta głównego usuń pozostałych użytkowników w sekcji Użytkownicy.', members: count }, 409);
    // Fail closed until the atomic cleanup trigger is installed and enabled.
    const { data: ready, error: readinessError } = await admin.rpc('account_deletion_ready_v2');
    if (readinessError || ready !== true) return json({ error: 'Usuwanie kont wymaga aktualizacji bazy danych. Skontaktuj się z administratorem.' }, 503);
    if (request.method === 'GET') return json({ canDelete: true, email: auth.user.email });
    const raw = await request.text();
    if (raw.length > 2000) return json({ error: 'Nieprawidłowe potwierdzenie.' }, 400);
    let input: Record<string, unknown>;
    try { input = JSON.parse(raw); } catch { return json({ error: 'Nieprawidłowe potwierdzenie.' }, 400); }
    if (!input || input.confirmation !== 'DELETE_MY_ACCOUNT' || typeof input.email !== 'string' || !auth.user.email || input.email.trim().toLowerCase() !== auth.user.email.toLowerCase()) return json({ error: 'Wpisz adres e-mail swojego konta i potwierdź usunięcie.' }, 422);
    // Never accept a target user ID from the browser, and never retry this write.
    const { error } = await admin.auth.admin.deleteUser(auth.user.id, false);
    if (error) return json({ error: 'Nie udało się potwierdzić usunięcia konta. Odśwież stronę i sprawdź stan konta; nie ponawiamy operacji automatycznie.' }, 503);
    return json({ deleted: true });
  } catch {
    return json({ error: 'Nie udało się potwierdzić wyniku operacji. Odśwież stronę, aby sprawdzić stan konta.' }, 503);
  }
};

export const config: Config = { path: '/api/account' };
