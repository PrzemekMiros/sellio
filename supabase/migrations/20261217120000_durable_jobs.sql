-- Durable queue. Only the server may mutate jobs; browser access is tenant-scoped.
create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  requested_by uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  integration_key text not null,
  operation_key text not null check(length(operation_key) between 1 and 200),
  payload jsonb not null default '{}',
  status text not null default 'queued' check(status in ('queued','running','retry_wait','succeeded','failed','unknown')),
  retry_safe boolean not null default false,
  progress integer not null default 0 check(progress >= 0),
  attempts integer not null default 0,
  max_attempts integer not null default 8 check(max_attempts between 1 and 20),
  next_attempt_at timestamptz not null default now(),
  lease_token uuid,
  lease_until timestamptz,
  error_code text,
  result jsonb,
  checkpoint jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(organization_id, operation_key)
);
-- One active operation per integration, including unresolved remote writes.
create unique index jobs_active_integration on public.jobs(integration_key, kind)
  where status in ('queued','running','retry_wait','unknown');
create index jobs_due on public.jobs(next_attempt_at, created_at) where status in ('queued','retry_wait');
create index jobs_tenant on public.jobs(organization_id, created_at desc);
alter table public.jobs enable row level security;
revoke all on public.jobs from public, anon, authenticated;
grant select,insert,update,delete on public.jobs to service_role;
grant select on public.jobs to authenticated;
create policy jobs_member_read on public.jobs for select to authenticated using (
  exists(select 1 from public.organization_members m where m.organization_id = jobs.organization_id and m.user_id = auth.uid())
);

create function public.enqueue_order_import(p_user uuid, p_account uuid, p_seller text, p_operation text)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare org uuid; job public.jobs;
begin
  -- Resolve one shared organization, never trust an organization supplied by a browser.
  select a.organization_id into org from organization_members a
    join organization_members b on b.organization_id = a.organization_id
    where a.user_id = p_user and b.user_id = p_account
    order by a.organization_id limit 1;
  if org is null then raise exception 'job_access_denied'; end if;
  if p_seller is null or p_seller !~ '^[a-zA-Z0-9_-]{1,100}$' then raise exception 'invalid_seller'; end if;
  perform pg_advisory_xact_lock(hashtextextended('jobs:enqueue:' || p_account::text, 0));
  select * into job from jobs where organization_id = org and operation_key = p_operation;
  if found then
    if job.integration_key <> 'allegro:' || p_account || ':' || p_seller or job.kind <> 'orders.allegro.import' then
      raise exception 'idempotency_key_conflict';
    end if;
    return to_jsonb(job);
  end if;
  select * into job from jobs where integration_key = 'allegro:' || p_account || ':' || p_seller
    and kind = 'orders.allegro.import' and status in ('queued','running','retry_wait','unknown');
  if found then
    if job.organization_id <> org then raise exception 'job_access_denied'; end if;
    return to_jsonb(job);
  end if;
  insert into jobs(organization_id, requested_by, kind, integration_key, operation_key, payload, retry_safe)
    values(org, p_user, 'orders.allegro.import', 'allegro:' || p_account || ':' || p_seller, p_operation,
      jsonb_build_object('accountId', p_account, 'sellerId', p_seller), true) returning * into job;
  return to_jsonb(job);
end $$;

create function public.claim_job(p_kinds text[])
returns setof public.jobs language plpgsql security invoker set search_path = public as $$
declare job public.jobs;
begin
  -- Short transaction serializes scheduling across worker processes, not execution.
  perform pg_advisory_xact_lock(hashtextextended('jobs:scheduler', 0));
  update jobs set status = case when not retry_safe then 'unknown' when attempts >= max_attempts then 'failed' else 'retry_wait' end,
    lease_token = null, lease_until = null, error_code = 'worker_lease_expired', updated_at = clock_timestamp()
    where status = 'running' and lease_until < clock_timestamp();
  select j.* into job from jobs j
    where j.status in ('queued','retry_wait') and j.next_attempt_at <= clock_timestamp()
      and j.attempts < j.max_attempts and j.kind = any(p_kinds)
      and not exists(select 1 from jobs r where r.organization_id = j.organization_id and r.status = 'running')
    -- Older due work is served first; a tenant cannot occupy every worker slot.
    order by j.next_attempt_at, j.created_at for update skip locked limit 1;
  if not found then return; end if;
  return query update jobs set status = 'running', attempts = attempts + 1,
    lease_token = gen_random_uuid(), lease_until = clock_timestamp() + interval '90 seconds', updated_at = clock_timestamp()
    where id = job.id returning *;
end $$;

create function public.touch_job(p_id uuid, p_token uuid)
returns boolean language sql security invoker set search_path = public as $$
  with changed as (update jobs set lease_until = clock_timestamp() + interval '90 seconds', updated_at = clock_timestamp()
    where id = p_id and lease_token = p_token and status = 'running' and lease_until > clock_timestamp() returning id)
  select exists(select 1 from changed);
