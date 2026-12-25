begin;

create table public.subiekt_inventory_sync (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  store_id text not null,
  product_id text not null check (product_id ~ '^[0-9]{1,12}$'),
  item_id uuid not null,
  sku text not null default '',
  last_synced_stock integer not null check (last_synced_stock >= 0),
  last_subiekt_stock integer not null check (last_subiekt_stock >= 0),
  status text not null default 'synced' check (status in ('synced', 'conflict')),
  conflict_subiekt integer check (conflict_subiekt >= 0),
  conflict_sellnexo integer check (conflict_sellnexo >= 0),
  updated_at timestamptz not null default clock_timestamp(),
  primary key (organization_id, store_id, product_id),
  unique (organization_id, item_id),
  foreign key (organization_id, item_id) references public.inventory_items(organization_id, id) on delete cascade
);

create index subiekt_inventory_sync_store on public.subiekt_inventory_sync(organization_id, store_id, product_id);
alter table public.subiekt_inventory_sync enable row level security;
revoke all on public.subiekt_inventory_sync from public, anon, authenticated;
grant all on public.subiekt_inventory_sync to service_role;

create function public.reconcile_subiekt_inventory(p_organization_id uuid, p_store_id text, p_items jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
  v_row jsonb;
  v_product_id text;
  v_source_ref text;
  v_name text;
  v_sku text;
  v_stock numeric;
  v_seen text[] := array[]::text[];
  v_item public.inventory_items%rowtype;
  v_link public.subiekt_inventory_sync%rowtype;
  v_local_changed boolean;
  v_subiekt_changed boolean;
  v_commands jsonb := '[]'::jsonb;
  v_conflicts jsonb := '[]'::jsonb;
  v_accepted integer := 0;
begin
  if p_organization_id is null or p_store_id is null or p_store_id !~ '^sgt_[a-f0-9]{18}$'
     or p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'invalid_subiekt_inventory_batch' using errcode='22023';
  end if;
  if jsonb_array_length(p_items) > 100 then raise exception 'invalid_subiekt_inventory_batch' using errcode='22023'; end if;
  if not exists(select 1 from public.stores where organization_id=p_organization_id and external_id=p_store_id and provider='subiekt') then
    raise exception 'subiekt_store_access_denied' using errcode='42501';
  end if;

  for v_row in select value from jsonb_array_elements(p_items) loop
    v_product_id := v_row->>'id';
    v_name := trim(v_row->>'name');
    v_sku := coalesce(trim(v_row->>'sku'), '');
    begin v_stock := (v_row->>'stock')::numeric;
    exception when others then raise exception 'invalid_subiekt_stock' using errcode='22023'; end;
    if v_product_id is null or v_product_id !~ '^[0-9]{1,12}$' or v_product_id = any(v_seen)
       or v_name is null or length(v_name) not between 1 and 500 or length(v_sku)=0 or length(v_sku) > 100
       or v_stock is null or v_stock < 0 or v_stock > 2147483647 or v_stock <> trunc(v_stock) then
      raise exception 'invalid_subiekt_inventory_item' using errcode='22023';
    end if;
    v_seen := array_append(v_seen, v_product_id);
    v_source_ref := 'subiekt:' || p_store_id || ':' || v_product_id;

    insert into public.inventory_items(organization_id, source_kind, source_ref, name, on_hand)
      values(p_organization_id, 'external', v_source_ref, v_name, v_stock::integer)
      on conflict (organization_id, source_kind, source_ref) do nothing;
    select * into v_item from public.inventory_items
      where organization_id=p_organization_id and source_kind='external' and source_ref=v_source_ref for update;
    if not found then raise exception 'subiekt_inventory_item_missing' using errcode='P0002'; end if;
    if v_item.name is distinct from v_name then
      update public.inventory_items set name=v_name, version=version+1, updated_at=clock_timestamp()
        where id=v_item.id returning * into v_item;
    end if;

    select * into v_link from public.subiekt_inventory_sync
      where organization_id=p_organization_id and store_id=p_store_id and product_id=v_product_id for update;
    if not found then
      if v_item.on_hand = v_stock::integer then
        insert into public.subiekt_inventory_sync(organization_id,store_id,product_id,item_id,sku,last_synced_stock,last_subiekt_stock)
          values(p_organization_id,p_store_id,v_product_id,v_item.id,v_sku,v_stock::integer,v_stock::integer);
      else
        insert into public.subiekt_inventory_sync(organization_id,store_id,product_id,item_id,sku,last_synced_stock,last_subiekt_stock,status,conflict_subiekt,conflict_sellnexo)
          values(p_organization_id,p_store_id,v_product_id,v_item.id,v_sku,v_stock::integer,v_stock::integer,'conflict',v_stock::integer,v_item.on_hand);
        v_conflicts := v_conflicts || jsonb_build_array(jsonb_build_object('id',v_product_id,'sku',v_sku,'name',v_name,'subiekt_stock',v_stock::integer,'sellnexo_stock',v_item.on_hand));
      end if;
      v_accepted := v_accepted + 1;
      continue;
    end if;

    if v_link.status = 'conflict' then
      update public.subiekt_inventory_sync set sku=v_sku, last_subiekt_stock=v_stock::integer,
        conflict_subiekt=v_stock::integer, conflict_sellnexo=v_item.on_hand, updated_at=clock_timestamp()
        where organization_id=p_organization_id and store_id=p_store_id and product_id=v_product_id;
      v_conflicts := v_conflicts || jsonb_build_array(jsonb_build_object('id',v_product_id,'sku',v_sku,'name',v_name,'subiekt_stock',v_stock::integer,'sellnexo_stock',v_item.on_hand));
      v_accepted := v_accepted + 1;
      continue;
    end if;

    v_local_changed := v_item.on_hand <> v_link.last_synced_stock;
    v_subiekt_changed := v_stock::integer <> v_link.last_synced_stock;
    if v_local_changed and v_subiekt_changed and v_item.on_hand <> v_stock::integer then
      update public.subiekt_inventory_sync set sku=v_sku, last_subiekt_stock=v_stock::integer, status='conflict',
        conflict_subiekt=v_stock::integer, conflict_sellnexo=v_item.on_hand, updated_at=clock_timestamp()
        where organization_id=p_organization_id and store_id=p_store_id and product_id=v_product_id;
      v_conflicts := v_conflicts || jsonb_build_array(jsonb_build_object('id',v_product_id,'sku',v_sku,'name',v_name,'subiekt_stock',v_stock::integer,'sellnexo_stock',v_item.on_hand));
    elsif v_local_changed and v_subiekt_changed then
      update public.subiekt_inventory_sync set sku=v_sku, last_synced_stock=v_stock::integer,
        last_subiekt_stock=v_stock::integer, updated_at=clock_timestamp()
        where organization_id=p_organization_id and store_id=p_store_id and product_id=v_product_id;
    elsif v_subiekt_changed then
      update public.inventory_items set on_hand=v_stock::integer, version=version+1, updated_at=clock_timestamp()
        where id=v_item.id;
      update public.subiekt_inventory_sync set sku=v_sku, last_synced_stock=v_stock::integer,
        last_subiekt_stock=v_stock::integer, status='synced', conflict_subiekt=null, conflict_sellnexo=null, updated_at=clock_timestamp()
        where organization_id=p_organization_id and store_id=p_store_id and product_id=v_product_id;
    elsif v_local_changed then
      update public.subiekt_inventory_sync set sku=v_sku, last_subiekt_stock=v_stock::integer, updated_at=clock_timestamp()
        where organization_id=p_organization_id and store_id=p_store_id and product_id=v_product_id;
      v_commands := v_commands || jsonb_build_array(jsonb_build_object('id',v_product_id,'sku',v_sku,'name',v_name,
        'expected_external_stock',v_stock::integer,'target_stock',v_item.on_hand));
    else
      update public.subiekt_inventory_sync set sku=v_sku, last_subiekt_stock=v_stock::integer, updated_at=clock_timestamp()
        where organization_id=p_organization_id and store_id=p_store_id and product_id=v_product_id;
    end if;
    v_accepted := v_accepted + 1;
  end loop;

  return jsonb_build_object('accepted',v_accepted,'commands',v_commands,'conflicts',v_conflicts);
end $$;

create function public.preview_subiekt_inventory(p_organization_id uuid,p_store_id text,p_items jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
  v_row jsonb; v_product_id text; v_source_ref text; v_name text; v_sku text; v_stock numeric;
  v_seen text[] := array[]::text[]; v_item public.inventory_items%rowtype; v_link public.subiekt_inventory_sync%rowtype;
  v_local_changed boolean; v_subiekt_changed boolean; v_accepted integer:=0;
  v_seed jsonb:='[]'::jsonb; v_inbound jsonb:='[]'::jsonb; v_commands jsonb:='[]'::jsonb; v_conflicts jsonb:='[]'::jsonb;
begin
  if p_organization_id is null or p_store_id is null or p_store_id !~ '^sgt_[a-f0-9]{18}$'
     or p_items is null or jsonb_typeof(p_items)<>'array' then
    raise exception 'invalid_subiekt_inventory_batch' using errcode='22023';
  end if;
  if jsonb_array_length(p_items)>100 then raise exception 'invalid_subiekt_inventory_batch' using errcode='22023'; end if;
  if not exists(select 1 from public.stores where organization_id=p_organization_id and external_id=p_store_id and provider='subiekt') then
    raise exception 'subiekt_store_access_denied' using errcode='42501';
  end if;
  for v_row in select value from jsonb_array_elements(p_items) loop
    v_product_id:=v_row->>'id'; v_name:=trim(v_row->>'name'); v_sku:=coalesce(trim(v_row->>'sku'),'');
    begin v_stock:=(v_row->>'stock')::numeric; exception when others then raise exception 'invalid_subiekt_stock' using errcode='22023'; end;
    if v_product_id is null or v_product_id !~ '^[0-9]{1,12}$' or v_product_id=any(v_seen)
       or v_name is null or length(v_name) not between 1 and 500 or length(v_sku)=0 or length(v_sku)>100
       or v_stock is null or v_stock<0 or v_stock>2147483647 or v_stock<>trunc(v_stock) then
      raise exception 'invalid_subiekt_inventory_item' using errcode='22023';
    end if;
    v_seen:=array_append(v_seen,v_product_id); v_source_ref:='subiekt:'||p_store_id||':'||v_product_id;
    select * into v_item from public.inventory_items where organization_id=p_organization_id and source_kind='external' and source_ref=v_source_ref;
    if not found then
      v_seed:=v_seed||jsonb_build_array(jsonb_build_object('id',v_product_id,'sku',v_sku,'name',v_name,'stock',v_stock::integer));
      v_accepted:=v_accepted+1; continue;
    end if;
    select * into v_link from public.subiekt_inventory_sync where organization_id=p_organization_id and store_id=p_store_id and product_id=v_product_id;
    if not found then
      if v_item.on_hand<>v_stock::integer then
        v_conflicts:=v_conflicts||jsonb_build_array(jsonb_build_object('id',v_product_id,'sku',v_sku,'name',v_name,'subiekt_stock',v_stock::integer,'sellnexo_stock',v_item.on_hand));
      end if;
      v_accepted:=v_accepted+1; continue;
    end if;
    if v_link.status='conflict' then
      v_conflicts:=v_conflicts||jsonb_build_array(jsonb_build_object('id',v_product_id,'sku',v_sku,'name',v_name,'subiekt_stock',v_stock::integer,'sellnexo_stock',v_item.on_hand));
      v_accepted:=v_accepted+1; continue;
    end if;
    v_local_changed:=v_item.on_hand<>v_link.last_synced_stock;
    v_subiekt_changed:=v_stock::integer<>v_link.last_synced_stock;
    if v_local_changed and v_subiekt_changed and v_item.on_hand<>v_stock::integer then
      v_conflicts:=v_conflicts||jsonb_build_array(jsonb_build_object('id',v_product_id,'sku',v_sku,'name',v_name,'subiekt_stock',v_stock::integer,'sellnexo_stock',v_item.on_hand));
    elsif v_local_changed and v_subiekt_changed then
      null;
    elsif v_subiekt_changed then
      v_inbound:=v_inbound||jsonb_build_array(jsonb_build_object('id',v_product_id,'sku',v_sku,'name',v_name,'current_stock',v_item.on_hand,'target_stock',v_stock::integer));
    elsif v_local_changed then
      v_commands:=v_commands||jsonb_build_array(jsonb_build_object('id',v_product_id,'sku',v_sku,'name',v_name,'expected_external_stock',v_stock::integer,'target_stock',v_item.on_hand));
    end if;
    v_accepted:=v_accepted+1;
  end loop;
  return jsonb_build_object('accepted',v_accepted,'seed_sellnexo',v_seed,'update_sellnexo',v_inbound,'commands',v_commands,'conflicts',v_conflicts);
end $$;

create function public.list_subiekt_inventory(p_user uuid, p_store_id text,p_limit integer default 50,p_offset integer default 0,p_status text default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_org uuid; v_result jsonb; v_total integer;
begin
  if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset<0
     or (p_status is not null and p_status not in ('synced','pending_to_subiekt','conflict')) then
    raise exception 'invalid_subiekt_inventory_page' using errcode='22023';
  end if;
  select s.organization_id into v_org from public.stores s
    join public.organization_members m on m.organization_id=s.organization_id
    where s.external_id=p_store_id and s.provider='subiekt' and m.user_id=p_user
    order by s.organization_id limit 1;
  if v_org is null then raise exception 'subiekt_store_access_denied' using errcode='42501'; end if;
  select count(*)::integer into v_total
  from public.subiekt_inventory_sync sync
  join public.inventory_items item on item.organization_id=sync.organization_id and item.id=sync.item_id
  where sync.organization_id=v_org and sync.store_id=p_store_id
    and (p_status is null
      or (p_status='conflict' and sync.status='conflict')
      or (p_status='pending_to_subiekt' and sync.status<>'conflict' and item.on_hand<>sync.last_synced_stock)
      or (p_status='synced' and sync.status<>'conflict' and item.on_hand=sync.last_synced_stock));
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',page.product_id,'item_id',page.item_id,'sku',page.sku,'name',page.name,'on_hand',page.on_hand,
    'reserved',page.reserved,'safety_stock',page.safety_stock,'available',page.available,'version',page.version,
    'last_synced_stock',page.last_synced_stock,'last_subiekt_stock',page.last_subiekt_stock,
    'status',page.status,'conflict_subiekt',page.conflict_subiekt,'conflict_sellnexo',page.conflict_sellnexo
  ) order by page.sku,page.product_id),'[]'::jsonb)
  into v_result
  from (
    select sync.product_id,sync.item_id,sync.sku,item.name,item.on_hand,item.reserved,item.safety_stock,item.available,item.version,
      sync.last_synced_stock,sync.last_subiekt_stock,sync.conflict_subiekt,sync.conflict_sellnexo,
      case when sync.status='conflict' then 'conflict' when item.on_hand<>sync.last_synced_stock then 'pending_to_subiekt' else 'synced' end as status
    from public.subiekt_inventory_sync sync
    join public.inventory_items item on item.organization_id=sync.organization_id and item.id=sync.item_id
    where sync.organization_id=v_org and sync.store_id=p_store_id
      and (p_status is null
        or (p_status='conflict' and sync.status='conflict')
        or (p_status='pending_to_subiekt' and sync.status<>'conflict' and item.on_hand<>sync.last_synced_stock)
        or (p_status='synced' and sync.status<>'conflict' and item.on_hand=sync.last_synced_stock))
    order by sync.sku,sync.product_id limit p_limit offset p_offset
  ) page;
  return jsonb_build_object('items',v_result,'total',v_total);
