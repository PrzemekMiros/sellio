begin;
-- Account deletion and cleanup run in the same Auth DELETE transaction.
-- No access to this maintenance function from browser roles.
create or replace function public.cleanup_deleted_account() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  owned_ids uuid[];
  store_ids text[];
begin
  -- Lock parent rows before checking members; concurrent FK inserts must wait.
  perform 1 from public.organizations o where o.id in (
    select organization_id from public.organization_members where user_id = old.id and role = 'owner'
  ) order by o.id for update;
  select coalesce(array_agg(organization_id), '{}'::uuid[]) into owned_ids
    from public.organization_members where user_id = old.id and role = 'owner';
  if exists (select 1 from public.organization_members where organization_id = any(owned_ids) and user_id <> old.id) then
    raise exception 'Remove other organization members before deleting the owner';
  end if;

  -- Legacy store IDs may be referenced by another organization: never delete those records.
  select coalesce(array_agg(distinct s.external_id), '{}'::text[]) into store_ids
    from public.stores s where s.organization_id = any(owned_ids) and s.external_id is not null
    and not exists (select 1 from public.stores other where other.external_id = s.external_id and not (other.organization_id = any(owned_ids)));

  delete from public.app_records r where
    (r.namespace in ('sellio-allegro', 'sellio-ebay') and
      (starts_with(r.record_key, 'exception:' || old.id::text || ':') or r.record_key = 'account:' || old.id::text or (starts_with(r.record_key, 'state:') and r.payload->>'userId' = old.id::text)))
    or (r.namespace = 'sellio-ai' and (r.record_key in ('settings:' || old.id::text, 'responder:' || old.id::text) or exists (
      select 1 from unnest(owned_ids) oid where r.record_key in ('settings:' || oid::text, 'responder:' || oid::text))))
    or (r.namespace = 'sellio-connector' and (
      starts_with(r.record_key, 'packing:allegro:' || old.id::text || ':')
      or starts_with(r.record_key, 'allegro-template:' || old.id::text || ':')
      or starts_with(r.record_key, 'allegro-draft:' || old.id::text || ':')
      or starts_with(r.record_key, 'allegro-publication:' || old.id::text || ':')
      or exists (select 1 from unnest(store_ids) sid where
        r.record_key = 'packing:store:' || sid
        or starts_with(r.record_key, 'order:' || sid || ':')
        or r.record_key = 'store:' || sid
        or starts_with(r.record_key, 'product:' || sid || ':')
        or starts_with(r.record_key, 'product-override:' || sid || ':')
        or (starts_with(r.record_key, 'event:') and r.payload->>'store_id' = sid)
        or (split_part(r.record_key, ':', 1) in ('allegro-draft','allegro-publication') and split_part(r.record_key, ':', 3) = sid)
      )
    ));
  delete from public.organizations where id = any(owned_ids);
  -- Profiles and remaining memberships are removed by their auth.users foreign keys.
  return old;
end;
$$;
revoke all on function public.cleanup_deleted_account() from public, anon, authenticated;

create function public.account_deletion_ready_v3() returns boolean
language sql stable security definer set search_path=public,pg_temp as $$ select account_deletion_ready_v2(); $$;
revoke all on function public.account_deletion_ready_v3() from public,anon,authenticated;
grant execute on function public.account_deletion_ready_v3() to service_role;
-- Report legacy leftovers for review; do not infer ownership and delete historical data.
create function public.audit_orphan_records() returns table(kind text, records bigint)
language sql stable security invoker set search_path=public as $$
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
      and not exists(select 1 from auth.users u where u.id::text=split_part(r.record_key,':',3));
$$;
revoke all on function public.audit_orphan_records() from public,anon,authenticated;
grant execute on function public.audit_orphan_records() to service_role;
commit;
