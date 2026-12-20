begin;
-- The service role cannot read auth.users directly on hosted Supabase.
-- This parameterless function exposes aggregate counts only, never user rows.
alter function public.audit_orphan_records() security definer;
alter function public.audit_orphan_records() set search_path = public, pg_temp;
revoke all on function public.audit_orphan_records() from public, anon, authenticated;
grant execute on function public.audit_orphan_records() to service_role;
notify pgrst, 'reload schema';
commit;