end $$;

create function public.adjust_subiekt_inventory(p_user uuid,p_item uuid,p_expected_version bigint,p_quantity integer,p_safety integer)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_item public.inventory_items%rowtype;
begin
  if p_quantity is null or p_quantity<0 or p_safety is null or p_safety<0 then raise exception 'invalid_stock' using errcode='22023'; end if;
  select * into v_item from public.inventory_items where id=p_item for update;
  if v_item.id is null or not exists(select 1 from public.organization_members where organization_id=v_item.organization_id and user_id=p_user and role in ('owner','admin')) then
    raise exception 'inventory_access_denied' using errcode='42501';
  end if;
  if v_item.source_kind<>'external' or not exists(select 1 from public.subiekt_inventory_sync where organization_id=v_item.organization_id and item_id=v_item.id) then
    raise exception 'inventory_source_protected' using errcode='42501';
  end if;
  if v_item.version is distinct from p_expected_version then raise exception 'inventory_version_conflict' using errcode='40001'; end if;
  if exists(select 1 from public.subiekt_inventory_sync where organization_id=v_item.organization_id and item_id=v_item.id and status='conflict') then
    raise exception 'subiekt_stock_conflict_pending' using errcode='40001';
  end if;
  update public.inventory_items set on_hand=p_quantity,safety_stock=p_safety,version=version+1,updated_at=clock_timestamp()
    where id=v_item.id returning * into v_item;
  return to_jsonb(v_item);
