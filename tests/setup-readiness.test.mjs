import test from 'node:test';
import assert from 'node:assert/strict';
import {setupReadinessMonitor,checkLiveReadiness} from '../js/public-publisher.js';

test('preparation starts a single background check and discards results from before network loss',async()=>{
 let connected=true,calls=0,resolve;
 const observed=[];
 const monitor=setupReadinessMonitor({
  check:()=>{calls++;return new Promise(r=>{resolve=r;});},
  render:r=>observed.push(r.state),online:()=>connected,visible:()=>true
 });
 const initial=monitor.refresh();
 assert.deepEqual(observed,['checking']);
 connected=false;await monitor.refresh();
 assert.deepEqual(observed,['checking','offline']);
 connected=true;await monitor.refresh();await monitor.refresh();
 assert.equal(calls,1);
 resolve({state:'ready'});await initial;
 assert.equal(calls,2);
 assert.deepEqual(observed,['checking','offline','checking']);
 resolve({state:'auth'});await Promise.resolve();
 assert.deepEqual(observed,['checking','offline','checking','auth']);
});
test('a replaced setup does not report late errors or reopen the probe',async()=>{
 let reject,calls=0;
 const states=[];
 const monitor=setupReadinessMonitor({check:()=>{calls++;return new Promise((_,r)=>{reject=r;});},render:r=>states.push(r.state),online:()=>true,visible:()=>true});
 const checking=monitor.refresh();await monitor.refresh();
 monitor.stop();reject(Error('private error'));
 await checking;await monitor.refresh();
 assert.deepEqual(states,['checking']);assert.equal(calls,1);
});
test('unpublished teams do not restore credentials, contact Firebase, or opt into publication',async()=>{
 const original=globalThis.localStorage;
 const saved={enabled:false,accountLinked:true,rememberLogin:true};
 const key='teachapp:public-portal:prep-private-fixture';
 const map=new Map([[key,JSON.stringify(saved)]]);
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>map.get(k)??null,setItem(){assert.fail('readiness must not write an unpublished team');}}});
 try{
  assert.equal((await checkLiveReadiness('prep-private-fixture',{fetcher(){assert.fail('readiness must not contact Firebase for unpublished team');}})).state,'disabled');
 }finally{
  if(original===undefined)delete globalThis.localStorage;else Object.defineProperty(globalThis,'localStorage',{configurable:true,value:original});
 }
});

test('announcement accepts a valid local wall-clock time without rolling invalid values',async()=>{
 const {announcementTime}=await import('../js/match-setup-draft.js');
 assert.equal(announcementTime('2027-01-08','12:30'),new Date(2027,0,8,12,30).getTime());
 for(const [date,time] of [['2027-02-29','12:30'],['2027-04-31','08:00'],['2027-01-08','24:00'],['2027-01-08','13:60'],['2027-01-08','']])assert.equal(announcementTime(date,time),null);
});

test('publisher role checks only its own flag and does not infer a revoked role from legacy rules',async()=>{
 const {firebasePublisher}=await import('../js/firebase-portal.js');
 let reply=Response.json(true);
 const session={uid:'synthetic_owner',getToken:async()=> 'synthetic-token'};
 const checked=[];
 const client=firebasePublisher('https://demo-default-rtdb.firebaseio.com','synthetic',session,async(url,options)=>{
  const u=new URL(url);
  assert.equal(u.pathname,'/publishers/synthetic_owner.json');
  assert.equal(u.searchParams.get('auth'),'synthetic-token');
  assert.equal(options.redirect,'error');
  checked.push(options.method??'GET');
  return reply;
 });
 assert.equal(await client.readPublishingGrant(),'granted');
 reply=Response.json(null);
 assert.equal(await client.readPublishingGrant(),'denied');
 reply=Response.json(false);
 assert.equal(await client.readPublishingGrant(),'denied');
 reply=Response.json({invalid:true});
 assert.equal(await client.readPublishingGrant(),'unknown');
 reply=Response.json({error:'permission denied'},{status:401});
 assert.equal(await client.readPublishingGrant(),'unknown');
 assert.deepEqual(checked,Array(5).fill('GET'));
});
