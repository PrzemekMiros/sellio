-- Allow encrypted mailbox credentials to use the shared server-side record store.
alter table public.app_records drop constraint if exists app_records_namespace_check;
alter table public.app_records add constraint app_records_namespace_check
  check (namespace in ('sellio-connector', 'sellio-allegro', 'sellio-ebay', 'sellio-ai', 'sellio-mailboxes'));
