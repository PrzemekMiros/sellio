-- The existing primary key indexes (namespace, record_key), including override joins.
create index if not exists app_records_catalog_store_idx on public.app_records
  (namespace, (split_part(record_key, ':', 2)), record_key) where record_key like 'product:%';
create index if not exists app_records_name_idx on public.app_records (namespace, lower(payload->>'name'));
create index if not exists app_records_sku_idx on public.app_records (namespace, lower(payload->>'sku'));
create index if not exists app_records_updated_at_idx on public.app_records (namespace, updated_at desc);

create or replace function public.catalog_values(v jsonb) returns text[]
language plpgsql immutable set search_path = public as $$
declare result text[] := '{}'; item jsonb;
begin
  if v is null or v = 'null'::jsonb then return result; end if;
  if jsonb_typeof(v) = 'array' then
    for item in select value from jsonb_array_elements(v) loop result := result || public.catalog_values(item); end loop;
  elsif jsonb_typeof(v) = 'object' then
    result := public.catalog_values(coalesce(v->'name', v->'label')) || public.catalog_values(coalesce(v->'options', v->'value'));
  else result := array[v #>> '{}']; end if;
  return result;
end $$;

create or replace function public.catalog_field(p jsonb, k text) returns jsonb
language plpgsql immutable set search_path = public as $$
declare v jsonb;
begin
  if k = 'manufacturer' then
    v := coalesce(nullif(p->'manufacturer','null'), nullif(p->'brand','null'), p->'brands');
    if cardinality(public.catalog_values(v)) > 0 then return v; end if;
    select jsonb_agg(coalesce(a->'options', a->'value')) into v
      from jsonb_array_elements(case when jsonb_typeof(p->'attributes')='array' then p->'attributes' else '[]' end) a
      where coalesce(a->>'name','') ~* '^(pa_)?(producent|marka|manufacturer|brand)$'
         or coalesce(a->>'slug','') ~* '^(pa_)?(producent|marka|manufacturer|brand)$';
    return v;
  elsif k = 'ean' then return coalesce(nullif(p->k,'null'), p->'global_unique_id');
  elsif k = 'price' then return coalesce(nullif(p->k,'null'), p->'regular_price');
  elsif k in ('weight','height','width','length') then return coalesce(nullif(p->k,'null'), p->'dimensions'->k);
  elsif k = 'categories' then return coalesce(nullif(p->k,'[]'),p->'category',p->'category_name',p->'categoryName',p->'category_path');
  end if;
  return p->k;
end $$;

create or replace function public.catalog_number(v jsonb) returns numeric
language plpgsql immutable set search_path = public as $$
begin
  return replace(nullif(trim(v #>> '{}'),''),',','.')::numeric;
exception when invalid_text_representation or numeric_value_out_of_range then return null;
end $$;

create or replace function public.catalog_matches(p jsonb, f jsonb) returns boolean
language plpgsql immutable set search_path = public as $$
declare k text; term text; vals text[]; n numeric; bound numeric;
begin
  foreach k in array array['tags','attributes','categories','manufacturer','supplier','name','id','ean','sku','asin','tax_rate','stock_location'] loop
    term := lower(trim(coalesce(f->>k,'')));
    if term = '' then continue; end if;
    vals := public.catalog_values(public.catalog_field(p,k));
    if k in ('categories','manufacturer','supplier') then
      if not exists(select 1 from unnest(vals) s where lower(trim(s)) = term) then return false; end if;
    elsif strpos(lower(array_to_string(vals,' ')), term) = 0 then return false;
    end if;
  end loop;
  foreach k in array array['stock_quantity','price','weight','height','width','length'] loop
    n := public.catalog_number(public.catalog_field(p,k));
    bound := public.catalog_number(f->(k||'_min'));
    if bound is not null and (n is null or n < bound) then return false; end if;
    bound := public.catalog_number(f->(k||'_max'));
    if bound is not null and (n is null or n > bound) then return false; end if;
  end loop;
  return true;
end $$;

-- Service-role only: the API verifies access to every requested store before calling.
create or replace function public.catalog_page(p_stores text[], p_search text default '',
  p_status text default '', p_stock text default '', p_filters jsonb default '{}',
  p_sort text default 'name', p_desc boolean default false, p_offset integer default 0,
  p_limit integer default 50) returns jsonb
language sql stable security invoker set search_path = public as $$
with catalog as materialized (
  select r.record_key, split_part(r.record_key, ':', 2) store_id,
    r.payload || coalesce(o.payload,'{}'::jsonb) p,
    greatest(r.updated_at,o.updated_at) updated_at
  from public.app_records r left join public.app_records o
    on o.namespace=r.namespace and o.record_key='product-override:'||substring(r.record_key from 9)
  where r.namespace='sellio-connector' and r.record_key like 'product:%'
    and split_part(r.record_key, ':', 2)=any(p_stores)
), filtered as materialized (
  select *, public.catalog_number(public.catalog_field(p,p_sort)) sort_number from catalog
  where (p_search='' or strpos(lower(coalesce(p->>'name','')||' '||coalesce(p->>'sku','')||' '||coalesce(p->>'id','')),lower(trim(p_search)))>0)
    and (p_status='' or p->>'status'=p_status)
    and (p_stock='' or (p_stock='unknown' and public.catalog_number(p->'stock_quantity') is null)
      or (p_stock='available' and public.catalog_number(p->'stock_quantity')>0)
      or (p_stock='empty' and public.catalog_number(p->'stock_quantity')<=0))
    and public.catalog_matches(p,p_filters)
), page as (
  select * from filtered order by
    case when p_sort in ('price','stock_quantity') and not p_desc then sort_number end asc nulls last,
    case when p_sort in ('price','stock_quantity') and p_desc then sort_number end desc nulls last,
    case when p_sort='updated_at' then updated_at end desc nulls last,
    lower(p->>'name'), record_key
  limit least(greatest(p_limit,1),50) offset greatest(p_offset,0)
), facets as (
  select k, coalesce(jsonb_agg(v order by v),'[]') vals from (
    select distinct k, v from catalog cross join unnest(array['categories','manufacturer','supplier']) k
    cross join lateral unnest(public.catalog_values(public.catalog_field(p,k))) v where trim(v)<>''
  ) values_by_key group by k
)
select jsonb_build_object('total',(select count(*) from filtered),'products',coalesce((
  select jsonb_agg(jsonb_build_object('id',p->'id','name',p->'name','sku',p->'sku',
    'price',p->'price','regular_price',p->'regular_price','stock_quantity',p->'stock_quantity',
    'status',p->'status','currency',p->'currency','store_id',store_id,
    'images',case when jsonb_typeof(p->'images')='array' and jsonb_array_length(p->'images')>0
      then jsonb_build_array(jsonb_build_object('url',p->'images'->0->'url')) else '[]'::jsonb end)) from page
),'[]'::jsonb),'facets',coalesce((select jsonb_object_agg(k,vals) from facets),'{}'::jsonb));
$$;
revoke all on function public.catalog_page(text[],text,text,text,jsonb,text,boolean,integer,integer) from public, anon, authenticated;
grant execute on function public.catalog_page(text[],text,text,text,jsonb,text,boolean,integer,integer) to service_role;

create or replace function public.catalog_product_details(p_store text, p_id text) returns jsonb
language sql stable security invoker set search_path = public as $$
with selected as (
  select r.payload || coalesce(o.payload,'{}'::jsonb) p from public.app_records r
  left join public.app_records o on o.namespace=r.namespace and o.record_key='product-override:'||p_store||':'||p_id
  where r.namespace='sellio-connector' and r.record_key='product:'||p_store||':'||p_id
), variants as (
  select r.payload || coalesce(o.payload,'{}'::jsonb) p from public.app_records r
  left join public.app_records o on o.namespace=r.namespace and o.record_key='product-override:'||substring(r.record_key from 9)
  where r.namespace='sellio-connector' and r.record_key like 'product:%'
    and split_part(r.record_key,':',2)=p_store and r.payload->>'parent_id'=p_id
)
select jsonb_build_object('product',(select p from selected),'variants',coalesce((select jsonb_agg(p) from variants),'[]'::jsonb));
$$;
revoke all on function public.catalog_product_details(text,text) from public, anon, authenticated;
grant execute on function public.catalog_product_details(text,text) to service_role;
