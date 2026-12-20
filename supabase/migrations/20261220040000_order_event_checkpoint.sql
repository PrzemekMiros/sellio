begin;
create or replace function public.write_job_record(p_id uuid, p_token uuid, p_key text, p_payload jsonb)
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
  if not exists(select 1 from organization_members where organization_id = job.organization_id and user_id = job.requested_by and role in ('owner','admin'))
    then raise exception 'job_access_revoked'; end if;
  prefix := (job.payload->>'accountId') || ':' || (job.payload->>'sellerId');
  if not (starts_with(p_key, 'order:' || prefix || ':') or starts_with(p_key, 'exception:' || prefix || ':') or p_key = 'sync:' || prefix) then raise exception 'invalid_record_scope'; end if;
  perform write_app_record('sellio-allegro', p_key, p_payload);
  update jobs set progress = progress + case when starts_with(p_key, 'order:') then 1 else 0 end,
    updated_at = clock_timestamp() where id = p_id;
end $$;

create or replace function public.checkpoint_job(p_id uuid, p_token uuid, p_checkpoint jsonb)
returns boolean language sql security invoker set search_path = public as $$
  with changed as (update jobs set checkpoint = p_checkpoint, attempts = 0, updated_at = clock_timestamp()
    where id = p_id and lease_token = p_token and status = 'running' and lease_until > clock_timestamp() returning id)
  select exists(select 1 from changed);
$$;


create function public.commit_order_event(p_id uuid,p_token uuid,p_records jsonb) returns void
language plpgsql security invoker set search_path=public as $$
declare entry record;
begin
  for entry in select key,value from jsonb_each(p_records) loop
    perform write_job_record(p_id,p_token,entry.key,entry.value);
  end loop;
end $$;
revoke all on function public.commit_order_event(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.commit_order_event(uuid,uuid,jsonb) to service_role;
commit;
