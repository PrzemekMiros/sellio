-- Inputs can contain catalog credentials. Never expose them through jobs/RLS.
begin;
create table public.job_inputs (
  job_id uuid primary key references public.jobs(id) on delete cascade,
  input jsonb not null
);
alter table public.job_inputs enable row level security;
revoke all on public.job_inputs from public, anon, authenticated;
grant all on public.job_inputs to service_role;

create function public.enqueue_operation(p_user uuid, p_owner uuid, p_kind text, p_target text,
  p_operation text, p_input jsonb, p_seller text default '') returns jsonb
language plpgsql security invoker set search_path=public as $$
declare org uuid; j jobs; existing jsonb;
begin
  if p_kind not in ('allegro.offer.publish','allegro.offer.sync','catalog.sync') then raise exception 'invalid_kind'; end if;
  if length(p_target) not between 1 and 200 then raise exception 'invalid_target'; end if;
  select a.organization_id into org from organization_members a join organization_members b using(organization_id)
    where a.user_id=p_user and b.user_id=p_owner order by a.organization_id limit 1;
  if org is null then raise exception 'job_access_denied'; end if;
  perform pg_advisory_xact_lock(hashtextextended('operation:'||p_owner||':'||p_target,0));
  select * into j from jobs where organization_id=org and operation_key=p_operation;
  if found then
    if j.kind<>p_kind or j.integration_key<>(p_owner||':'||p_target) then raise exception 'idempotency_key_conflict'; end if;
    return to_jsonb(j);
  end if;
  select * into j from jobs where integration_key=p_owner||':'||p_target and kind=p_kind
    and status in ('queued','running','retry_wait','unknown');
  if found then
    if j.organization_id<>org then raise exception 'job_access_denied'; end if;
    return to_jsonb(j);
  end if;
  if p_kind='allegro.offer.publish' then
    select payload into existing from app_records where namespace='sellio-connector' and record_key=p_input->>'publicationKey' for update;
    if existing is distinct from nullif(coalesce(p_input->'expectedPublication',p_input->'previousPublication'),'null'::jsonb) then raise exception 'publication_changed'; end if;
    if existing->>'state'='submitting' and existing ? 'jobId' then
      -- A corrected draft supersedes only a definitively rejected, unsent job.
      -- Disable retry of the old snapshot to prevent a later duplicate publication.
      update jobs set retry_safe=false,error_code='superseded' where id=(existing->>'jobId')::uuid
        and status='failed' and retry_safe;
      if not found then raise exception 'publication_changed'; end if;
    end if;
  end if;
  insert into jobs(organization_id,requested_by,kind,integration_key,operation_key,payload,retry_safe)
    values(org,p_user,p_kind,p_owner||':'||p_target,p_operation,
      jsonb_build_object('accountId',p_owner,'sellerId',p_seller),true) returning * into j;
  insert into job_inputs values(j.id,p_input);
  if p_kind='allegro.offer.publish' then
    perform write_app_record('sellio-connector',p_input->>'publicationKey',
      jsonb_build_object('state','submitting','jobId',j.id,'previousPublication',existing));
  end if;
  return to_jsonb(j);
end $$;

-- Every persisted side effect rechecks the lease and both memberships.
create function public.operation_job_guard(p_id uuid,p_token uuid) returns public.jobs
language plpgsql security invoker set search_path=public as $$
declare j jobs;
begin
  select * into j from jobs where id=p_id for update;
  if j.id is null or j.status<>'running' or j.lease_token is distinct from p_token or j.lease_until<=clock_timestamp() then raise exception 'job_lease_lost'; end if;
  if not exists(select 1 from organization_members where organization_id=j.organization_id and user_id=j.requested_by)
    or not exists(select 1 from organization_members where organization_id=j.organization_id and user_id=(j.payload->>'accountId')::uuid)
    then raise exception 'job_access_revoked'; end if;
  return j;
end $$;

create function public.operation_checkpoint(p_id uuid,p_token uuid,p_checkpoint jsonb) returns void
language plpgsql security invoker set search_path=public as $$
begin
  perform operation_job_guard(p_id,p_token);
  update jobs set checkpoint=p_checkpoint,retry_safe=not coalesce((p_checkpoint->>'sent')::boolean,false),updated_at=clock_timestamp() where id=p_id;
end $$;

create function public.catalog_job_page(p_id uuid,p_token uuid,p_products jsonb,p_checkpoint jsonb) returns void
language plpgsql security invoker set search_path=public as $$
declare j jobs; input jsonb; product jsonb; store_id text;
begin
  j:=operation_job_guard(p_id,p_token);
  if j.kind<>'catalog.sync' then raise exception 'invalid_kind'; end if;
  select i.input into input from job_inputs i where job_id=p_id;
  store_id:=input->>'storeId';
  perform 1 from app_records where namespace='sellio-connector' and record_key='store:'||store_id
    and (payload->>'owner_id' is null or payload->>'owner_id'=j.payload->>'accountId') for update;
  if not found then raise exception 'store_access_revoked'; end if;
  for product in select value from jsonb_array_elements(p_products) loop
    if jsonb_typeof(product->'id') is distinct from 'string' or length(product->>'id')=0 then raise exception 'invalid_product'; end if;
    perform write_app_record('sellio-connector','product:'||store_id||':'||(product->>'id'),
      product||jsonb_build_object('store_id',store_id,'imported_at',clock_timestamp()));
  end loop;
  update jobs set checkpoint=p_checkpoint,progress=progress+jsonb_array_length(p_products),attempts=0,updated_at=clock_timestamp() where id=p_id;
