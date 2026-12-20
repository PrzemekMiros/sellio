begin;
-- Source order versions, not delivery time, determine the current state.
create function public.ingest_shop_order(p_store text,p_event_id text,p_event jsonb) returns boolean
language plpgsql security invoker set search_path=public as $$
declare k text; previous jsonb; incoming jsonb:=p_event->'data'; stamp timestamptz; old_stamp timestamptz;
begin
  if length(p_store) not between 1 and 100 or length(p_event_id) not between 1 and 200
    or incoming->>'id' is null then raise exception 'invalid_order_event'; end if;
  perform 1 from app_records where namespace='sellio-connector' and record_key='store:'||p_store for share;
  if not found then raise exception 'store_removed'; end if;
  k:='order:'||p_store||':'||(incoming->>'id');
  perform pg_advisory_xact_lock(hashtextextended(k,0));
  if exists(select 1 from app_records where namespace='sellio-connector' and record_key='event:'||p_store||':'||p_event_id) then
    if exists(select 1 from app_records where namespace='sellio-connector' and record_key='event:'||p_store||':'||p_event_id and payload->'payload' is distinct from p_event) then raise exception 'event_identity_conflict'; end if;
    return false;
  end if;
  begin stamp:=nullif(incoming->>'modified_at','')::timestamptz; exception when invalid_datetime_format or datetime_field_overflow then stamp:=null; end;
  select payload into previous from app_records where namespace='sellio-connector' and record_key=k for update;
  begin old_stamp:=nullif(previous->>'modified_at','')::timestamptz; exception when invalid_datetime_format or datetime_field_overflow then old_stamp:=null; end;
  if stamp is null then
    perform write_app_record('sellio-connector',k,coalesce(previous,incoming)||'{"source_conflict":true}'::jsonb);
  elsif previous is null or old_stamp is null or stamp>old_stamp then
    perform write_app_record('sellio-connector',k,incoming||jsonb_build_object('store_id',p_store));
  elsif stamp=old_stamp and (previous-'store_id'-'source_conflict') is distinct from incoming then
    perform write_app_record('sellio-connector',k,previous||'{"source_conflict":true}'::jsonb);
  end if;
  perform write_app_record('sellio-connector','event:'||p_store||':'||p_event_id,
    jsonb_build_object('store_id',p_store,'event_type',p_event->>'event_type','payload',p_event,'received_at',clock_timestamp()));
  return true;
end $$;
revoke all on function public.ingest_shop_order(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.ingest_shop_order(text,text,jsonb) to service_role;
create function public.reconcile_shop_order(p_store text,p_expected jsonb,p_current jsonb) returns boolean
language plpgsql security invoker set search_path=public as $$
declare k text; saved jsonb;
begin
  if p_current->>'id' is distinct from p_expected->>'id' or p_current->>'modified_at' is null then raise exception 'invalid_source_order'; end if;
  k:='order:'||p_store||':'||(p_current->>'id');
  perform pg_advisory_xact_lock(hashtextextended(k,0));
  select payload into saved from app_records where namespace='sellio-connector' and record_key=k for update;
  if saved is distinct from p_expected or not coalesce((saved->>'source_conflict')::boolean,false) then return false; end if;
  if nullif(saved->>'modified_at','')::timestamptz > (p_current->>'modified_at')::timestamptz then return false; end if;
  perform 1 from app_records where namespace='sellio-connector' and record_key='store:'||p_store for share;
  if not found then return false; end if;
  perform write_app_record('sellio-connector',k,(p_current-'source_conflict')||jsonb_build_object('store_id',p_store));
  return true;
end $$;
revoke all on function public.reconcile_shop_order(text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.reconcile_shop_order(text,jsonb,jsonb) to service_role;
-- Keep legacy history; populate the current read model without loading other stores in the API.
do $$ declare r record; begin
  for r in select record_key,payload from app_records where namespace='sellio-connector'
    and starts_with(record_key,'event:') and payload->'payload'->'data'->>'id' is not null
  loop
    if exists(select 1 from app_records where namespace='sellio-connector' and record_key='store:'||(r.payload->>'store_id')) then
      perform ingest_shop_order(r.payload->>'store_id',coalesce(r.payload->'payload'->>'event_id',substring(r.record_key from 7)),r.payload->'payload');
    end if;
  end loop;
end $$;
commit;
