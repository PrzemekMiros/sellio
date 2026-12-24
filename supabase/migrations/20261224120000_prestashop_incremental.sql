begin;

create or replace function public.complete_operation(p_id uuid,p_token uuid,p_result jsonb) returns void
language plpgsql security invoker set search_path=public as $$
declare j jobs; input jsonb; current_store jsonb; metadata jsonb; removed integer:=0; written integer;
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
    if input->>'platform'='prestashop' and (input->>'incremental')::boolean then
      -- Validate the complete snapshot above, then compare each variant independently.
      -- imported_at is assigned on every read, even when the source has not changed.
      perform write_app_record('sellio-connector','product:'||(input->>'storeId')||':'||i.product_id,i.payload)
        from catalog_import_items i
        left join app_records r on r.namespace='sellio-connector'
          and r.record_key='product:'||(input->>'storeId')||':'||i.product_id
        where i.job_id=p_id and (r.payload - 'imported_at') is distinct from (i.payload - 'imported_at');
      get diagnostics written=row_count;
      p_result:=p_result||jsonb_build_object('imported',written,'mode','incremental');
    else
      perform write_app_record('sellio-connector','product:'||(input->>'storeId')||':'||product_id,payload)
        from catalog_import_items where job_id=p_id;
    end if;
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
