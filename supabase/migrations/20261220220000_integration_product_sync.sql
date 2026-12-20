-- Independent of credentials: token refreshes and catalog checkpoints cannot
-- overwrite this switch. Deleting a connection removes its setting atomically.
create table public.integration_product_sync (
  namespace text not null,
  record_key text not null,
  enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (namespace, record_key),
  foreign key (namespace, record_key) references public.app_records(namespace, record_key) on delete cascade,
  check ((namespace in ('sellio-allegro', 'sellio-ebay') and record_key like 'account:%')
    or (namespace = 'sellio-connector' and record_key like 'store:%'))
);
alter table public.integration_product_sync enable row level security;
revoke all on public.integration_product_sync from public, anon, authenticated;
grant select, insert, update, delete on public.integration_product_sync to service_role;

-- Preserve existing behavior once, during migration. New connections stay off.
insert into public.integration_product_sync(namespace, record_key, enabled)
select namespace, record_key, true from public.app_records
where (namespace in ('sellio-allegro', 'sellio-ebay') and record_key like 'account:%')
   or (namespace = 'sellio-connector' and record_key like 'store:%');
