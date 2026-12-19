-- Keep the authenticated actor visible in the activity history.
alter table public.activity_events
  add column if not exists user_email text;
