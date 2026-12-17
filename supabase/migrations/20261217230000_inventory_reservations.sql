-- Explicit inventory identities: never merge two products merely because SKU matches.
-- Service-only mutations. No stock is enabled or imported by this migration.
begin;
create table public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  source_kind text not null check(source_kind in ('sellnexo','prestashop','woocommerce','external')),
  source_ref text not null check(length(source_ref) between 1 and 300),
  name text not null check(length(name) between 1 and 500),
  on_hand integer not null check(on_hand >= 0),
  reserved integer not null default 0 check(reserved >= 0),
  safety_stock integer not null default 0 check(safety_stock >= 0),
  available integer generated always as (greatest(0, on_hand::bigint-reserved-safety_stock)::integer) stored,
  version bigint not null default 1,
  updated_at timestamptz not null default clock_timestamp(),
  unique(organization_id,source_kind,source_ref),
  unique(organization_id,id)
);
create table public.inventory_reservations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  item_id uuid not null,
  operation_key text not null check(length(operation_key) between 1 and 300),
  quantity integer not null check(quantity > 0),
  status text not null default 'held' check(status in ('held','committed','released')),
  created_at timestamptz not null default clock_timestamp(),
  resolved_at timestamptz,
  foreign key(organization_id,item_id) references public.inventory_items(organization_id,id) on delete cascade,
  unique(organization_id,operation_key)
);
create index inventory_reservations_item on public.inventory_reservations(item_id,status);
alter table public.inventory_items enable row level security;
alter table public.inventory_reservations enable row level security;
revoke all on public.inventory_items,public.inventory_reservations from public,anon,authenticated;
grant select on public.inventory_items,public.inventory_reservations to authenticated;
grant all on public.inventory_items,public.inventory_reservations to service_role;
create policy inventory_item_read on public.inventory_items for select to authenticated using (
  exists(select 1 from public.organization_members m where m.organization_id=inventory_items.organization_id and m.user_id=auth.uid())
);
create policy inventory_reservation_read on public.inventory_reservations for select to authenticated using (
  exists(select 1 from public.organization_members m where m.organization_id=inventory_reservations.organization_id and m.user_id=auth.uid())
);

create function public.reserve_inventory(p_user uuid,p_item uuid,p_quantity integer,p_operation text)
returns jsonb language plpgsql security invoker set search_path=public as $$
declare item inventory_items; reservation inventory_reservations;
begin
  if p_quantity is null or p_quantity<=0 or p_operation is null or length(p_operation) not between 1 and 300 then raise exception 'invalid_reservation'; end if;
  -- The row lock serializes availability checks and deductions across all processes.
  select * into item from inventory_items where id=p_item for update;
  if item.id is null or not exists(select 1 from organization_members where organization_id=item.organization_id and user_id=p_user) then raise exception 'inventory_access_denied'; end if;
  select * into reservation from inventory_reservations where organization_id=item.organization_id and operation_key=p_operation;
  if found then
    if reservation.item_id<>p_item or reservation.quantity<>p_quantity then raise exception 'inventory_idempotency_conflict'; end if;
    return to_jsonb(reservation);
  end if;
  if item.available<p_quantity then raise exception 'inventory_insufficient'; end if;
  insert into inventory_reservations(organization_id,item_id,operation_key,quantity)
    values(item.organization_id,p_item,p_operation,p_quantity) returning * into reservation;
  update inventory_items set reserved=reserved+p_quantity,version=version+1,updated_at=clock_timestamp() where id=p_item;
  return to_jsonb(reservation);
end $$;

create function public.resolve_inventory_reservation(p_user uuid,p_id uuid,p_status text)
returns jsonb language plpgsql security invoker set search_path=public as $$
declare item inventory_items; reservation inventory_reservations; target uuid;
begin
  if p_status is null or p_status not in ('committed','released') then raise exception 'invalid_reservation_status'; end if;
  select item_id into target from inventory_reservations where id=p_id;
  -- Same lock order as reserve: item before reservation.
  select * into item from inventory_items where id=target for update;
  if item.id is null or not exists(select 1 from organization_members where organization_id=item.organization_id and user_id=p_user) then raise exception 'inventory_access_denied'; end if;
  select * into reservation from inventory_reservations where id=p_id for update;
  if reservation.status=p_status then return to_jsonb(reservation); end if;
  if reservation.status<>'held' then raise exception 'inventory_reservation_closed'; end if;
  if p_status='committed' and item.on_hand<reservation.quantity then raise exception 'inventory_shortage_requires_resolution'; end if;
  update inventory_items set reserved=reserved-reservation.quantity,
    on_hand=on_hand-case when p_status='committed' then reservation.quantity else 0 end,
    version=version+1,updated_at=clock_timestamp() where id=item.id;
  update inventory_reservations set status=p_status,resolved_at=clock_timestamp() where id=p_id returning * into reservation;
  return to_jsonb(reservation);
end $$;

-- Only an administrator can correct a central stock count, using optimistic locking.
-- External sources need their own verified ingestion protocol; this RPC cannot override them.
create function public.adjust_inventory(p_user uuid,p_item uuid,p_expected_version bigint,p_quantity integer,p_safety integer)
returns jsonb language plpgsql security invoker set search_path=public as $$
declare item inventory_items;
begin
  if p_quantity is null or p_quantity<0 or p_safety is null or p_safety<0 then raise exception 'invalid_stock'; end if;
  select * into item from inventory_items where id=p_item for update;
  if item.id is null or not exists(select 1 from organization_members where organization_id=item.organization_id and user_id=p_user and role in ('owner','admin')) then raise exception 'inventory_access_denied'; end if;
  if item.source_kind<>'sellnexo' then raise exception 'inventory_source_protected'; end if;
  if item.version is distinct from p_expected_version then raise exception 'inventory_version_conflict'; end if;
  -- A physical shortage must be representable. Existing reservations remain held;
  -- availability becomes zero rather than silently dropping somebody's reservation.
  update inventory_items set on_hand=p_quantity,safety_stock=p_safety,version=version+1,updated_at=clock_timestamp()
    where id=p_item returning * into item;
  return to_jsonb(item);
end $$;

revoke all on function public.reserve_inventory(uuid,uuid,integer,text),
  public.resolve_inventory_reservation(uuid,uuid,text),public.adjust_inventory(uuid,uuid,bigint,integer,integer) from public,anon,authenticated;
grant execute on function public.reserve_inventory(uuid,uuid,integer,text),
  public.resolve_inventory_reservation(uuid,uuid,text),public.adjust_inventory(uuid,uuid,bigint,integer,integer) to service_role;
commit;
