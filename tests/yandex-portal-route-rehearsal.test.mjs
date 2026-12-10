import test from 'node:test';
import assert from 'node:assert/strict';
import {syntheticPortalRoute} from '../tools/candidates/yandex-portal-route-rehearsal.mjs';

const wire=new TextEncoder().encode(JSON.stringify({version:1,fixture:'synthetic set results',score:[25,21]}));
const options={firebaseHost:'https://demo-teachapp-migration.firebaseio.com',owner:'synthetic_coach',slug:'synthetic_team',backupBytes:wire,candidateBytes:wire.slice()};
const scoped=new URLSearchParams({db:options.firebaseHost,owner:options.owner,team:options.slug});
const viewer='https://live.synthetic.test/';
const pages='https://pages.synthetic.test/teachapp/live/';
const archive='0001700000000000_synthetic_match';

test('migration rehearsal keeps legacy public page, match, archive and schedule links stable on switch and rollback',()=>{
 const store=syntheticPortalRoute(options);
 const urls=[[viewer,'home',null],[viewer+'?match=synthetic_match','match','synthetic_match'],
  [pages+'?'+scoped+'&archive='+archive,'archive',archive],[viewer+'?fixture=synthetic_next','fixture','synthetic_next']];
 const verify=backend=>{for(const [url,kind,key] of urls){const value=store.resolve(url);assert.equal(value.kind,kind);assert.equal(value.key,key);assert.equal(value.backend,backend);assert.equal(value.address,store.read().address);}};
 verify('firebase');
 const source=store.read(),stand=store.switchTo('yandex-candidate',{expectedRevision:0,observedDigest:source.sha256});
 assert.equal(stand.revision,1);verify('yandex-candidate');
 assert.throws(()=>store.switchTo('firebase',{expectedRevision:0,observedDigest:source.sha256}),/ревизия/i);
 assert.equal(store.switchTo('firebase',{expectedRevision:1,observedDigest:source.sha256}).revision,2);verify('firebase');
});

test('rejects altered snapshots, changed identity, unscoped links and ambiguous pins',()=>{
 assert.throws(()=>syntheticPortalRoute({...options,candidateBytes:new Uint8Array([0])}),/не совпадает/);
 assert.throws(()=>syntheticPortalRoute({...options,owner:'ordinary'}),/синтетическая/);
 const store=syntheticPortalRoute(options);
 for(const url of [
  'https://other.synthetic.test/?match=game',viewer+'?auth=token',viewer+'?archive=invalid',
  viewer+'?match=a&match=b',viewer+'?match=b&fixture=c',viewer+'?team=synthetic_team',
  viewer+'?'+scoped.toString().replace('synthetic_team','synthetic_other'),viewer+'#match=game',
 ])assert.throws(()=>store.resolve(url));
 const unchanged=store.read();
 assert.throws(()=>store.switchTo('yandex-candidate',{expectedRevision:0,observedDigest:'0'.repeat(64)}),/контрольная сумма/i);
 assert.deepEqual(store.read(),unchanged);
});

test('two fixture clients respect CAS, site withdrawal and read-only viewer scope',async()=>{
 const {syntheticPortalApi}=await import('../tools/candidates/yandex-portal-cas-rehearsal.mjs');
 const route=syntheticPortalRoute(options);
 const initial={id:'synthetic_match',startedAt:1700000000000,opponent:'Synthetic Guests',setsWon:{ours:1,theirs:0},sets:[{ours:25,theirs:21}]};
 const token='fixture:synthetic_only_token';
 const {execute,moveBackend}=syntheticPortalApi({route,initial,owner:options.owner,ownerFixtureToken:token});
 const pinned=viewer+'?match=synthetic_match',archiveLink=viewer+'?archive='+archive;
 const first=execute(viewer),oldTag=first.headers.get('ETag');
 assert.deepEqual(await execute(pinned).json(),initial);
 assert.deepEqual(await execute(archiveLink).json(),initial);
 assert.equal(execute(viewer,{method:'DELETE',ifMatch:oldTag}).status,403);
 moveBackend('yandex-candidate',{expectedRevision:0,observedDigest:route.read().sha256});
 assert.equal(execute(viewer,{method:'DELETE',token,ifMatch:oldTag}).status,412);
 const candidate=execute(viewer).headers.get('ETag');
 const correct={...initial,sets:[{ours:25,theirs:23}],privateNote:'test fixture never public'};
 assert.equal(execute(viewer,{method:'PUT',token,ifMatch:candidate,body:correct}).status,204);
 assert.equal(execute(viewer,{method:'PUT',token,ifMatch:candidate,body:initial}).status,412);
 const fresh=execute(pinned);
 assert.equal((await fresh.json()).sets[0].theirs,23);
 assert.equal('privateNote' in await execute(pinned).json(),false);
 const removed=execute(viewer,{method:'DELETE',token,ifMatch:fresh.headers.get('ETag')});
 assert.equal(removed.status,204);
 assert.equal(execute(pinned).status,404);
 assert.equal(execute(archiveLink).status,404);
 assert.throws(()=>moveBackend('firebase',{expectedRevision:1,observedDigest:route.read().sha256}),/Копии разошлись/);
});


