begin;
alter table public.stores drop constraint if exists stores_provider_check;
alter table public.stores add constraint stores_provider_check check (provider in ('woocommerce', 'prestashop', 'allegro', 'fakturownia', 'csv'));
create or replace function public.cleanup_store_app_records() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.external_id is null or old.provider not in ('woocommerce', 'prestashop', 'fakturownia', 'csv') then return old; end if;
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

notify pgrst, 'reload schema';
commit;
