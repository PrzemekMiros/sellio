begin;

alter table public.activity_events
  add column if not exists organization_id uuid references public.organizations(id) on delete cascade;

-- Historical events did not record the active organization. Only unambiguous
-- membership can be backfilled; do not copy multi-company users' events.
update public.activity_events e
set organization_id = m.organization_id
from (
  select user_id, (array_agg(organization_id))[1] as organization_id
  from public.organization_members group by user_id having count(*) = 1
) m
where e.user_id = m.user_id and e.organization_id is null;

create index if not exists activity_events_organization_created_at_idx
  on public.activity_events (organization_id, created_at desc, event_id desc, user_id desc);

drop policy if exists activity_events_select_own on public.activity_events;
drop policy if exists activity_events_select_team on public.activity_events;
create policy activity_events_select_team on public.activity_events
  for select to authenticated using (
    public.is_organization_member(organization_id)
    or (organization_id is null and auth.uid() = user_id)
  );

drop policy if exists activity_events_insert_own on public.activity_events;
create policy activity_events_insert_own on public.activity_events
  for insert to authenticated with check (
    auth.uid() = user_id and organization_id is not null
    and public.is_organization_member(organization_id)
  );

-- Keep manual deletion restricted to the author. Expired-row maintenance
-- remains available through the existing retention policy.
commit;
