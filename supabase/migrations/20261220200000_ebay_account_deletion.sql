-- Server-only tombstones prevent in-flight OAuth refreshes from restoring a closed account.
create table public.ebay_deleted_subjects (
  subject_hash text primary key check (subject_hash ~ '^[0-9a-f]{64}$'),
  deleted_at timestamptz not null default now()
);
alter table public.ebay_deleted_subjects enable row level security;
revoke all on public.ebay_deleted_subjects from public, anon, authenticated;
grant select, insert on public.ebay_deleted_subjects to service_role;

create function public.guard_deleted_ebay_subject() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare subject text := new.payload->>'subjectHash';
begin
  if new.namespace <> 'sellio-ebay' or not starts_with(new.record_key, 'account:') then return new; end if;
  if new.payload ? 'sealed' then
    if subject is null or subject !~ '^[0-9a-f]{64}$' then raise exception 'ebay_subject_required'; end if;
    perform pg_advisory_xact_lock(hashtextextended('ebay-deleted:' || subject, 0));
    if exists(select 1 from public.ebay_deleted_subjects where subject_hash = subject) then
      raise exception 'ebay_account_deleted';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_deleted_ebay_subject() from public, anon, authenticated;
create trigger guard_deleted_ebay_subject before insert or update on public.app_records
for each row execute function public.guard_deleted_ebay_subject();

create function public.erase_ebay_marketplace_account(p_subject text, p_accounts jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare removed_key text; owner_key text;
begin
  if p_subject is null or p_subject !~ '^[0-9a-f]{64}$' or jsonb_typeof(p_accounts) is distinct from 'array' then
    raise exception 'invalid_ebay_deletion';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ebay-deleted:' || p_subject, 0));
  insert into public.ebay_deleted_subjects(subject_hash) values(p_subject) on conflict do nothing;
  for removed_key in
    delete from public.app_records r where r.namespace = 'sellio-ebay' and starts_with(r.record_key, 'account:')
      and (r.payload->>'subjectHash' = p_subject or exists(
        select 1 from jsonb_array_elements(p_accounts) a
        where a->>'key' = r.record_key and a->>'version' = r.version::text
          and r.payload->>'subjectHash' is null
      )) returning r.record_key
  loop
    owner_key := substring(removed_key from 9);
    delete from public.app_records r where
      (r.namespace = 'sellio-ebay' and (
        (starts_with(r.record_key, 'state:') and r.payload->>'userId' = owner_key)
        or starts_with(r.record_key, 'order:' || owner_key || ':')
        or r.record_key = 'sync:' || owner_key
      ))
      or (r.namespace = 'sellnexo-ebay-drafts' and starts_with(r.record_key, owner_key || '/'));
  end loop;
end;
$$;
revoke all on function public.erase_ebay_marketplace_account(text,jsonb) from public, anon, authenticated;
grant execute on function public.erase_ebay_marketplace_account(text,jsonb) to service_role;
