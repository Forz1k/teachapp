import test from 'node:test';
import assert from 'node:assert/strict';
import {makeRehearsal} from '../js/volleyball.js';
import {primaryPortal,rehearsalLink,rehearsalSlug,rehearsalProjection,readRehearsalPortal,viewerTarget} from '../js/public-portal.js';
import {writeRehearsalSnapshot,syncPortalMatch,setRehearsalPublicEnabled,rehearsalPublicEnabled} from '../js/public-publisher.js';
const d=makeRehearsal({short:true,id:'fixture',now:new Date('2026-12-02T09:00:00Z')});
test('rehearsal route is isolated from main and strips result/fixture targets',()=>{
 const url=rehearsalLink('https://example.com/teachapp/',d.id),route=viewerTarget(url+'&match=real&fixture=real');
 assert.equal(route.testId,d.id);assert.equal(route.primary,false);assert.equal(route.share,url);
 assert.notEqual(route.address,viewerTarget('https://example.com/teachapp/live/').address);
 assert.ok(rehearsalSlug(d.id).startsWith(primaryPortal.slug+'-rehearsal-'));
 assert.throws(()=>rehearsalSlug('../bad'));
});
test('rehearsal projection only includes synthetic public match, no archive or schedule',()=>{
 const p=rehearsalProjection(d);assert.equal(p.team,'ТЕСТ · Синие');assert.equal(p.match.id,d.id);assert.deepEqual(p.archive,[]);assert.deepEqual(p.schedule,[]);
 assert.equal(readRehearsalPortal(p,d.id).match.id,d.id);assert.equal(readRehearsalPortal(p,'test-other'),null);
 assert.equal(readRehearsalPortal({...p,team:'Real'},d.id),null);
 assert.equal(readRehearsalPortal({...p,archive:[{id:'real'}]},d.id),null);
 assert.throws(()=>rehearsalProjection({...d,teamId:'real'}));
 assert.equal(syncPortalMatch(d,{start:true}),false);
});
test('conditional test publication never replaces unexpected data, clear is scoped',async()=>{
 const p=rehearsalProjection(d);let remote=null,ops=[];
 const client={readVersion:async()=>({data:remote,etag:'v'}),write:async(data,etag)=>{ops.push(['write',etag]);remote=data;return {data};},remove:async etag=>{ops.push(['remove',etag]);remote=null;}};
 await writeRehearsalSnapshot(client,d);assert.equal(remote.match.id,d.id);
 await writeRehearsalSnapshot(client,d,{clear:true});assert.deepEqual(ops,[['write','v'],['remove','v']]);
 await writeRehearsalSnapshot(client,d,{clear:true});assert.equal(ops.length,2);
 remote={...p,team:'Real'};await assert.rejects(writeRehearsalSnapshot(client,d),/другие данные/);await assert.rejects(writeRehearsalSnapshot(client,d,{clear:true}),/другие данные/);assert.equal(ops.length,2);
});
test('opt-in is scoped to one draft',()=>{
 const m=new Map(),storage={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};
 assert.equal(rehearsalPublicEnabled(d.id,storage),false);setRehearsalPublicEnabled(d.id,true,storage);assert.equal(rehearsalPublicEnabled(d.id,storage),true);assert.equal(rehearsalPublicEnabled('test-other',storage),false);setRehearsalPublicEnabled(d.id,false,storage);assert.equal(m.size,0);
});
