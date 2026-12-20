// Regression suite adapted from the user-supplied Sellnexo retest of 289aea3b (2026-12-20).
// Adds positive cases and updates synthetic PrestaShop fixtures to the 1.1.2 manifest contract.
// Run with npm run test:audit. No live providers or customer data.
// Całość działa na danych syntetycznych. Brak połączeń ze sklepem, Supabase i Allegro.
import { test, mock, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { normalizeDraft } from '../src/lib/allegro-drafts.ts';
import { parseProductCSV } from '../src/lib/csv-products.ts';
import { normalizePackingOrder, applyPackingCommand, initialPackingState } from '../src/lib/packing.ts';

import {createHash} from 'node:crypto';
const user = '00000000-0000-4000-8000-000000000001';
const records = new Map();
const store = {
  get: async k => records.get(k) ?? null,
  getMany: async keys => new Map(keys.filter(k=>records.has(k)).map(k=>[k,records.get(k)])),
  getWithMetadata: async k => records.has(k) ? {data:records.get(k),etag:'v1'} : null,
  setJSON: async (k,v) => { records.set(k,v); return {modified:true}; },
  list: async ({prefix}) => ({blobs:[...records.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))})
};
mock.module('../backend/lib/app-store.ts', {namedExports:{getStore:()=>store}});
Object.assign(process.env,{PUBLIC_SUPABASE_URL:'https://db.invalid',PUBLIC_SUPABASE_PUBLISHABLE_KEY:'test',
  SUPABASE_URL:'https://db.invalid',SUPABASE_SECRET_KEY:'sb_secret_fixture'});
const {normalizeAllegroOrder,importAllegroOrders} = await import('../backend/lib/allegro-orders.ts');
const {failurePolicy} = await import('../backend/lib/job-runner.ts');
const {runOperation,enqueueOperation} = await import('../backend/lib/operation-jobs.ts');
const {contentVersion} = await import('../backend/lib/allegro-management.ts');
const {default:admin} = await import('../backend/handlers/admin.mts');