test('loopback HTTP: two clients, stale conditions, explicit withdrawal, reconnect',async()=>{
 const {syntheticPortalApi}=await import('../tools/candidates/yandex-portal-cas-rehearsal.mjs');
 const {startSyntheticPortalHttp}=await import('../tools/candidates/yandex-portal-http-rehearsal.mjs');
 const route=syntheticPortalRoute(options);
 const initial={id:'synthetic_match',startedAt:1700000000000,opponent:'Synthetic Guests',setsWon:{ours:1,theirs:0},sets:[{ours:25,theirs:21}]};
 const token='fixture:synthetic_http_token';
 const api=syntheticPortalApi({route,initial,owner:options.owner,ownerFixtureToken:token});
 const {origin,close}=await startSyntheticPortalHttp(api);
 try{
  const owner=origin+'/viewer',viewer=owner+'?match=synthetic_match',historical=origin+'/pages?'+scoped+'&archive='+archive;
  const read=async(url,headers={})=>fetch(url,{headers,redirect:'error'});
  const write=(method,expected,body,grant=true)=>fetch(owner,{method,headers:{'If-Match':expected,
   ...(grant?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const first=await read(viewer),retainedTag=first.headers.get('etag');
  assert.equal(first.status,200);assert.deepEqual(await first.json(),initial);
  const same=await read(historical,{'If-None-Match':retainedTag});
  assert.equal(same.status,304);assert.equal(await same.text(),'');
  assert.equal((await write('DELETE',retainedTag,null,false)).status,403);
  assert.equal((await read(viewer,{Origin:'https://elsewhere.test'})).status,403);
  assert.equal((await read(viewer+'&auth='+encodeURIComponent(token))).status,404);
  api.moveBackend('yandex-candidate',{expectedRevision:0,observedDigest:route.read().sha256});
  assert.equal((await write('DELETE',retainedTag)).status,412);
  const candidate=await read(viewer,{'If-None-Match':retainedTag});
  assert.equal(candidate.status,200);
  const tag=candidate.headers.get('etag');
  assert.notEqual(tag,retainedTag);
  assert.equal((await write('PUT',tag,{...initial,privateNote:'x'.repeat(8192)})).status,413);
  const change={...initial,sets:[{ours:25,theirs:22}],privateNote:'не передавать'};
  const changes=await Promise.all([write('PUT',tag,change),write('PUT',tag,change)]);
  assert.deepEqual(changes.map(r=>r.status).sort(),[204,412]);
  const reunited=await read(viewer,{'If-None-Match':tag});
  assert.deepEqual(await reunited.json(),{...initial,sets:change.sets});
  assert.equal(reunited.headers.get('Cache-Control'),'no-store');
  assert.equal((await write('DELETE',reunited.headers.get('etag'))).status,204);
  for(const link of [viewer,historical]){
   const gone=await read(link,{'If-None-Match':reunited.headers.get('etag')});
   assert.equal(gone.status,404);
   assert.equal(await gone.text(),'');
  }
  assert.throws(()=>api.moveBackend('firebase',{expectedRevision:1,observedDigest:route.read().sha256}),/Копии разошлись/);
 }finally{await close();}
});

test('verified rollback keeps new revisions and never resurrects a withdrawn result',async()=>{
 const {syntheticPortalApi}=await import('../tools/candidates/yandex-portal-cas-rehearsal.mjs');
 const route=syntheticPortalRoute(options);
 const initial={id:'synthetic_match',startedAt:1700000000000,opponent:'Synthetic Guests',setsWon:{ours:1,theirs:0},sets:[{ours:25,theirs:21}]};
 const token='fixture:synthetic_rollback_token';
 const api=syntheticPortalApi({route,initial,owner:options.owner,ownerFixtureToken:token});
 const digest=route.read().sha256;
 api.moveBackend('yandex-candidate',{expectedRevision:0,observedDigest:digest});
 const older=api.captureRollback(),currentTag=api.execute(viewer).headers.get('ETag');
 assert.equal(api.execute(viewer,{method:'DELETE',token,ifMatch:currentTag}).status,204);
 assert.throws(()=>api.restoreRollback(older,{confirmed:true}),/устарела/);
 const saved=api.captureRollback();
 assert.throws(()=>api.restoreRollback(saved.replace('"visible":false','"visible":true'),{confirmed:true}),/изменена/);
 assert.throws(()=>api.restoreRollback(saved),/подтверждена/);
 assert.equal(api.restoreRollback(saved,{confirmed:true}),true);
 assert.equal(api.restoreRollback(api.captureRollback(),{confirmed:true}),false);
 api.moveBackend('firebase',{expectedRevision:1,observedDigest:digest});
 assert.equal(api.execute(viewer).status,404);
 assert.equal(api.execute(viewer+'?archive='+archive).status,404);
 assert.equal(api.execute(viewer,{method:'PUT',token,ifMatch:currentTag,body:initial}).status,412);
});