end $$;

create function public.resolve_subiekt_inventory_conflict(p_user uuid,p_item uuid,p_expected_version bigint,p_expected_subiekt integer,p_expected_sellnexo integer,p_winner text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_item public.inventory_items%rowtype; v_link public.subiekt_inventory_sync%rowtype;
begin
  if p_winner is null or p_winner not in ('subiekt','sellnexo') then raise exception 'invalid_subiekt_stock_resolution' using errcode='22023'; end if;
  select * into v_item from public.inventory_items where id=p_item for update;
  if v_item.id is null or not exists(select 1 from public.organization_members where organization_id=v_item.organization_id and user_id=p_user and role in ('owner','admin')) then
    raise exception 'inventory_access_denied' using errcode='42501';
  end if;
  if v_item.version is distinct from p_expected_version then raise exception 'inventory_version_conflict' using errcode='40001'; end if;
  select * into v_link from public.subiekt_inventory_sync where organization_id=v_item.organization_id and item_id=v_item.id for update;
  if not found or v_link.status<>'conflict' or v_item.on_hand<>p_expected_sellnexo or v_link.conflict_subiekt is distinct from p_expected_subiekt then
    raise exception 'subiekt_stock_conflict_stale' using errcode='40001';
  end if;
  if p_winner='subiekt' then
    update public.inventory_items set on_hand=p_expected_subiekt,version=version+1,updated_at=clock_timestamp()
      where id=v_item.id returning * into v_item;
  end if;
  update public.subiekt_inventory_sync set last_synced_stock=p_expected_subiekt,last_subiekt_stock=p_expected_subiekt,
    status='synced',conflict_subiekt=null,conflict_sellnexo=null,updated_at=clock_timestamp()
    where organization_id=v_item.organization_id and item_id=v_item.id;
  return to_jsonb(v_item);
end $$;

revoke all on function public.reconcile_subiekt_inventory(uuid,text,jsonb),
  public.preview_subiekt_inventory(uuid,text,jsonb),
  public.list_subiekt_inventory(uuid,text,integer,integer,text),
  public.adjust_subiekt_inventory(uuid,uuid,bigint,integer,integer),
  public.resolve_subiekt_inventory_conflict(uuid,uuid,bigint,integer,integer,text)
  from public,anon,authenticated;
grant execute on function public.reconcile_subiekt_inventory(uuid,text,jsonb),
  public.preview_subiekt_inventory(uuid,text,jsonb),
  public.list_subiekt_inventory(uuid,text,integer,integer,text),
  public.adjust_subiekt_inventory(uuid,uuid,bigint,integer,integer),
  public.resolve_subiekt_inventory_conflict(uuid,uuid,bigint,integer,integer,text)
  to service_role;

commit;