$$;

create function public.checkpoint_job(p_id uuid, p_token uuid, p_checkpoint jsonb)
returns boolean language sql security invoker set search_path = public as $$
  with changed as (update jobs set checkpoint = p_checkpoint, updated_at = clock_timestamp()
    where id = p_id and lease_token = p_token and status = 'running' and lease_until > clock_timestamp() returning id)
  select exists(select 1 from changed);
$$;

-- Fencing: the previous worker cannot commit data after another worker takes over.
-- The order/checkpoint and job progress are committed in the same transaction.
create function public.write_job_record(p_id uuid, p_token uuid, p_key text, p_payload jsonb)
returns void language plpgsql security invoker set search_path = public as $$
declare job public.jobs; prefix text;
begin
  select * into job from jobs where id = p_id for update;
  if job.status <> 'running' or job.lease_token is distinct from p_token or job.lease_until <= clock_timestamp() then
    raise exception 'job_lease_lost';
  end if;
  if job.id is null or job.kind <> 'orders.allegro.import' then raise exception 'invalid_job'; end if;
  if not exists(select 1 from organization_members where organization_id = job.organization_id and user_id = (job.payload->>'accountId')::uuid)
    then raise exception 'job_access_revoked'; end if;
  if not exists(select 1 from organization_members where organization_id = job.organization_id and user_id = job.requested_by)
    then raise exception 'job_access_revoked'; end if;
  prefix := (job.payload->>'accountId') || ':' || (job.payload->>'sellerId');
  if not (starts_with(p_key, 'order:' || prefix || ':') or p_key = 'sync:' || prefix) then raise exception 'invalid_record_scope'; end if;
  perform write_app_record('sellio-allegro', p_key, p_payload);
  update jobs set progress = progress + case when starts_with(p_key, 'order:') then 1 else 0 end,
    updated_at = clock_timestamp() where id = p_id;
end $$;

create function public.finish_job(p_id uuid, p_token uuid, p_status text, p_error text default null,
  p_delay integer default 0, p_result jsonb default null)
returns boolean language plpgsql security invoker set search_path = public as $$
declare changed integer;
begin
  if p_status not in ('succeeded','failed','retry_wait','unknown') then raise exception 'invalid_status'; end if;
  update jobs set status = case when p_status = 'retry_wait' and not retry_safe then 'unknown'
      when p_status = 'retry_wait' and attempts >= max_attempts then 'failed' else p_status end,
    error_code = p_error, result = p_result, next_attempt_at = clock_timestamp() + make_interval(secs => greatest(0,p_delay)),
    lease_token = null, lease_until = null, updated_at = clock_timestamp()
    where id = p_id and lease_token = p_token and status = 'running' and lease_until > clock_timestamp();
  get diagnostics changed = row_count;
  return changed = 1;
end $$;

create function public.retry_job(p_id uuid, p_user uuid)
returns boolean language plpgsql security invoker set search_path = public as $$
declare changed integer;
begin
  update jobs j set status = 'queued', attempts = 0, next_attempt_at = clock_timestamp(), error_code = null, updated_at = clock_timestamp()
    where j.id = p_id and j.status = 'failed' and j.retry_safe
    and exists(select 1 from organization_members m where m.organization_id = j.organization_id and m.user_id = p_user)
    and not exists(select 1 from jobs a where a.integration_key = j.integration_key and a.kind = j.kind and a.id <> j.id
      and a.status in ('queued','running','retry_wait','unknown'));
  get diagnostics changed = row_count;
  return changed = 1;
end $$;

create function public.job_health() returns jsonb language sql stable security invoker set search_path = public as $$
  select jsonb_build_object('pending', count(*) filter(where status in ('queued','retry_wait')),
    'overdue', count(*) filter(where status in ('queued','retry_wait') and next_attempt_at < now() - interval '5 minutes'),
    'expiredLeases', count(*) filter(where status = 'running' and lease_until < now()),
    'unknown', count(*) filter(where status = 'unknown')) from jobs;
$$;
revoke all on function public.job_health() from public,anon,authenticated;
grant execute on function public.job_health() to service_role;

revoke all on function public.checkpoint_job(uuid,uuid,jsonb), public.enqueue_order_import(uuid,uuid,text,text), public.claim_job(text[]), public.touch_job(uuid,uuid),
  public.write_job_record(uuid,uuid,text,jsonb), public.finish_job(uuid,uuid,text,text,integer,jsonb), public.retry_job(uuid,uuid) from public,anon,authenticated;
grant execute on function public.checkpoint_job(uuid,uuid,jsonb), public.enqueue_order_import(uuid,uuid,text,text), public.claim_job(text[]), public.touch_job(uuid,uuid),
  public.write_job_record(uuid,uuid,text,jsonb), public.finish_job(uuid,uuid,text,text,integer,jsonb), public.retry_job(uuid,uuid) to service_role;
