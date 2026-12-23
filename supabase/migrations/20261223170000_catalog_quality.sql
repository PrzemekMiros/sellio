-- Shared by the dashboard totals and the paginated catalog.
create or replace function public.catalog_issues(p jsonb) returns text[]
language plpgsql immutable set search_path = public as $$
declare issues text[] := '{}'; k text; n numeric;
begin
  if coalesce(public.catalog_field(p,'ean') #>> '{}','') !~ '[^[:space:]]' then issues := array_append(issues,'ean'); end if;
  if coalesce(p->>'sku','') !~ '[^[:space:]]' then issues := array_append(issues,'sku'); end if;
  foreach k in array array['weight','price','length','width','height'] loop
    n := public.catalog_number(public.catalog_field(p,k));
    if n is null or n <= 0 or n >= 'Infinity'::numeric then
      if k in ('length','width','height') then
        issues := array_append(issues,'dimensions');
        exit;
      end if;
      issues := array_append(issues,k);
    end if;
  end loop;
  if not exists (
    select 1 from jsonb_array_elements(case when jsonb_typeof(p->'images')='array' then p->'images' else '[]' end) i
    where coalesce(i->>'url', i->>'src','') ~ '[^[:space:]]'
  ) then issues := array_append(issues,'image'); end if;
  if regexp_replace(coalesce(p->>'description','') || ' ' || coalesce(p->>'short_description',''),
    '<[^>]*>|&nbsp;|&#160;','','gi') !~ '[^[:space:] ]' then issues := array_append(issues,'description'); end if;
  return issues;
end $$;

create or replace function public.catalog_quality(p_stores text[]) returns jsonb
language sql stable security invoker set search_path = public as $$
with checked as materialized (
  select public.catalog_issues(r.payload || coalesce(o.payload,'{}'::jsonb)) issues
  from public.app_records r left join public.app_records o
    on o.namespace=r.namespace and o.record_key='product-override:'||substring(r.record_key from 9)
  where r.namespace='sellio-connector' and r.record_key like 'product:%'
    and split_part(r.record_key, ':', 2)=any(p_stores)
), counts as (
  select issue, count(*) n from checked cross join lateral unnest(issues) issue group by issue
)
select jsonb_build_object('total',count(*),'affected',count(*) filter(where cardinality(issues)>0),
  'counts',coalesce((select jsonb_object_agg(issue,n) from counts),'{}'::jsonb)) from checked;
$$;

revoke all on function public.catalog_quality(text[]), public.catalog_issues(jsonb) from public, anon, authenticated;
grant execute on function public.catalog_quality(text[]), public.catalog_issues(jsonb) to service_role;

create or replace function public.catalog_matches(p jsonb, f jsonb) returns boolean
language plpgsql immutable set search_path = public as $$
declare k text; term text; vals text[]; n numeric; bound numeric;
begin
  if coalesce(f->>'issue','') <> '' then
    if not ((f->>'issue') = any(public.catalog_issues(p))) then return false; end if;
    if f - 'issue' = '{}'::jsonb then return true; end if;
  end if;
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
