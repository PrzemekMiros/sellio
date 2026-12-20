begin;

-- Store disconnect is the retention boundary for cached shop orders and packing.
-- Keep shared legacy keys until the last registration is removed.
create or replace function public.cleanup_store_app_records() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if old.external_id is null or old.provider not in ('woocommerce','prestashop','fakturownia','csv') then return old; end if;
  if exists(select 1 from stores where external_id=old.external_id) then return old; end if;
  -- Wait for any in-flight ingest_shop_order before taking the cleanup snapshot.
  perform 1 from app_records where namespace='sellio-connector' and record_key='store:'||old.external_id for update;
  delete from app_records where namespace='sellio-connector' and (
    record_key='store:'||old.external_id
    or record_key='packing:store:'||old.external_id
    or starts_with(record_key,'product:'||old.external_id||':')
    or starts_with(record_key,'product-override:'||old.external_id||':')
    or starts_with(record_key,'order:'||old.external_id||':')
    or (starts_with(record_key,'event:') and payload->>'store_id'=old.external_id)
    or (split_part(record_key,':',1) in ('allegro-draft','allegro-publication') and split_part(record_key,':',3)=old.external_id)
  );
  return old;
end $$;
revoke all on function public.cleanup_store_app_records() from public,anon,authenticated;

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
      and not exists(select 1 from stores s where s.external_id=r.payload->>'store_id');
$$;
revoke all on function public.audit_orphan_records() from public,anon,authenticated;
grant execute on function public.audit_orphan_records() to service_role;

-- Validate staged rows inside the final transaction, including jobs started by older workers.
create function public.assert_catalog_variants(p_job uuid) returns void
language plpgsql security invoker set search_path=public as $$
declare row record; parent jsonb; combination jsonb;
begin
  for row in select product_id,payload from catalog_import_items where job_id=p_job loop
    if position(':' in row.product_id)>0 then
      select payload into parent from catalog_import_items where job_id=p_job and product_id=split_part(row.product_id,':',1);
      if parent is null or not coalesce(parent->'combination_ids' ? split_part(row.product_id,':',2),false)
        or row.payload->>'product_id' is distinct from split_part(row.product_id,':',1)
        or row.payload->>'variation_id' is distinct from split_part(row.product_id,':',2)
        or row.payload->>'type' is distinct from 'variation' then raise exception 'catalog_variants_unverified'; end if;
    else
      if jsonb_typeof(row.payload->'combination_ids') is distinct from 'array' then raise exception 'catalog_variants_unverified'; end if;
      if row.payload->>'type'='variable' and jsonb_array_length(row.payload->'combination_ids')=0 then raise exception 'catalog_variants_unverified'; end if;
      if (select count(distinct value) from jsonb_array_elements(row.payload->'combination_ids'))<>jsonb_array_length(row.payload->'combination_ids') then raise exception 'catalog_variants_unverified'; end if;
      for combination in select value from jsonb_array_elements(row.payload->'combination_ids') loop
        if jsonb_typeof(combination)<>'string' or (combination #>> '{}') !~ '^[1-9][0-9]*$'
          or not exists(select 1 from catalog_import_items where job_id=p_job and product_id=row.product_id||':'||(combination #>> '{}')) then raise exception 'catalog_variants_unverified'; end if;
      end loop;
    end if;
  end loop;
end $$;
revoke all on function public.assert_catalog_variants(uuid) from public,anon,authenticated;
grant execute on function public.assert_catalog_variants(uuid) to service_role;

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
    if input->>'platform'='prestashop' then perform assert_catalog_variants(p_id); end if;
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
