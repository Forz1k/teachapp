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
