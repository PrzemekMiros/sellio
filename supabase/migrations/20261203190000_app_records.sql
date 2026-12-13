-- Server-only application records. Existing HTTP endpoints enforce tenant access.
-- No client-side policy: tokens/connector secrets must never be readable via user JWTs.
create table public.app_records (
  namespace text not null check (namespace in ('sellio-connector', 'sellio-allegro', 'sellio-ebay', 'sellio-ai', 'sellio-activity')),
  record_key text not null check (length(record_key) between 1 and 2048),
  payload jsonb not null,
  version uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (namespace, record_key)
);
alter table public.app_records enable row level security;
revoke all on public.app_records from public, anon, authenticated;
grant select, insert, update, delete on public.app_records to service_role;

-- Atomic compare-and-swap is required for OAuth refresh and publication locks.
create function public.write_app_record(p_namespace text, p_key text, p_payload jsonb,
  p_only_if_new boolean default false, p_expected_version uuid default null)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare next_version uuid;
begin
  if p_only_if_new and p_expected_version is not null then
    raise exception 'Conflicting write conditions';
  end if;
  if p_only_if_new then
    insert into public.app_records(namespace, record_key, payload)
      values (p_namespace, p_key, p_payload)
      on conflict (namespace, record_key) do nothing returning version into next_version;
  elsif p_expected_version is not null then
    update public.app_records set payload = p_payload, version = gen_random_uuid(), updated_at = now()
      where namespace = p_namespace and record_key = p_key and version = p_expected_version
      returning version into next_version;
  else
    insert into public.app_records(namespace, record_key, payload)
      values (p_namespace, p_key, p_payload)
      on conflict (namespace, record_key) do update
      set payload = excluded.payload, version = gen_random_uuid(), updated_at = now()
      returning version into next_version;
  end if;
  return jsonb_build_object('modified', next_version is not null, 'etag', next_version);
end;
$$;

create function public.list_app_records(p_namespace text, p_prefix text default '', p_after text default '', p_limit integer default 500)
returns table(record_key text) language sql stable security invoker set search_path = public as $$
  select r.record_key from public.app_records r
  where r.namespace = p_namespace and starts_with(r.record_key, p_prefix) and r.record_key > p_after
  order by r.record_key limit least(greatest(p_limit, 1), 500);
$$;
revoke all on function public.write_app_record(text,text,jsonb,boolean,uuid) from public, anon, authenticated;
revoke all on function public.list_app_records(text,text,text,integer) from public, anon, authenticated;
grant execute on function public.write_app_record(text,text,jsonb,boolean,uuid) to service_role;
grant execute on function public.list_app_records(text,text,text,integer) to service_role;

-- Registry deletion removes the catalog, but keeps order/publication history.
create function public.cleanup_store_app_records() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.external_id is null or old.provider not in ('woocommerce', 'prestashop', 'fakturownia') then return old; end if;
  -- Legacy keys contain an external ID. Preserve keys still referenced elsewhere.
  if exists (select 1 from public.stores where external_id = old.external_id) then return old; end if;
  delete from public.app_records where namespace = 'sellio-connector' and (
    record_key = 'store:' || old.external_id
    or starts_with(record_key, 'product:' || old.external_id || ':')
    or starts_with(record_key, 'product-override:' || old.external_id || ':')
    or (starts_with(record_key, 'allegro-draft:') and split_part(record_key, ':', 3) = old.external_id)
  );
  return old;
end;
$$;
revoke all on function public.cleanup_store_app_records() from public, anon, authenticated;
create trigger stores_cleanup_app_records after delete on public.stores
  for each row execute function public.cleanup_store_app_records();
