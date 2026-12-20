begin;
create or replace function public.operation_job_guard(p_id uuid,p_token uuid) returns public.jobs
language plpgsql security invoker set search_path=public as $$
declare j jobs;
begin
  select * into j from jobs where id=p_id for update;
  if j.id is null or j.status<>'running' or j.lease_token is distinct from p_token or j.lease_until<=clock_timestamp() then raise exception 'job_lease_lost'; end if;
  if not exists(select 1 from organization_members where organization_id=j.organization_id and user_id=j.requested_by and role in ('owner','admin'))
    or not exists(select 1 from organization_members where organization_id=j.organization_id and user_id=(j.payload->>'accountId')::uuid)
    then raise exception 'job_access_revoked'; end if;
  if j.kind='catalog.sync' and not exists(select 1 from job_inputs i join stores s on s.external_id=i.input->>'storeId' where i.job_id=j.id and s.organization_id=j.organization_id) then raise exception 'store_access_revoked'; end if;
  return j;
end $$;


drop policy if exists "members can manage stores" on public.stores;
create policy "members can read stores" on public.stores for select using(public.is_organization_member(organization_id));
create policy "admins can insert stores" on public.stores for insert with check(public.is_organization_admin(organization_id));
create policy "admins can update stores" on public.stores for update using(public.is_organization_admin(organization_id)) with check(public.is_organization_admin(organization_id));
create policy "owners can remove stores" on public.stores for delete using(exists(select 1 from organization_members where organization_id=stores.organization_id and user_id=auth.uid() and role='owner'));
-- Existing private inputs are not a credential archive. Active legacy imports must be resubmitted.
update job_inputs set input=input-'catalogToken' where input ? 'catalogToken';
create or replace function public.enqueue_order_import(p_user uuid, p_account uuid, p_seller text, p_operation text)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare org uuid; job public.jobs;
begin
  -- Resolve one shared organization, never trust an organization supplied by a browser.
  select a.organization_id into org from organization_members a
    join organization_members b on b.organization_id = a.organization_id
    where a.user_id = p_user and b.user_id = p_account
    order by a.organization_id limit 1;
  if org is null or not exists(select 1 from organization_members where organization_id=org and user_id=p_user and role in ('owner','admin')) then raise exception 'job_access_denied'; end if;
  if (select count(*) from organization_members where user_id=p_account)<>1 or (select count(*) from organization_members where user_id=p_user)<>1 then raise exception 'ambiguous_organization'; end if;
  if p_seller is null or p_seller !~ '^[a-zA-Z0-9_-]{1,100}$' then raise exception 'invalid_seller'; end if;
  perform pg_advisory_xact_lock(hashtextextended('jobs:enqueue:' || p_account::text, 0));
  select * into job from jobs where organization_id = org and operation_key = p_operation;
  if found then
    if job.integration_key <> 'allegro:' || p_account || ':' || p_seller or job.kind <> 'orders.allegro.import' then
      raise exception 'idempotency_key_conflict';
    end if;
    return to_jsonb(job);
  end if;
  select * into job from jobs where integration_key = 'allegro:' || p_account || ':' || p_seller
    and kind = 'orders.allegro.import' and status in ('queued','running','retry_wait','unknown');
  if found then
    if job.organization_id <> org then raise exception 'job_access_denied'; end if;
    return to_jsonb(job);
  end if;
  insert into jobs(organization_id, requested_by, kind, integration_key, operation_key, payload, retry_safe)
    values(org, p_user, 'orders.allegro.import', 'allegro:' || p_account || ':' || p_seller, p_operation,
      jsonb_build_object('accountId', p_account, 'sellerId', p_seller), true) returning * into job;
  return to_jsonb(job);
end $$;


commit;
