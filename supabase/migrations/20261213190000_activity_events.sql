-- User-scoped activity history. It deliberately does not share app_records,
-- which contains connector and marketplace data protected by service_role.
create table if not exists public.activity_events (
  user_id uuid not null references auth.users(id) on delete cascade,
  event_id text not null check (length(event_id) between 1 and 120),
  created_at timestamptz not null default now(),
  module text not null check (length(module) between 1 and 120),
  type text not null check (type in ('user', 'system', 'sync', 'error')),
  status text not null check (length(status) between 1 and 40),
  action text not null check (length(action) between 1 and 180),
  details text check (details is null or length(details) <= 500),
  primary key (user_id, event_id)
);

create index if not exists activity_events_user_created_at_idx
  on public.activity_events (user_id, created_at desc, event_id desc);

alter table public.activity_events enable row level security;
revoke all on public.activity_events from public;
grant select, insert, delete on public.activity_events to authenticated;
grant delete on public.activity_events to anon;

drop policy if exists activity_events_select_own on public.activity_events;
create policy activity_events_select_own on public.activity_events
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists activity_events_insert_own on public.activity_events;
create policy activity_events_insert_own on public.activity_events
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists activity_events_delete_own_or_expired on public.activity_events;
create policy activity_events_delete_own_or_expired on public.activity_events
  for delete using (
    (auth.uid() is not null and auth.uid() = user_id)
    or created_at < now() - interval '7 days'
  );
