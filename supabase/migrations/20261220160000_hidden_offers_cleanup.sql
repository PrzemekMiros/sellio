begin;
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
      or starts_with(r.record_key, 'allegro-hidden-ended:' || old.id::text || ':')
      or starts_with(r.record_key, 'user:' || old.id::text || ':')
    ))
    or (r.namespace = 'sellio-activity' and starts_with(r.record_key, 'user:' || old.id::text || ':'))
    or (r.namespace = 'sellio-mailboxes' and r.record_key = 'mailbox:' || old.id::text);
  return old;
end;
$$;
revoke all on function public.cleanup_deleted_account_marketplace() from public, anon, authenticated;

-- A backend using hidden offers must fail closed on databases lacking their cleanup.
create function public.account_deletion_ready_v4() returns boolean
language sql stable security definer set search_path=public,pg_temp as $$
  select public.account_deletion_ready_v3();
$$;
revoke all on function public.account_deletion_ready_v4() from public,anon,authenticated;
grant execute on function public.account_deletion_ready_v4() to service_role;
create or replace function public.audit_orphan_records() returns table(kind text, records bigint)
language sql stable security definer set search_path=public,pg_temp as $$
  select 'ai_owner_missing',count(*) from app_records r
    where r.namespace='sellio-ai' and split_part(r.record_key,':',1) in ('responder','settings')
      and not exists(select 1 from auth.users u where u.id::text=split_part(r.record_key,':',2))
      and not exists(select 1 from organizations o where o.id::text=split_part(r.record_key,':',2))
  union all
  select 'packing_store_missing',count(*) from app_records r
    where r.namespace='sellio-connector' and starts_with(r.record_key,'packing:store:')
      and not exists(select 1 from stores s where s.external_id=substring(r.record_key from 15))
  union all
  select 'packing_account_missing',count(*) from app_records r
    where r.namespace='sellio-connector' and starts_with(r.record_key,'packing:allegro:')
      and not exists(select 1 from auth.users u where u.id::text=split_part(r.record_key,':',3))
  union all
  select 'order_store_missing',count(*) from app_records r
    where r.namespace='sellio-connector' and starts_with(r.record_key,'order:')
      and not exists(select 1 from stores s where s.external_id=split_part(r.record_key,':',2))
  union all
  select 'event_store_missing',count(*) from app_records r
    where r.namespace='sellio-connector' and starts_with(r.record_key,'event:')
      and not exists(select 1 from stores s where s.external_id=r.payload->>'store_id')
  union all
  select 'hidden_offer_account_missing',count(*) from app_records r
    where r.namespace='sellio-connector' and starts_with(r.record_key,'allegro-hidden-ended:')
      and not exists(select 1 from auth.users u where u.id::text=split_part(r.record_key,':',2));
$$;
revoke all on function public.audit_orphan_records() from public,anon,authenticated;
grant execute on function public.audit_orphan_records() to service_role;

commit;
