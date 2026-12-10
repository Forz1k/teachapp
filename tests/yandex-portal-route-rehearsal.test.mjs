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
