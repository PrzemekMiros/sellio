-- Enable the existing activity writer without changing other storage namespaces.
alter table public.app_records drop constraint if exists app_records_namespace_check;
alter table public.app_records add constraint app_records_namespace_check
  check (namespace in ('sellio-connector', 'sellio-allegro', 'sellio-ebay', 'sellio-ai', 'sellio-mailboxes', 'sellio-activity'));

create index if not exists app_records_activity_created_at_idx
  on public.app_records (created_at desc, record_key desc)
  where namespace = 'sellio-activity';

-- RLS and service_role-only access from the original migration remain unchanged.
-- Expired records are removed by activity-maintenance (hourly), and on activity access.