end $$;

-- Dispatched operations may retry verification, but remain unsafe to resend.
create function public.finish_operation(p_id uuid,p_token uuid,p_status text,p_error text,p_delay integer default 0) returns void
language plpgsql security invoker set search_path=public as $$
declare j jobs;
begin
  j:=operation_job_guard(p_id,p_token);
  if p_status not in ('failed','retry_wait','unknown') then raise exception 'invalid_status'; end if;
  update jobs set status=case when p_status='retry_wait' and attempts>=max_attempts then
      case when retry_safe then 'failed' else 'unknown' end else p_status end,
    error_code=p_error,next_attempt_at=clock_timestamp()+make_interval(secs=>greatest(0,p_delay)),
    lease_token=null,lease_until=null,updated_at=clock_timestamp() where id=p_id;
end $$;

create function public.complete_operation(p_id uuid,p_token uuid,p_result jsonb) returns void
language plpgsql security invoker set search_path=public as $$
declare j jobs; input jsonb; current_store jsonb; metadata jsonb; removed integer:=0;
begin
  j:=operation_job_guard(p_id,p_token);
  select i.input into input from job_inputs i where job_id=p_id;
  if j.kind='allegro.offer.publish' then
    perform write_app_record('sellio-connector',input->>'publicationKey',p_result||jsonb_build_object(
      'state','submitted','jobId',j.id,'sellerId',j.payload->>'sellerId','productId',input->>'productId',
      'previousPublication',input->'previousPublication'));
  elsif j.kind='catalog.sync' then
    -- Delete stale rows only after a complete, unfiltered snapshot.
    if not (input->>'incremental')::boolean and jsonb_array_length(input->'categoryIds')=0 then
      delete from app_records where namespace='sellio-connector'
        and starts_with(record_key,'product:'||(input->>'storeId')||':')
        and not ((j.checkpoint->'seen') ? substring(record_key from length('product:'||(input->>'storeId')||':')+1));
      get diagnostics removed=row_count;
    end if;
    select payload into current_store from app_records where namespace='sellio-connector' and record_key='store:'||(input->>'storeId') for update;
    if current_store is null then raise exception 'store_removed'; end if;
    metadata:=current_store->'metadata';
    metadata:=metadata||jsonb_build_object('catalog_status','imported','catalog_imported_at_by_scope',
      coalesce(metadata->'catalog_imported_at_by_scope','{}')||jsonb_build_object(input->>'scope',input->>'startedAt'),
      'product_count',(select count(*) from app_records where namespace='sellio-connector' and starts_with(record_key,'product:'||(input->>'storeId')||':')));
    if jsonb_array_length(input->'categoryIds')=0 then metadata:=metadata||jsonb_build_object('catalog_imported_at',input->>'startedAt'); end if;
    perform write_app_record('sellio-connector','store:'||(input->>'storeId'),current_store||jsonb_build_object('metadata',metadata,'updated_at',clock_timestamp()));
    p_result:=p_result||jsonb_build_object('removed',removed);
  end if;
  update jobs set status='succeeded',result=p_result,progress=case when kind='catalog.sync' then progress else 1 end,error_code=null,lease_token=null,lease_until=null,updated_at=clock_timestamp() where id=p_id;
end $$;

-- This only schedules a read-side reconciliation, never clears the dispatch marker.
create function public.reconcile_operation(p_id uuid,p_user uuid,p_offer text default null) returns boolean
language plpgsql security invoker set search_path=public as $$
declare j jobs;
begin
  select * into j from jobs where id=p_id and kind in ('allegro.offer.publish','allegro.offer.sync') and status='unknown' for update;
  if j.id is null or not exists(select 1 from organization_members where organization_id=j.organization_id and user_id=p_user) then return false; end if;
  if p_offer is not null and p_offer !~ '^[0-9]{1,30}$' then raise exception 'invalid_offer'; end if;
  if p_offer is not null and (j.kind<>'allegro.offer.publish' or j.checkpoint ? 'offerId') then raise exception 'candidate_not_allowed'; end if;
  update jobs set status='queued',attempts=0,next_attempt_at=clock_timestamp(),
    checkpoint=checkpoint||jsonb_build_object('sent',true)||case when p_offer is null then '{}'::jsonb else jsonb_build_object('candidateId',p_offer) end,
    updated_at=clock_timestamp() where id=p_id;
  return true;
end $$;

revoke all on function public.enqueue_operation(uuid,uuid,text,text,text,jsonb,text), public.operation_job_guard(uuid,uuid),
  public.operation_checkpoint(uuid,uuid,jsonb), public.catalog_job_page(uuid,uuid,jsonb,jsonb),
  public.complete_operation(uuid,uuid,jsonb), public.finish_operation(uuid,uuid,text,text,integer), public.reconcile_operation(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.enqueue_operation(uuid,uuid,text,text,text,jsonb,text), public.operation_job_guard(uuid,uuid),
  public.operation_checkpoint(uuid,uuid,jsonb), public.catalog_job_page(uuid,uuid,jsonb,jsonb),
  public.complete_operation(uuid,uuid,jsonb), public.finish_operation(uuid,uuid,text,text,integer), public.reconcile_operation(uuid,uuid,text) to service_role;
commit;
