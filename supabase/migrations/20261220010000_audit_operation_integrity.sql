-- Audited catalog snapshots are staged until complete; failed imports never mutate the live catalog.
begin;
create table public.catalog_import_items (
 job_id uuid references public.jobs(id) on delete cascade,
 product_id text not null, payload jsonb not null,
 primary key(job_id,product_id)
);
alter table public.catalog_import_items enable row level security;
revoke all on public.catalog_import_items from public,anon,authenticated;
grant all on public.catalog_import_items to service_role;
create or replace function public.enqueue_operation(p_user uuid, p_owner uuid, p_kind text, p_target text,
  p_operation text, p_input jsonb, p_seller text default '') returns jsonb
language plpgsql security invoker set search_path=public as $$
declare org uuid; j jobs; existing jsonb;
begin
  if p_kind not in ('allegro.offer.publish','allegro.offer.sync','catalog.sync') then raise exception 'invalid_kind'; end if;
  if length(p_target) not between 1 and 200 then raise exception 'invalid_target'; end if;
  select a.organization_id into org from organization_members a join organization_members b using(organization_id)
    where a.user_id=p_user and b.user_id=p_owner and (p_input->>'organizationId' is null or a.organization_id::text=p_input->>'organizationId') order by a.organization_id limit 1;
  if org is null then raise exception 'job_access_denied'; end if;
  if (select count(*) from organization_members a join organization_members b using(organization_id) where a.user_id=p_user and b.user_id=p_owner and (p_input->>'organizationId' is null or a.organization_id::text=p_input->>'organizationId'))<>1 then raise exception 'ambiguous_organization'; end if;
  if not exists(select 1 from organization_members where user_id=p_user and organization_id=org and role in ('owner','admin')) then raise exception 'job_access_denied'; end if;
  perform pg_advisory_xact_lock(hashtextextended('operation:'||p_owner||':'||p_target,0));
  select * into j from jobs where organization_id=org and operation_key=p_operation;
  if found then
    if j.kind<>p_kind or j.integration_key<>(p_owner||':'||p_target) or j.payload->>'sellerId' is distinct from p_seller or (select input-'startedAt' from job_inputs where job_id=j.id) is distinct from (p_input-'startedAt') then raise exception 'idempotency_key_conflict'; end if;
    return to_jsonb(j);
  end if;
  select * into j from jobs where integration_key=p_owner||':'||p_target and kind=p_kind
    and status in ('queued','running','retry_wait','unknown');
  if found then
    if j.organization_id<>org then raise exception 'job_access_denied'; end if;
    if j.payload->>'sellerId' is distinct from p_seller or (select input-'startedAt' from job_inputs where job_id=j.id) is distinct from (p_input-'startedAt') then raise exception 'operation_in_progress_conflict'; end if;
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

create or replace function public.catalog_job_page(p_id uuid,p_token uuid,p_products jsonb,p_checkpoint jsonb) returns void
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
    insert into catalog_import_items(job_id,product_id,payload) values(p_id,product->>'id',product||jsonb_build_object('store_id',store_id,'imported_at',clock_timestamp())) on conflict(job_id,product_id) do update set payload=excluded.payload;
  end loop;
  update jobs set checkpoint=p_checkpoint,progress=progress+jsonb_array_length(p_products),attempts=0,updated_at=clock_timestamp() where id=p_id;
end $$;

create or replace function public.complete_operation(p_id uuid,p_token uuid,p_result jsonb) returns void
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
    if not coalesce((j.checkpoint->>'complete')::boolean,false) then raise exception 'incomplete_catalog'; end if;
    if (select count(*) from catalog_import_items where job_id=p_id) <> (j.checkpoint->>'imported')::integer then raise exception 'catalog_count_mismatch'; end if;
    perform write_app_record('sellio-connector','product:'||(input->>'storeId')||':'||product_id,payload)
      from catalog_import_items where job_id=p_id;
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
  delete from catalog_import_items where job_id=p_id;
  update jobs set status='succeeded',result=p_result,progress=case when kind='catalog.sync' then progress else 1 end,error_code=null,lease_token=null,lease_until=null,updated_at=clock_timestamp() where id=p_id;
end $$;

commit;
