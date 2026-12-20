// Adapted from the supplied 10ec0bce audit: ID lookups must return matching fixtures.
// Uruchom w katalogu repozytorium poleceniem node tests/measure-offers.mjs
// Test liczby odczytów, bez połączenia z Allegro. Stan kolejki jest stały.
import {listVisibleOffers} from '../backend/lib/allegro-hidden-offers.ts';
import assert from 'node:assert/strict';
for(const size of [1000,10000]){
 for(const [hidden,pending] of [[false,false],[true,false],[true,true]]) {
  const account='company';
  const all=Array.from({length:size},(_,i)=>({id:String(i+1),publication:{status:'ENDED'}}));
  let pages=0, items=0, lookups=0;
  const store={list:async ({prefix})=>({blobs:((hidden&&prefix.startsWith('allegro-hidden-ended:'))||(pending&&prefix.startsWith('allegro-pending:')))?[{key:prefix+(prefix.startsWith('allegro-pending:')?'1010101':'1')}]:[]}),
   get:async()=>({id:'1010101',offer:{id:'1010101'}})};
  const service={api:async(_user,path)=>{
    const u=new URL(path,'https://provider.invalid');
    assert.equal(u.pathname,'/sale/offers');
    if(u.searchParams.has('offer.id')){lookups++;const offers=all.filter(row=>u.searchParams.getAll('offer.id').includes(row.id));return Response.json({offers,totalCount:offers.length});}
    assert.equal(u.searchParams.get('publication.status'),'ENDED');
    const start=+u.searchParams.get('offset'), limit=+u.searchParams.get('limit');
    const offers=all.slice(start,start+limit);
    pages++;items+=offers.length;
    return Response.json({offers,totalCount:size});
  }};
  const result=await listVisibleOffers(store,service,account,new Request('https://oms.invalid/v1/admin/allegro/offers?status=ENDED&offset=0&limit=50'));
  assert.equal(result.offers.length,50);assert.equal(result.totalCount,size-Number(hidden));
  assert.equal(result.offers[0].id,hidden?'2':'1');
  assert.ok(pages+lookups<=1+Number(hidden)+Number(pending));
  console.log(JSON.stringify({size,hidden,pending,pages,lookups,items,returned:result.offers.length}));
 }
}
