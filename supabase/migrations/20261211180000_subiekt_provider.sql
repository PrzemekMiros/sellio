alter table public.stores drop constraint if exists stores_provider_check;
alter table public.stores add constraint stores_provider_check
  check (provider in ('woocommerce', 'prestashop', 'allegro', 'fakturownia', 'csv', 'subiekt'));
