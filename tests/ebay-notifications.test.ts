import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign, randomUUID } from 'node:crypto';
import { createEbayDeletionHandler, verifyEbayNotification, ebaySubjectHash } from '../backend/lib/ebay-notifications.ts';

const endpoint='https://app.sellnexo.pl/api/ebay/account-deletion';
const token='fixture-notification-token-1234567890';
const payload={metadata:{topic:'MARKETPLACE_ACCOUNT_DELETION',schemaVersion:'1.0'},notification:{notificationId:'event-1',data:{userId:'seller-id',username:'seller'}}};
function config() {
  process.env.APP_ORIGIN='https://app.sellnexo.pl';
  process.env.EBAY_DELETION_VERIFICATION_TOKEN=token;
  process.env.EBAY_CLIENT_ID='fixture-client';process.env.EBAY_CLIENT_SECRET='fixture-secret';
  process.env.EBAY_ENVIRONMENT='production';
}
const request=(body:any=payload,header='fixture')=>new Request(endpoint,{method:'POST',headers:{'content-type':'application/json','x-ebay-signature':header},body:JSON.stringify(body)});

test('challenge uses configured HTTPS endpoint, never Host, and needs no OAuth user token',async()=>{
  config();delete process.env.EBAY_RUNAME;
  const handler=createEbayDeletionHandler({verify:async()=>{throw Error('unused');},erase:async()=>{throw Error('unused');}});
  const response=await handler(new Request('https://untrusted.invalid/api/ebay/account-deletion?challenge_code=hello'));
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{challengeResponse:createHash('sha256').update('hello'+token+endpoint).digest('hex')});
  assert.equal((await handler(new Request(endpoint))).status,400);
  assert.equal((await handler(new Request(endpoint+'?challenge_code=a&challenge_code=b'))).status,400);
  delete process.env.EBAY_DELETION_VERIFICATION_TOKEN;
  assert.equal((await handler(new Request(endpoint+'?challenge_code=a'))).status,503);
});

test('signature verification matches eBay SDK serialization and caches keys from the trusted API',async()=>{
  config();const kid=randomUUID();
  const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const signature=sign('sha1',Buffer.from(JSON.stringify(payload)),privateKey).toString('base64');
  const header=Buffer.from(JSON.stringify({kid,signature,alg:'ECDSA',digest:'SHA1'})).toString('base64');
  const paths:string[]=[];
  const fetcher=(async(url:string,init:RequestInit)=>{
    paths.push(url);assert.equal(init.redirect,'error');
    if(url.endsWith('/token')) return Response.json({access_token:'application-token'});
    assert.equal(url,`https://api.ebay.com/commerce/notification/v1/public_key/${kid}`);
    return Response.json({key:publicKey.export({type:'spki',format:'pem'})});
  }) as typeof fetch;
  assert.equal(await verifyEbayNotification(payload,header,fetcher),true);
  assert.equal(await verifyEbayNotification(payload,header,fetcher),true);
  assert.equal(paths.length,2);
  assert.equal(await verifyEbayNotification({...payload,notification:{...payload.notification,data:{userId:'another'}}},header,fetcher),false);
  assert.equal(await verifyEbayNotification(payload,'',fetcher),false);
  assert.equal(await verifyEbayNotification(payload,Buffer.from(JSON.stringify({kid:'https://evil.invalid',signature})).toString('base64'),fetcher),false);
  assert.equal(paths.length,2);
});

test('compact provider PEM is accepted and a failed key lookup can be retried',async()=>{
  config();const kid=randomUUID();
  const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const signature=sign('sha1',Buffer.from(JSON.stringify(payload)),privateKey).toString('base64');
  const header=Buffer.from(JSON.stringify({kid,signature})).toString('base64');
  let unavailable=true;
  const fetcher=(async(url:string)=>{
    if(unavailable)return new Response(null,{status:503});
    if(url.endsWith('/token'))return Response.json({access_token:'application-token'});
    return Response.json({key:publicKey.export({type:'spki',format:'pem'}).toString().replace(/[\r\n]/g,'')});
  }) as typeof fetch;
  await assert.rejects(verifyEbayNotification(payload,header,fetcher));
  unavailable=false;
  assert.equal(await verifyEbayNotification(payload,header,fetcher),true);
});

test('only authenticated valid notifications delete data; processing failures are not acknowledged',async()=>{
  config();let valid=false,failed=false;const deleted:string[]=[];
  const handler=createEbayDeletionHandler({verify:async()=>valid,erase:async id=>{if(failed)throw Error('database down');deleted.push(id);}});
  assert.equal((await handler(request())).status,412);assert.deepEqual(deleted,[]);
  valid=true;assert.equal((await handler(request())).status,204);assert.deepEqual(deleted,['seller-id']);
  failed=true;assert.equal((await handler(request())).status,503);
  assert.equal((await handler(request({...payload,metadata:{topic:'OTHER'}}))).status,400);
  assert.equal((await handler(request({...payload,notification:{data:{username:'seller'}}}))).status,400);
  assert.equal((await handler(new Request(endpoint,{method:'POST',body:'{}'}))).status,415);
  assert.equal((await handler(request({large:'x'.repeat(66000)}))).status,413);
  assert.equal((await handler(new Request(endpoint,{method:'DELETE'}))).status,405);
  assert.deepEqual(deleted,['seller-id']);
});

test('deletion tombstones are isolated by environment and developer application',()=>{
  assert.notEqual(ebaySubjectHash('production','app','seller'),ebaySubjectHash('sandbox','app','seller'));
  assert.notEqual(ebaySubjectHash('production','app','seller'),ebaySubjectHash('production','other','seller'));
});