const db = new PGlite({extensions:{pgcrypto}});
const sql = async (q,args=[]) => (await db.query(q,args)).rows;
const oldFetch=globalThis.fetch;
let catalog = () => { throw new Error('Nieoczekiwane żądanie katalogu'); };
before(async ()=>{
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create schema storage; create table storage.buckets(id text primary key,name text not null unique,public boolean default false,
      file_size_limit bigint,allowed_mime_types text[]);`);
  const dir=new URL('../supabase/migrations/', import.meta.url);
  for(const name of (await readdir(dir)).filter(n=>n.endsWith('.sql')).sort()){
    try { await db.exec(await readFile(new URL(name,dir),'utf8')); }
    catch (e) { throw new Error(name+' / '+e.message); }
  }
  await sql('insert into auth.users(id,email) values ($1,$2)',[user,'audit@example.invalid']);
  globalThis.fetch=async (input,init={})=>{
    const url=new URL(String(input));
    if(url.hostname==='shop.invalid') return catalog(url);
    assert.equal(url.hostname,'db.invalid');
    if(url.pathname==='/auth/v1/user') return Response.json({id:user});
    if (url.pathname.endsWith('/organization_members')) {
      const org=url.searchParams.get('organization_id')?.slice(3);
      if(org) return Response.json(await sql('select organization_id,user_id,role from organization_members where organization_id=$1',[org]));
      return Response.json(await sql('select organization_id,role from organization_members where user_id=$1',[url.searchParams.get('user_id').slice(3)]));
    }
    if (url.pathname.endsWith('/stores')) {
      const params=[url.searchParams.get('organization_id').slice(3),url.searchParams.get('external_id').slice(3)];
      if(init.method==='DELETE') {
        await sql('delete from stores where organization_id=$1 and external_id=$2',params);
        return new Response(null,{status:204});
      }
      return Response.json(await sql('select id,organization_id from stores where organization_id=$1 and external_id=$2',params));
    }
    if(url.pathname.endsWith('/job_inputs')) return Response.json(await sql('select input from job_inputs where job_id=$1',[url.searchParams.get('job_id').slice(3)]));
    if(url.pathname.endsWith('/integration_product_sync')) {
      assert.equal(init.method || 'GET', 'GET');
      assert.equal(url.searchParams.get('select'), 'enabled');
      return Response.json(await sql('select enabled from integration_product_sync where namespace=$1 and record_key=$2',
        [url.searchParams.get('namespace').slice(3), url.searchParams.get('record_key').slice(3)]));
    }
    const rpc=url.pathname.split('/').at(-1);
    assert.ok(['enqueue_operation','operation_job_guard','operation_checkpoint','complete_operation','finish_operation','catalog_job_page'].includes(rpc),rpc);
    const args=JSON.parse(init.body);
    const params=Object.keys(args).map((key,i)=>{assert.match(key,/^p_[a-z_]+$/);return key+'=> $'+(i+1);});
    // PostgREST przedstawia konflikt SQL w komunikacie odpowiedzi HTTP.
    let result;
    try {
      result=await sql('select '+rpc+'('+params.join(',')+') as data',Object.values(args).map(v=>typeof v==='object'&&v!==null?JSON.stringify(v):v));
    } catch (e) {
      if(e.code==='P0001')return Response.json({code:e.code,message:e.message},{status:400});
      throw e;
    }
    return rpc==='enqueue_operation'?Response.json(result[0].data):new Response(null,{status:204});
  };
});
after(async ()=>{ globalThis.fetch=oldFetch; await db.close(); });
const checkout=(status,provider='SELLER')=>normalizePackingOrder(normalizeAllegroOrder({
  id:'ord',status,fulfillment:{status:'NEW',provider:{id:provider}},lineItems:[{id:'p',quantity:1,offer:{name:'Lampa'}}]
}));
test('Kontrola / zamówienie gotowe do realizacji sprzedawcy wchodzi do kolejki',()=>{
  assert.equal(checkout('READY_FOR_PROCESSING').eligible,true);
});
for (const status of ['BOUGHT','FILLED_IN','CANCELLED']){
  test('01 / pakowanie pomija Allegro '+status+' przy fulfillment NEW',()=>assert.equal(checkout(status).eligible,false));
}
test('01 / pakowanie sprzedawcy pomija zamówienia obsługiwane przez magazyn Allegro',()=>{
  assert.equal(checkout('READY_FOR_PROCESSING','ALLEGRO').eligible,false);
});
test('01 / anulowanie między otwarciem a zatwierdzeniem blokuje ukończenie',()=>{
  const ready=checkout('READY_FOR_PROCESSING'), session='operator1';
  const state=applyPackingCommand(initialPackingState(),[ready],{action:'claim',orderId:'ord',revision:0,session},user);
  assert.throws(()=>applyPackingCommand(state,[checkout('CANCELLED')],{action:'complete',orderId:'ord',revision:1,session,
    snapshot:ready.snapshot,counts:{[ready.items[0].id]:1}},user));
});
test('04 / trwałe 404 starego formularza nie może blokować następnego zdarzenia po scaleniu',async()=>{
  records.clear();
  const events=['old','new'].map((id,i)=>({id:String(i+1),type:i?'READY_FOR_PROCESSING':'FILLED_IN',
    order:{checkoutForm:{id},lineItems:[{id:'shared'}]}}));
  const service={status:async()=>({connected:true,account:{id:'seller'}}),api:async(_,path)=>{
    if(path.includes('/events?')) return Response.json({events:events.slice(Number(new URL(path,'https://api.invalid').searchParams.get('from')||0))});
    if(path.endsWith('/old')) return Response.json({errors:[{code:'NOT_FOUND'}]},{status:404});
    if(path.endsWith('/new')) return Response.json({id:'new',status:'READY_FOR_PROCESSING',lineItems:[{id:'shared',quantity:1}]});
    throw new Error(path);
  }};
  const results=[];
  for(let i=0;i<2;i++){
    try { await importAllegroOrders(service,'owner',{strict:true,guard:()=>{},sellerId:'seller',checkpoint:{snapshotDone:true},
      write:async(k,v)=>records.set(k,v)}); }
    catch(e){results.push([e.status,failurePolicy(e,{attempts:1,retry_safe:true}).status]);}
  }
  assert.ok(records.has('order:owner:seller:new'),'Brak drugiego zamówienia, próby '+JSON.stringify(results));
});
const request=async path=>admin(new Request('https://oms.invalid/v1/admin/'+path,{headers:{authorization:'Bearer fixture'}}));
const register=async(id,provider)=>sql("insert into stores(organization_id,provider,name,external_id) select organization_id,$2,$1,$1 from organization_members where user_id=$3",[id,provider,user]);
async function seedShop(id,provider){
  await register(id,provider);
  const item={owner_id:user,metadata:{platform:provider,name:'Test'}};
  records.set('store:'+id,item);
  await sql("select write_app_record('sellio-connector',$1,$2::jsonb)",['store:'+id,JSON.stringify(item)]);
}
async function lateEvents(){
  records.clear();await seedShop('woo','woocommerce');
  for(const [status,version] of [['cancelled',2],['processing',1]]){
    const time=n=>'2026-01-01T10:0'+n+':00Z';
    const event={event_id:status,store_id:'woo',event_type:'order.updated',occurred_at:time(version),data:{id:'42',status,modified_at:time(version),items:[{id:'a',quantity:1}]}};
    await sql("select ingest_shop_order('woo',$1,$2::jsonb)",[status,JSON.stringify(event)]);
  }
  for(const r of await sql("select record_key,payload from app_records where namespace='sellio-connector'"))records.set(r.record_key,r.payload);
}
test('02 / opóźniona wiadomość nie cofa anulowania na liście WooCommerce',()=>isolate(async()=>{
  await lateEvents();const r=await request('wordpress/stores/woo/orders');assert.equal(r.status,200);
  assert.equal((await r.json()).orders[0].status,'cancelled');
}));
test('02 / opóźniona wiadomość nie przywraca anulowanej paczki',()=>isolate(async()=>{
  await lateEvents();const r=await request('packing?provider=woocommerce&storeId=woo');assert.equal(r.status,200);
  assert.equal((await r.json()).orders.some(o=>o.id==='42'&&o.eligible),false);
}));
const draft=productId=>({productId,title:'Amortyzator regulowany',price:'12.00',quantity:2,images:[],categoryId:'',ean:'',
  description:'',condition:'',shippingRatesId:'',returnPolicyId:'',warrantyId:'',handlingTime:''});
test('Kontrola / szkic zwykłego produktu',()=>assert.equal(normalizeDraft(draft('42')).productId,'42'));
test('07 / walidacja dopuszcza identyfikator kombinacji PrestaShop',()=>assert.equal(normalizeDraft(draft('42:7')).productId,'42:7'));
test('07 / zapis wariantu PrestaShop przez API szkiców',()=>isolate(async()=>{
  records.clear();await register('ps','prestashop');records.set('store:ps',{owner_id:user,metadata:{platform:'prestashop'}});
  records.set('product:ps:42:7',{id:'42:7'});
  const response=await admin(new Request('https://oms.invalid/v1/admin/allegro/stores/ps/drafts/'+encodeURIComponent('42:7'),
    {method:'PUT',headers:{authorization:'Bearer fixture','Content-Type':'application/json'},body:JSON.stringify(draft('42:7'))}));
  assert.equal(response.status,200);
}));
test('11 / różne produkty o jednym SKU w CSV wymagają osobnych rekordów albo ostrzeżenia',()=>{
  const csv='id_product;reference;nazwa_pl;cena_detaliczna_brutto;stan_magazynowy;url_zdjecia\n1;ABC;Lampa;20;3;https://example.invalid/a.jpg\n2;ABC;Klosz;5;1;https://example.invalid/b.jpg';
  const {rows,errors}=parseProductCSV(csv,'prestashop');
  assert.ok(rows.length===2||errors.length>0,JSON.stringify({rows:rows.length,errors,images:rows[0]?.product.images.length}));
});

const getJob=async id=>(await sql('select * from jobs where id=$1',[id]))[0];
async function claim(id,kind){
  const [job]=await sql('select * from claim_job(array[$1]::text[])',[kind]);
  assert.equal(job?.id,id,'Kolejka powinna zwrócić wskazane zadanie');
  return job;
}
const price=amount=>({sellingMode:{price:{amount,currency:'PLN'}}});
const queuePrice=async (id,amount,version=contentVersion(price('80.00')))=>enqueueOperation(user,user,'allegro.offer.sync','offer:'+id,
  {offerId:id,version,body:price(amount)},'seller');
async function isolate(fn){
  await db.exec('begin');
  try {
    // These scenarios exercise an existing account with product synchronization enabled.
    await sql("select write_app_record('sellio-allegro',$1,$2::jsonb)", ['account:'+user, JSON.stringify({owner_id:user})]);
    await sql("insert into integration_product_sync(namespace,record_key,enabled) values('sellio-allegro',$1,true)", ['account:'+user]);
    await fn();
  } finally {await db.exec('rollback');}
}
for (const state of ['disabled', 'missing']) {
  test(`product sync / ${state} setting blocks enqueue without creating a job`,()=>isolate(async()=>{
    if (state === 'disabled') await sql("update integration_product_sync set enabled=false where namespace='sellio-allegro' and record_key=$1", ['account:'+user]);
    else await sql("delete from integration_product_sync where namespace='sellio-allegro' and record_key=$1", ['account:'+user]);
    const before = await sql('select id from jobs order by id');
    await assert.rejects(() => queuePrice('42','100.00'), error => error.status === 409 && error.code === 'product_sync_disabled');
    assert.deepEqual(await sql('select id from jobs order by id'), before);
  }));
}

test('Kontrola / identyczna szybka powtórka żądania zwraca jedno zadanie',()=>isolate(async()=>{
  const a=await queuePrice('42','100.00'),b=await queuePrice('42','100.00');
  assert.equal(a.job.id,b.job.id);
}));
test('05 / dwie różne ceny tego samego celu wymagają osobnego zadania lub jawnego konfliktu',()=>isolate(async()=>{
  const a=await queuePrice('42','100.00');
  let b;
  try {b=await queuePrice('42','120.00');}
  catch(e){if(e.status===409)return;throw e;}
  const [saved]=await sql('select input from job_inputs where job_id=$1',[b.job.id]);
  assert.ok(!b.accepted || a.job.id!==b.job.id || saved.input.body.sellingMode.price.amount==='120.00',
    'API przyjęło drugą cenę, ale zadanie w bazie nadal zawiera '+saved.input.body.sellingMode.price.amount);
}));
test('05 / sprzeczny odczyt ceny po PATCH nie jest potwierdzeniem ceny docelowej',()=>isolate(async()=>{
  const a=await queuePrice('42','100.00');
  const job=await claim(a.job.id,'allegro.offer.sync');
  let patchCount=0;
  const provider={status:async()=>({connected:true,account:{id:'seller'}}),api:async(_,_path,opts={})=>{
    if(opts.method==='PATCH'){patchCount++;return Response.json({id:'42',...price('100.00')});}
    return Response.json({id:'42',...price('80.00')});
  }};
  await runOperation(job,()=>{},provider);
  assert.equal(patchCount,1);
  const stored=await getJob(job.id);
  assert.ok(!(stored.status==='succeeded' && stored.result?.verified===true),'Odczyt 80 PLN uznany za potwierdzenie 100 PLN');
}));
test('05 / kolejna zmiana 80 na 100 po przywróceniu 80 wymaga nowej operacji',()=>isolate(async()=>{
  const a=await queuePrice('42','100.00');
  const job=await claim(a.job.id,'allegro.offer.sync');
  let remote=price('80.00');
  const provider={status:async()=>({connected:true,account:{id:'seller'}}),api:async(_,_path,opts={})=>{
    if(opts.method==='PATCH') remote=JSON.parse(opts.body);
    return Response.json({id:'42',...remote});
  }};
  await runOperation(job,()=>{},provider);
  assert.equal((await getJob(job.id)).status,'succeeded');
  remote=price('80.00');
  const b=await queuePrice('42','100.00',contentVersion(remote));
  assert.notEqual(a.job.id,b.job.id,'Zwrócono wynik zakończonego zadania mimo powrotu do 80 PLN');
}));
async function importCatalog({platform='prestashop',categoryIds=[],incremental=false,headers={},rows=[{id:'one',type:'simple',combination_ids:[]}]}={}){
  const key='product:s1:two';
  const write=async(k,v)=>sql("select write_app_record('sellio-connector',$1,$2::jsonb)",[k,JSON.stringify(v)]);
  await register('s1',platform);
  const connection={owner_id:user,metadata:{platform,catalog_token:'test'}};
  records.set('store:s1',connection);
  await write('store:s1',connection);
  await sql("insert into integration_product_sync(namespace,record_key,enabled) values('sellio-connector','store:s1',true)");
  await write(key,{id:'two',name:'Wcześniejszy produkt'});
  let requested;
  catalog=url=>{requested=url;return Response.json(rows,{headers});};
  const modifiedAfter=incremental?'2026-01-02T00:00:00Z':'';
  const init={storeId:'s1',platform,categoryIds,scope:categoryIds.length ? categoryIds.join(',') : '*',incremental,modifiedAfter,
    catalogUrl:'https://shop.invalid/catalog',credentialVersion:createHash('sha256').update('test').digest('hex'),startedAt:'2026-01-03T00:00:00Z'};
  const {job}=await enqueueOperation(user,user,'catalog.sync','catalog:s1',init);
  await runOperation(await claim(job.id,'catalog.sync'),()=>{},{});
  const [product]=await sql("select record_key from app_records where namespace='sellio-connector' and record_key=$1",[key]);
  return {product,requested,modifiedAfter,job:await getJob(job.id)};
}
test('Kontrola / potwierdzony pełny katalog usuwa nieaktualny rekord',()=>isolate(async()=>{
  const {job,product}=await importCatalog({headers:{'X-WP-TotalPages':'1','X-WP-Total':'1'}});
  assert.equal(job.status,'succeeded');assert.equal(product,undefined);
}));
test('03 / niepełna odpowiedź bez liczby stron zachowuje wcześniejszy produkt',()=>isolate(async()=>{
  const {requested,job,product}=await importCatalog({headers:{'X-WP-Total':'201'}});assert.ok(requested);
  assert.equal(job.status,'failed'); assert.ok(product,'Utracono produkt lokalny, status '+job.status+', usunięto '+job.result?.removed);
}));
test('Kontrola 10 / PrestaShop pobiera cały zakres, aby nie pominąć zmian stanów',()=>isolate(async()=>{
  const {requested,job}=await importCatalog({incremental:false,headers:{'X-WP-TotalPages':'1','X-WP-Total':'1'}});
  assert.equal(job.status,'succeeded');assert.equal(job.result.mode,'full_scope');assert.equal(requested.searchParams.has('modified_after'),false);
}));
test('08 / źródła modułu PrestaShop bez znaczników konfliktu',async()=>{
  const files=['allsellioconnector.php','controllers/front/api.php','config.xml'];
  const conflicts=[];
  for(const file of files) {
    const src=await readFile(new URL('../connectors/prestashop/allsellio-prestashop-connector/'+file,import.meta.url),'utf8');
    if(/^(<<<<<<< |=======\s*$|>>>>>>> )/m.test(src))conflicts.push(file);
  }
  assert.deepEqual(conflicts,[]);
});

test('Kontrola / rezerwacja i jej realizacja po dwa razy rozliczają jedną sztukę',()=>isolate(async()=>{
  const [item]=await sql(`insert into inventory_items(organization_id,source_kind,source_ref,name,on_hand)
    select organization_id,'sellnexo','s1','Próba',1 from organization_members where user_id=$1 returning id`,[user]);
  const reserve=async()=> (await sql("select reserve_inventory($1,$2,1,'order-1') as r",[user,item.id]))[0].r.id;
  const id=await reserve();assert.equal(await reserve(),id);
  for(let n=0;n<2;n++)await sql("select resolve_inventory_reservation($1,$2,'committed')",[user,id]);
  const [balance]=await sql('select on_hand,reserved,available from inventory_items where id=$1',[item.id]);
  assert.deepEqual(balance,{on_hand:0,reserved:0,available:0});
}));
test('12 / lista Allegro nie powinna wykonywać osobnego odczytu na każde zamówienie',async()=>{
  records.clear();
  const {listAllegroOrders}=await import('../backend/lib/allegro-orders.ts');
  for(let i=0;i<1000;i++) records.set('order:owner:seller:'+i,{id:String(i),allegro_seller_id:'seller'});
  const get=store.get;
  let reads=0;
  store.get=async k=>{if(k.startsWith('order:'))reads++;return get(k);};
  try {
    const result=await listAllegroOrders({status:async()=>({connected:true,account:{id:'seller'}})},'owner');
    assert.equal(result.total,1000);
    assert.ok(reads<1000,'Dla 1000 zamówień wykonano '+reads+' indywidualnych odczytów zamówień');
  } finally {store.get=get;}
});
test('12 / pobranie jednego sklepu nie powinno czytać zawartości pozostałych zdarzeń',()=>isolate(async()=>{
  await lateEvents();
  for(let i=0;i<998;i++)records.set('event:other-'+i,{store_id:'shop-b',payload:{data:{id:String(i)}}});
  const get=store.get, batch=store.getMany;
  for(let i=0;i<998;i++)records.set('order:shop-b:'+i,{store_id:'shop-b',id:String(i)});
  let reads=0;
  const count=k=>{if(k.startsWith('event:other-')||k.startsWith('order:shop-b:'))reads++;};
  store.get=async k=>{count(k);return get(k);};
  store.getMany=async keys=>{keys.forEach(count);return batch(keys);};
  try {
    const r=await request('wordpress/stores/woo/orders');
    assert.equal(r.status,200);assert.equal((await r.json()).orders.length,1);
    assert.equal(reads,0,'Odczyty zdarzeń spoza wybranego sklepu w warstwie serwerowej: '+reads);
  } finally {store.get=get;store.getMany=batch;}
}));

test('Kontrola / tabele z poufnymi danymi mają odcięty odczyt dla zwykłej sesji',async()=>{
  for (const role of ['anon','authenticated']) for(const table of ['app_records','job_inputs']){
    const [row]=await sql("select has_table_privilege($1::name,$2::text,'SELECT') as allowed",[role,table]);
    assert.equal(row.allowed,false);
  }
});
test('S2 / usunięcie jedynego właściciela sprząta też ustawienia odpowiedzi AI i pakowanie',()=>isolate(async()=>{
  await sql("insert into stores(organization_id,provider,name,external_id) select organization_id,'woocommerce','Próba','demo-shop' from organization_members where user_id=$1",[user]);
  const keys=[['sellio-ai','settings:'+user],['sellio-ai','responder:'+user],
    ['sellio-connector','packing:allegro:'+user+':seller'],['sellio-connector','packing:store:demo-shop']];
  for(const [ns,key] of keys) await sql("select write_app_record($1,$2,'{}'::jsonb)",[ns,key]);
  const [check]=await sql('select account_deletion_ready_v2() as ready');
  assert.equal(check.ready,true);
  await sql('delete from auth.users where id=$1',[user]);
  const rows=await sql('select record_key from app_records order by record_key');
  assert.deepEqual(rows.map(r=>r.record_key),[]);
}));
test('15 / panel buforuje plik z hashem w nazwie i nie buforuje strony prywatnej',async()=>{
  const {staticHandler}=await import('../backend/static.mjs');
  const {mkdtemp,writeFile,rm}=await import('node:fs/promises');
  const {tmpdir}=await import('node:os');
  const {join}=await import('node:path');
  const dir=await mkdtemp(join(tmpdir(),'sellnexo-cache-'));
  try{
    const {mkdir}=await import('node:fs/promises');
    await mkdir(join(dir,'_astro'));await mkdir(join(dir,'admin'));
    await writeFile(join(dir,'_astro','Table.5Z8FTrQk.js'),'void 0');
    await writeFile(join(dir,'admin','index.html'),'<html></html>');
    const handler=staticHandler({root:dir,role:'panel',appOrigin:'https://oms.invalid',siteOrigin:'https://site.invalid'});
    const check=async path=>(await handler(new Request('https://oms.invalid'+path))).headers.get('cache-control');
    assert.match(await check('/admin/'),/no-store/);
    assert.match(await check('/_astro/Table.5Z8FTrQk.js'),/immutable/);
  } finally {await rm(dir,{recursive:true,force:true});}
});

// Dodatkowe przypadki odbioru z 20.12.2026
test('N1 / pakowanie PrestaShop odczytuje EAN wariantu 42:7 mimo istnienia produktu 7',()=>isolate(async()=>{
  records.clear();await seedShop('ps','prestashop');
  const raw={id:'123',status:'2',modified_at:'2026-12-20T08:30:00Z',items:[{product_id:'42',variation_id:'7',name:'Wariant lampy',quantity:1}]};
  records.set('store:ps',{owner_id:user,metadata:{platform:'prestashop',catalog_url:'https://shop.invalid/catalog',catalog_token:'test'}});
  records.set('order:ps:123',raw);
  catalog=url=>{assert.equal(url.searchParams.get('action'),'order');assert.equal(url.searchParams.get('id'),'123');return Response.json(raw);};
  records.set('packing:store:ps',{revision:0,records:{},baskets:{},requireBasket:false,readyStatuses:['2']});
  records.set('product:ps:42:7',{id:'42:7',ean:'5901234123457',shelf:'Wariant'});
  records.set('product:ps:7',{id:'7',ean:'4006381333931',shelf:'Inny produkt'});
  const response=await request('packing?provider=prestashop&storeId=ps');
  assert.equal(response.status,200);
  const {orders:[order]}=await response.json();
  assert.ok(order.eligible);
  // Odtworzenie warunku skanera z PackingStation.tsx. UI nie jest uruchamiany.
  const scan='4006381333931';
  const matches=order.items.filter(item=>item.ean===scan||item.sku===scan);
  let packed=false;
  if(matches.length===1){
    const send=(action,revision,extra={})=>admin(new Request('https://oms.invalid/v1/admin/packing?provider=prestashop&storeId=ps',
      {method:'POST',headers:{authorization:'Bearer fixture'},body:JSON.stringify({orderId:'123',session:'stanowisko01',action,revision,...extra})}));
    const claimResponse=await send('claim',0);
    if(claimResponse.status===200) {
      const completed=await send('complete',1,{snapshot:order.snapshot,counts:{[matches[0].id]:1}});
      packed=completed.status===200 && (await completed.json()).state.records['123'].status==='packed';
    }
  }
  assert.deepEqual({ean:order.items[0].ean,polka:order.items[0].shelf,obcySkan:matches.length,spakowano:packed},
    {ean:'5901234123457',polka:'Wariant',obcySkan:0,spakowano:false});
  records.delete('product:ps:42:7');
  const missing = await (await request('packing?provider=prestashop&storeId=ps')).json();
  assert.equal(missing.orders[0].items[0].ean, '');
  records.set('product-override:ps:42:7',{ean:'5901234123457',shelf:'Wariant',images:[{url:'https://shop.invalid/variant.jpg'}]});
  const correct = (await (await request('packing?provider=prestashop&storeId=ps')).json()).orders[0];
  assert.equal(correct.items[0].image,'https://shop.invalid/variant.jpg');
  const send = (action,revision,extra={}) => admin(new Request('https://oms.invalid/v1/admin/packing?provider=prestashop&storeId=ps',
    {method:'POST',headers:{authorization:'Bearer fixture'},body:JSON.stringify({orderId:'123',session:'stanowisko01',action,revision,...extra})}));
  assert.equal((await send('claim',0)).status,200);
  const complete = await send('complete',1,{snapshot:correct.snapshot,counts:{[correct.items[0].id]:1}});
  assert.equal(complete.status,200);
  assert.equal((await complete.json()).state.records['123'].status,'packed');
}));
test('N2 / oferta o zmienionej liczbie zdjęć wymaga weryfikacji po odczycie starej galerii',()=>isolate(async()=>{
  const {contentPatch}=await import('../backend/lib/allegro-management.ts');
  const description={sections:[{items:[{type:'TEXT',content:'<p>Opis produktu</p>'}]}]};
  const body=contentPatch({images:['https://a.allegroimg.com/nowe.png','https://a.allegroimg.com/nowe2.png'],description});
  const old={id:'123',description:body.description,images:['https://store.invalid/stare.png']};
  const {job}=await enqueueOperation(user,user,'allegro.offer.sync','offer:123',{offerId:'123',version:contentVersion(old),body},'seller');
  let patches=0,reads=0;
  const provider={status:async()=>({connected:true,account:{id:'seller'}}),api:async(_a,_p,opts={})=>{
    if(opts.method==='PATCH'){patches++;return Response.json({id:'123',...body});}
    reads++;return Response.json(old);
  }};
  await runOperation(await claim(job.id,'allegro.offer.sync'),()=>{},provider);
  const saved=await getJob(job.id);
  assert.equal(patches,1);assert.equal(reads,2);
  assert.notEqual(saved.result?.verified,true,'Zgłoszono verified=true przy jednym zdjęciu zamiast dwóch. Status '+saved.status);
  for (let attempt=1; attempt<saved.max_attempts; attempt++) {
    await sql("update jobs set next_attempt_at=clock_timestamp()-interval '1 second' where id=$1",[job.id]);
    await runOperation(await claim(job.id,'allegro.offer.sync'),()=>{},provider);
  }
  assert.equal((await getJob(job.id)).status,'unknown');
  assert.equal(patches,1,'Verification must not resend PATCH');
}));
test('N3 / brak potwierdzenia listy wariantów nie powinien usuwać wariantu produktu typu variable',()=>isolate(async()=>{
  await sql("select write_app_record('sellio-connector','product:s1:42:7',$1::jsonb)",[JSON.stringify({id:'42:7',product_id:'42',variation_id:'7',type:'variation'})]);
  const {job,requested}=await importCatalog({headers:{'X-WP-TotalPages':'1','X-WP-Total':'1'},rows:[{id:'42',product_id:'42',type:'variable'}]});
  assert.ok(requested);
  const variant=await sql("select record_key from app_records where record_key='product:s1:42:7'");
  assert.equal(variant.length,1,'Pełny import z samym rodzicem 42 zwrócił '+job.status+' i usunął istniejący wariant 42:7');
  assert.equal(job.error_code,'catalog_variants_unverified');
}));

test('N2 / delayed gallery verification reads again without repeating the write',()=>isolate(async()=>{
  const old={id:'123',images:['https://shop.invalid/old.jpg']};
  const images=['https://a.allegroimg.com/new.jpg','https://a.allegroimg.com/second.jpg'];
  const {job}=await enqueueOperation(user,user,'allegro.offer.sync','offer:123',{offerId:'123',version:contentVersion(old),body:{images}},'seller');
  let patches=0, updated=false;
  const provider={status:async()=>({connected:true,account:{id:'seller'}}),api:async(_a,_p,opts={})=>{
    if(opts.method==='PATCH'){patches++;return Response.json({id:'123',images});}
    return Response.json(updated?{id:'123',images:images.map(url=>({url}))}:old);
  }};
  await runOperation(await claim(job.id,'allegro.offer.sync'),()=>{},provider);
  assert.equal((await getJob(job.id)).status,'retry_wait');
  updated=true;
  await sql("update jobs set next_attempt_at=clock_timestamp()-interval '1 second' where id=$1",[job.id]);
  await runOperation(await claim(job.id,'allegro.offer.sync'),()=>{},provider);
  assert.equal((await getJob(job.id)).result.verified,true);
  assert.equal(patches,1);
}));

for (const legacy of [false, true]) test(`image mapping / ${legacy ? 'legacy reconciliation' : 'new update'} verifies gallery and description without replay`,()=>isolate(async()=>{
  const source='https://shop.invalid/photo.jpg', location='https://a.allegroimg.com/photo';
  const body={images:[source],description:{sections:[{items:[{type:'TEXT',content:'<p>Opis</p>'},{type:'IMAGE',url:source}]}]}};
  const expected={images:[location],description:{sections:[{items:[{type:'TEXT',content:'<p>Opis</p>'},{type:'IMAGE',url:location}]}]}};
  const old={id:'123',images:['https://a.allegroimg.com/old']};
  const {job}=await enqueueOperation(user,user,'allegro.offer.sync','offer:123',{offerId:'123',version:contentVersion(old),body},'seller');
  if(legacy) await sql('update jobs set checkpoint=$2::jsonb where id=$1',[job.id,JSON.stringify({sent:true,accepted:true,completed:true,offerId:'123'})]);
  let uploads=0,patches=0,updated=legacy;
  const provider={status:async()=>({connected:true,account:{id:'seller'}}),api:async(_a,path,opts={})=>{
    if(path==='/sale/images') { uploads++;assert.deepEqual(JSON.parse(opts.body),{url:source});return Response.json({location},{status:201}); }
    if(opts.method==='PATCH') { patches++;assert.deepEqual(JSON.parse(opts.body),expected);return Response.json({id:'123'}); }
    assert.equal(opts.method,undefined);return Response.json(updated?{id:'123',...expected}:old);
  }};
  await runOperation(await claim(job.id,'allegro.offer.sync'),()=>{},provider);
  if(!legacy) {
    assert.equal((await getJob(job.id)).status,'retry_wait');
    updated=true;
    await sql("update jobs set next_attempt_at=clock_timestamp()-interval '1 second' where id=$1",[job.id]);
    await runOperation(await claim(job.id,'allegro.offer.sync'),()=>{},provider);
  }
  assert.equal((await getJob(job.id)).result.verified,true);
  assert.equal(uploads,1,'gallery and description share a durable mapping');
  assert.equal(patches,legacy?0:1);
  assert.deepEqual((await sql('select input from job_inputs where job_id=$1',[job.id]))[0].input.body,body);
}));

test('image mapping / partial upload resumes and checks offer version after upload',()=>isolate(async()=>{
  const old={id:'123',name:'Old'};
  const {job}=await enqueueOperation(user,user,'allegro.offer.sync','offer:123',{offerId:'123',version:contentVersion(old),body:{images:['https://shop.invalid/a','https://shop.invalid/b']}},'seller');
  const uploads=[];let failure=true,patches=0;
  const provider={status:async()=>({connected:true,account:{id:'seller'}}),api:async(_a,path,opts={})=>{
    if(path==='/sale/images') {
      const source=JSON.parse(opts.body).url;uploads.push(source);
      if(source.endsWith('/b')&&failure) return Response.json({}, {status:503});
      return Response.json({location:'https://a.allegroimg.com/'+source.split('/').at(-1)},{status:201});
    }
    if(opts.method==='PATCH') patches++;
    return Response.json({id:'123',name:'Changed while uploading'});
  }};
  await runOperation(await claim(job.id,'allegro.offer.sync'),()=>{},provider);
  assert.equal((await getJob(job.id)).status,'retry_wait');assert.equal(patches,0);
  failure=false;
  await sql("update jobs set next_attempt_at=clock_timestamp()-interval '1 second' where id=$1",[job.id]);
  await runOperation(await claim(job.id,'allegro.offer.sync'),()=>{},provider);
  assert.deepEqual(uploads,['https://shop.invalid/a','https://shop.invalid/b','https://shop.invalid/b']);
  assert.equal((await getJob(job.id)).status,'failed');assert.equal(patches,0);
}));

for (const hasVariant of [true,false]) test(`N3 / complete manifest with ${hasVariant ? 'one' : 'zero'} combinations`,()=>isolate(async()=>{
  await sql("select write_app_record('sellio-connector','product:s1:42:7',$1::jsonb)",[JSON.stringify({id:'42:7',type:'variation'})]);
  const rows = [{id:'42',product_id:'42',type:hasVariant?'variable':'simple',combination_ids:hasVariant?['7']:[]}];
  if(hasVariant) rows.push({id:'42:7',product_id:'42',variation_id:'7',type:'variation'});
  const {job}=await importCatalog({headers:{'X-WP-TotalPages':'1','X-WP-Total':'1'},rows});
  assert.equal(job.status,'succeeded');
  assert.equal((await sql("select record_key from app_records where record_key='product:s1:42:7'")).length,hasVariant?1:0);
}));

test('N3 / database refuses an incomplete snapshot staged by an older worker',()=>isolate(async()=>{
  const {job}=await importCatalog({headers:{'X-WP-TotalPages':'1','X-WP-Total':'1'}});
  await sql("insert into catalog_import_items(job_id,product_id,payload) values($1,'42',$2::jsonb)",[job.id,JSON.stringify({id:'42',type:'variable'})]);
  await assert.rejects(sql('select assert_catalog_variants($1)',[job.id]),/catalog_variants_unverified/);
}));

test('N4 / semantic fulfillment and version changes still block packing',async()=>{
  for(const changed of [
    {...fromSource(false),modified_at:'new-version'},
    {...fromSource(false),allegro:{...fromSource(false).allegro,revision:'rev2'}},
    {...fromSource(false),allegro:{...fromSource(false).allegro,status:'CANCELLED'}},
    {...fromSource(false),allegro:{...fromSource(false).allegro,fulfillment:{status:'NEW',provider:{id:'ALLEGRO'}}}},
  ]) assert.equal((await packingCase(changed)).status,409);
});

test('N5 / removing one registration preserves shared data and another organization',()=>isolate(async()=>{
  const other='00000000-0000-4000-8000-000000000002';
  await sql('insert into auth.users(id,email) values($1,$2)',[other,'other@example.invalid']);
  await seedShop('shared','woocommerce');
  await sql("insert into stores(organization_id,provider,name,external_id) select organization_id,'woocommerce','Shared','shared' from organization_members where user_id=$1",[other]);
  for(const id of ['shared','unrelated']) {
    await sql("select write_app_record('sellio-connector',$1,'{}'::jsonb)",['packing:store:'+id]);
    await sql("select write_app_record('sellio-connector',$1,$2::jsonb)",['event:'+id+':e1',JSON.stringify({store_id:id})]);
    await sql("select write_app_record('sellio-connector',$1,'{}'::jsonb)",['order:'+id+':1']);
  }
  await sql("delete from stores where external_id='shared' and organization_id in(select organization_id from organization_members where user_id=$1)",[user]);
  assert.equal((await sql("select record_key from app_records where record_key='packing:store:shared'")).length,1);
  await sql('delete from auth.users where id=$1',[user]);
  assert.equal((await sql("select record_key from app_records where record_key='packing:store:shared'")).length,1);
  await sql('delete from auth.users where id=$1',[other]);
  assert.equal((await sql("select record_key from app_records where record_key like '%shared%'")).length,0);
  assert.equal((await sql("select record_key from app_records where record_key like '%unrelated%'")).length,3);
  const report=await sql('select * from audit_orphan_records()');
  assert.equal(Number(report.find(row=>row.kind==='order_store_missing').records),1);
  assert.equal(Number(report.find(row=>row.kind==='event_store_missing').records),1);
}));
const fromSource=providerFirst=>normalizeAllegroOrder({id:'ord',status:'READY_FOR_PROCESSING',revision:'rev1',
  fulfillment:providerFirst?{provider:{id:'SELLER'},status:'NEW'}:{status:'NEW',provider:{id:'SELLER'}},
  lineItems:[{id:'p',quantity:1,offer:{name:'Lampa'}}]});
async function packingCase(live) {
  const {packingResponse}=await import('../backend/lib/packing.ts');
  records.clear();
  const [row]=await sql('select $1::jsonb as cached',[JSON.stringify(fromSource(false))]);
  const req=new Request('https://oms.invalid/v1/admin/packing',{method:'POST',
    body:JSON.stringify({action:'claim',revision:0,session:'station01',orderId:'ord'})});
  return packingResponse(req,store,'packing:allegro:owner:seller',user,async()=>[row.cached],async()=>live);
}
test('Kontrola / pakowanie obsługuje zgodne dane źródła i kopii SQL',async()=>{
  assert.equal((await packingCase(fromSource(false))).status,200);
});
test('N4 / inna kolejność kluczy JSON fulfillment bez zmiany treści nie blokuje pakowania',async()=>{
  const raw=fromSource(true);assert.deepEqual(raw,fromSource(false));
  const result=await packingCase(raw);
  assert.equal(result.status,200,await result.text());
});
test('Kontrola / jawny konflikt poleceń cenowych zwraca 409 w warstwie kolejki',()=>isolate(async()=>{
  const enqueue=amount=>enqueueOperation(user,user,'allegro.offer.sync','offer:123',{offerId:'123',version:contentVersion(price('80.00')),body:price(amount)},'seller','to-samo-polecenie');
  const a=await enqueue('100.00'),b=await enqueue('100.00');
  assert.equal(a.job.id,b.job.id);
  await assert.rejects(enqueue('120.00'),e=>e.status===409);
}));
test('Kontrola / adapter danych dla 1000 zamówień Allegro pobiera 20 partii po 50',async()=>{
  const {DatabaseStore}=await import('../backend/lib/database-store.ts');
  const {listAllegroOrders}=await import('../backend/lib/allegro-orders.ts');
  let meta=0,keys=0,batches=0;
  const all=Array.from({length:1000},(_,i)=>'order:owner:seller:'+String(i).padStart(5,'0'));
  const api=async(url,init)=>{
    const u=new URL(url);
    assert.equal(u.hostname,'db.invalid');
    if(u.pathname.endsWith('list_app_records')){
      keys++;const {p_after,p_prefix,p_limit}=JSON.parse(init.body);
      const rows=all.filter(k=>k.startsWith(p_prefix)&&k>p_after).slice(0,p_limit);
      return Response.json(rows.map(record_key=>({record_key})));
    }
    const sel=u.searchParams.get('record_key');
    if(sel.startsWith('eq.sync:')){meta++;return Response.json([]);}
    if(sel.startsWith('in.(')){
      const members=JSON.parse('['+sel.slice(4,-1)+']');batches++;
      assert.equal(members.length,50);
      return Response.json(members.map(record_key=>({record_key,payload:{id:record_key.split(':').at(-1),allegro_seller_id:'seller'}})));
    }
    throw Error('Nieoczekiwany odczyt');
  };
  const real=new DatabaseStore('sellio-allegro',api);
  const saved={...store};
  try{
    for(const k of ['list','get','getMany'])store[k]=real[k].bind(real);
    const result=await listAllegroOrders({status:async()=>({connected:true,account:{id:'seller'}})},'owner');
    assert.deepEqual([result.total,batches,keys,meta],[1000,20,3,1]);
  } finally {Object.assign(store,saved);}
});


test('N5 / odłączenie sklepu przed usunięciem konta nie pozostawia zamówień ani pakowania',()=>isolate(async()=>{
  records.clear();await seedShop('z-test','woocommerce');
  await sql("select ingest_shop_order('z-test','e1',$1::jsonb)",[JSON.stringify({event_id:'e1',event_type:'order.created',store_id:'z-test',data:{id:'42',status:'processing',modified_at:'2026-12-01T10:00:00Z'}})]);
  await sql("select write_app_record('sellio-connector','packing:store:z-test','{}'::jsonb)");
  // Identyczne usunięcie wiersza rejestru jak w obsłudze odłączania sklepu.
  // W tym przykładzie brak produktów i szkiców. Dodatkowe kasowanie store: nie zmienia wyniku.
  await sql("delete from stores where external_id='z-test'");
  await sql("delete from app_records where namespace='sellio-connector' and record_key='store:z-test'");
  await sql('delete from auth.users where id=$1',[user]);
  const rows=await sql("select record_key from app_records where namespace='sellio-connector' and record_key like '%z-test%' order by record_key");
  assert.deepEqual(rows.map(r=>r.record_key),[]);
}));

test('N5 / disconnect API delegates atomic order and packing cleanup to the database',()=>isolate(async()=>{
  records.clear();await seedShop('disconnect','woocommerce');
  await sql("select ingest_shop_order('disconnect','e1',$1::jsonb)",[JSON.stringify({event_id:'e1',store_id:'disconnect',data:{id:'42',status:'processing',modified_at:'2026-12-01T10:00:00Z'}})]);
  await sql("select write_app_record('sellio-connector','packing:store:disconnect','{}'::jsonb)");
  const response=await admin(new Request('https://oms.invalid/v1/admin/wordpress/stores/disconnect',{method:'DELETE',headers:{authorization:'Bearer fixture'}}));
  assert.equal(response.status,200,await response.text());
  assert.equal((await sql("select record_key from app_records where record_key like '%disconnect%'")).length,0);
}));

// Regression supplied with Sellnexo-weryfikacja-10ec0bce.zip, extended for tenant isolation.
test('hidden offer records are removed with their account and preserved for other owners',()=>isolate(async()=>{
  const {hideEndedOffer}=await import('../backend/lib/allegro-hidden-offers.ts');
  const other='00000000-0000-4000-8000-000000000099';
  await sql('insert into auth.users(id,email) values ($1,$2)',[other,'hidden-other@example.invalid']);
  const sink={setJSON:async(k,v)=>sql("select write_app_record('sellio-connector',$1,$2::jsonb)",[k,JSON.stringify(v)])};
  const provider={api:async()=>Response.json({publication:{status:'ENDED'}})};
  await hideEndedOffer(sink,provider,user,'987');
  await hideEndedOffer(sink,provider,other,'987');
  await sql('delete from auth.users where id=$1',[user]);
  const rows=await sql("select record_key from app_records where namespace='sellio-connector' and record_key like 'allegro-hidden-ended:%'");
  assert.deepEqual(rows,[{record_key:`allegro-hidden-ended:${other}:987`}]);
  const audit=await sql("select * from audit_orphan_records() where kind='hidden_offer_account_missing'");
  assert.equal(Number(audit[0].records),0);
  await sql("select write_app_record('sellio-connector',$1,'{}')",[`allegro-hidden-ended:${user}:988`]);
  assert.equal(Number((await sql("select * from audit_orphan_records() where kind='hidden_offer_account_missing'"))[0].records),1);
}));

for (const confirmed of [false, true]) {
  test(`WooCommerce category import / confirmed scope ${confirmed}`, () => isolate(async () => {
    const headers = { 'X-WP-TotalPages': '1', 'X-WP-Total': '1', ...(confirmed ? { 'X-Sellio-Category-Scope': '1,7' } : {}) };
    const { requested, job, product } = await importCatalog({ platform: 'woocommerce', categoryIds: ['1','7'], headers });
    assert.deepEqual(requested.searchParams.getAll('category_ids[]'), ['1','7']);
    assert.equal(job.status, confirmed ? 'succeeded' : 'failed');
    assert.ok(product, 'A category import preserves products outside its scope');
    const written = await sql("select record_key from app_records where namespace='sellio-connector' and record_key='product:s1:one'");
    assert.equal(written.length, confirmed ? 1 : 0);
  }));
}
