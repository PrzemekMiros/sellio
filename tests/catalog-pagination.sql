-- Run against an isolated database after the app_records and catalog migrations.
begin;
insert into public.app_records(namespace,record_key,payload)
select 'sellio-connector','product:test-a:'||i,jsonb_build_object('id',i::text,'name','Product '||lpad(i::text,3,'0'),
 'sku','SKU-'||i,'regular_price',i::text,'stock_quantity',i,'status','publish',
 'description',repeat('long description ',100),'categories',jsonb_build_array(jsonb_build_object('name','Category')),
 'images',jsonb_build_array(jsonb_build_object('url','https://example.invalid/1'),jsonb_build_object('url','https://example.invalid/2')))
from generate_series(1,120) i;
insert into public.app_records(namespace,record_key,payload) values
 ('sellio-connector','product-override:test-a:120','{"name":"Override","sku":"NEW-SKU","price":"0.5","description":"edited"}'),
 ('sellio-connector','product:test-b:foreign','{"id":"foreign","name":"Private"}'),
 ('sellio-connector','product:test-a:variant','{"id":"variant","parent_id":"120","name":"Variant","price":"invalid"}');
do $$
declare result jsonb; second jsonb; issue_key text;
begin
 result := public.catalog_page(array['test-a']);
 if (result->>'total')::int <> 121 or jsonb_array_length(result->'products') <> 50 then raise exception 'page size/count'; end if;
 if result->'products'->0 ? 'description' then raise exception 'heavy list payload'; end if;
 if jsonb_array_length(result->'products'->0->'images') <> 1 then raise exception 'thumbnail projection'; end if;
 second := public.catalog_page(array['test-a'],p_offset=>50);
 if exists(select 1 from jsonb_array_elements(result->'products') a join jsonb_array_elements(second->'products') b on a->>'id'=b->>'id') then raise exception 'page overlap'; end if;
 result := public.catalog_page(array['test-a'],p_search=>'NEW-SKU');
 if (result->>'total')::int <> 1 or result->'products'->0->>'id'<>'120' then raise exception 'override search'; end if;
 result := public.catalog_page(array['test-a'],p_sort=>'price');
 if result->'products'->0->>'id'<>'120' then raise exception 'global numeric sort'; end if;
 result := public.catalog_page(array['test-a'],p_sort=>'price',p_desc=>true);
 if result->'products'->0->>'id'<>'119' then raise exception 'descending numeric sort'; end if;
 result := public.catalog_page(array['test-a'],p_filters=>'{"price_max":1,"categories":"Category"}');
 if (result->>'total')::int <> 2 then raise exception 'merged filters'; end if;
 result := public.catalog_page(array['test-a'],p_search=>'no match');
 if (result->>'total')::int <> 0 or result->'products'<>'[]'::jsonb then raise exception 'empty result'; end if;
 result := public.catalog_page(array['test-a'],p_offset=>500);
 if (result->>'total')::int <> 121 or result->'products'<>'[]'::jsonb then raise exception 'empty page total'; end if;
 result := public.catalog_page(array['test-a'],p_limit=>2000);
 if jsonb_array_length(result->'products')<>50 then raise exception 'limit cap'; end if;
 result := public.catalog_product_details('test-a','120');
 if result->'product'->>'description'<>'edited' or jsonb_array_length(result->'product'->'images')<>2 or jsonb_array_length(result->'variants')<>1 then raise exception 'full details'; end if;
 result := public.catalog_product_details('test-b','120');
 if result->'product'<>'null'::jsonb then raise exception 'cross-store details'; end if;
 result := public.catalog_quality(array['test-a']);
 if result <> '{"total":121,"affected":121,"counts":{"sku":1,"ean":121,"dimensions":121,"weight":121,"image":1,"description":1,"price":1}}'::jsonb then raise exception 'quality %', result; end if;
 result := public.catalog_page(array['test-a'],p_filters=>'{"issue":"sku"}');
 if result->>'total' <> '1' or result#>>'{products,0,id}' <> 'variant' then raise exception 'quality filter'; end if;
 update public.app_records set payload = payload || '{"sku":" ","weight":"1,5","global_unique_id":"12345678","dimensions":{"length":1,"height":3,"width":2}}' where record_key='product:test-a:120';
 if (public.catalog_quality(array['test-a']) ->> 'affected')::int <> 120 then raise exception 'override and fallback fields'; end if;
 foreach issue_key in array array['sku','ean','weight','dimensions','price','image','description'] loop
   result := public.catalog_page(array['test-a'],p_filters=>jsonb_build_object('issue',issue_key));
   if result->>'total' is distinct from public.catalog_quality(array['test-a'])->'counts'->>issue_key
      or exists (select 1 from jsonb_array_elements(result->'products') p where p->>'id'='120')
   then raise exception 'wrong results for %', issue_key; end if;
 end loop;
 if public.catalog_issues('{"description":"<p>&nbsp;</p>","weight":0,"price":-1,"dimensions":{"width":2}}') @> array['description','dimensions','price','weight'] is not true then raise exception 'invalid fields'; end if;
 if has_function_privilege('authenticated','public.catalog_quality(text[])','execute') then raise exception 'quality RPC permission'; end if;
 if has_function_privilege('authenticated','public.catalog_page(text[],text,text,text,jsonb,text,boolean,integer,integer)','execute') then raise exception 'client RPC permission'; end if;
end $$;
rollback;
