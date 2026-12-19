-- Additive migration: preserve the existing organization/store cleanup and its locks.
-- Both triggers participate in the Auth DELETE transaction (including rollback).
create or replace function public.cleanup_deleted_account_marketplace() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin 
  delete from public.app_records r where
    (r.namespace in ('sellio-allegro', 'sellio-ebay') and (
      starts_with(r.record_key, 'order:' || old.id::text || ':')
      or r.record_key = 'sync:' || old.id::text
      or starts_with(r.record_key, 'sync:' || old.id::text || ':')
    ))
    or (r.namespace = 'sellio-connector' and (
      starts_with(r.record_key, 'allegro-offer-source:' || old.id::text || ':')
      or starts_with(r.record_key, 'allegro-pending:' || old.id::text || ':')
      or starts_with(r.record_key, 'user:' || old.id::text || ':')
    ))
    or (r.namespace = 'sellio-activity' and starts_with(r.record_key, 'user:' || old.id::text || ':'))
    or (r.namespace = 'sellio-mailboxes' and r.record_key = 'mailbox:' || old.id::text);
  return old;
end;
$$;
revoke all on function public.cleanup_deleted_account_marketplace() from public, anon, authenticated;
create trigger account_marketplace_cleanup_before_delete before delete on auth.users
  for each row execute function public.cleanup_deleted_account_marketplace();

-- Versioned readiness prevents a new server from deleting accounts on the old schema.
create function public.account_deletion_ready_v2() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select public.account_deletion_ready() and exists (
    select 1 from pg_catalog.pg_trigger where tgrelid = 'auth.users'::regclass
      and tgname = 'account_marketplace_cleanup_before_delete'
      and tgfoid = 'public.cleanup_deleted_account_marketplace()'::regprocedure
      and tgenabled in ('O', 'A')
  );
$$;
revoke all on function public.account_deletion_ready_v2() from public, anon, authenticated;
grant execute on function public.account_deletion_ready_v2() to service_role;
