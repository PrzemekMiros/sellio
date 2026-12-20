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
    and (p_filters='{}'::jsonb or public.catalog_matches(p,p_filters))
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

