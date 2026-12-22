begin;
-- Company credentials survive member removal and are removed only with the company.
create or replace function public.cleanup_organization_ai_settings() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  delete from public.app_records where namespace='sellio-ai'
    and record_key in ('settings:organization:' || old.id::text, 'responder:organization:' || old.id::text);
  return old;
end;
$$;
revoke all on function public.cleanup_organization_ai_settings() from public,anon,authenticated;
create trigger cleanup_organization_ai_settings before delete on public.organizations
for each row execute function public.cleanup_organization_ai_settings();
create or replace function public.audit_orphan_records() returns table(kind text, records bigint)
language sql stable security definer set search_path=public,pg_temp as $$
  select 'ai_owner_missing',count(*) from app_records r
    where r.namespace='sellio-ai' and split_part(r.record_key,':',1) in ('responder','settings')
      and not exists(select 1 from auth.users u where u.id::text=split_part(r.record_key,':',2))
      and not exists(select 1 from organizations o where o.id::text=case when split_part(r.record_key,':',2)='organization' then split_part(r.record_key,':',3) else split_part(r.record_key,':',2) end)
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
