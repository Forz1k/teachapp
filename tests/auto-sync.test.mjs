import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import * as db from '../js/db.js';
import {defaultSettings} from '../js/model.js';
import {prepareSync,executeSync,syncPersonalArea,localSyncState,disconnectSync,relayClient,describeSyncConflict,syncUploadBytes,localScopeUploadSize,projectScope,defaultCloudflarePacketLimit} from '../js/sync.js';
import {createPersonalCode} from '../js/personal-sync.js';
import {runPersonalSync,openSyncSession,autoSyncStatus,syncRetryDelay} from '../js/auto-sync.js';
const endpoint='https://sync.example.test',area='school',password='synthetic-only-long-passphrase';
const empty=()=>Object.fromEntries(Object.keys(db.SCHEMA).map(n=>[n,[]]));
test('auto never initializes, avoids redundant PUT, pulls without revision churn and blocks deletion',async()=>{
 let remote={revision:0,envelope:null},writes=0;
 const client={get:async()=>structuredClone(remote),put:async(revision,envelope)=>{assert.equal(revision,remote.revision);writes++;remote={revision:revision+1,envelope};return structuredClone(remote);}};
 const params={area,endpoint,password,client};
 const sync=async()=>executeSync({plan:await prepareSync(params),choices:{},password,client,confirmed:true});
 await db.replaceAll(empty());await db.put('meta',defaultSettings());
 assert.equal((await syncPersonalArea(params)).status,'setup');assert.equal(writes,0);
 await sync();assert.equal(writes,1);
 const a=await db.dumpAll();
 assert.equal((await syncPersonalArea(params)).status,'synced');assert.equal(writes,1);
 await db.put('classes',{id:'c1',name:'Synthetic class'});
 assert.equal((await syncPersonalArea(params)).status,'synced');assert.equal(writes,2);
 const b=await db.dumpAll();
 await db.replaceAll(a);
 const pull=await syncPersonalArea(params);
 assert.equal(pull.status,'synced');assert.equal(pull.changed,true);assert.equal(writes,2);
 assert.ok(await db.get('classes','c1'));
 await db.del('classes','c1');
 assert.equal((await syncPersonalArea(params)).status,'review');assert.equal(writes,2);
 await db.replaceAll(b);
});
test('runner stays local when disconnected and treats areas independently',async()=>{
 const code=createPersonalCode(endpoint),seen=[];
 const opts={getCode:()=>code,clientFactory:()=>({}),runArea:async ({area})=>{seen.push(area);if(area==='school')throw Error('synthetic');return {area,status:'synced'};}};
 assert.equal((await runPersonalSync({...opts,getCode:()=>null})).phase,'off');
 assert.equal((await runPersonalSync({...opts,online:()=>false})).phase,'offline');assert.deepEqual(seen,[]);
 const result=await runPersonalSync(opts);
 assert.deepEqual(result.areas.map(x=>x.status),['error','synced']);
 assert.deepEqual(seen,['school','coach']);
 assert.equal(await openSyncSession(null),null);
});

test('offline and disconnected states replace stale successful status',async()=>{
 const code=createPersonalCode(endpoint);
 const opts={getCode:()=>code,online:()=>true,clientFactory:()=>({}),runArea:async({area})=>({area,status:'synced'})};
 const result=await runPersonalSync(opts);
 assert.equal(result.phase,'finished');
 assert.ok(result.areas.every(x=>Number.isFinite(Date.parse(x.successfulAt))));
 await runPersonalSync({...opts,online:()=>false});
 assert.deepEqual(autoSyncStatus(),{phase:'offline',areas:[],at:null});
 await runPersonalSync({...opts,getCode:()=>null});
 assert.deepEqual(autoSyncStatus(),{phase:'off',areas:[],at:null});
});
test('network loss between areas is not reported as a complete exchange',async()=>{
 const code=createPersonalCode(endpoint),seen=[];
 let online=true;
 const report=await runPersonalSync({getCode:()=>code,online:()=>online,clientFactory:()=>({}),runArea:async({area})=>{
  seen.push(area);online=false;return {area,status:'synced'};
 }});
 assert.equal(report.phase,'interrupted');
 assert.deepEqual(seen,['school']);
 assert.deepEqual(report.areas.map(x=>x.status),['synced','paused']);
 assert.ok(report.areas[0].successfulAt);
 assert.equal(report.areas[1].successfulAt,undefined);
});
test('concurrent offline request cannot reset active exchange',async()=>{
 const code=createPersonalCode(endpoint);
 let release,entered;
 const started=new Promise(resolve=>{entered=resolve;});
 const wait=new Promise(resolve=>{release=resolve;});
 const opts={getCode:()=>code,online:()=>true,clientFactory:()=>({}),runArea:async({area})=>{entered();await wait;return {area,status:'synced'};}};
 const active=runPersonalSync(opts);
 await started;
 try{
  assert.equal((await runPersonalSync({...opts,online:()=>false})).phase,'running');
  assert.equal(autoSyncStatus().phase,'running');
 }finally{release();await active;}
 assert.equal(autoSyncStatus().phase,'finished');
});

test('local state detects unsent changes and retains only matching confirmation metadata',async()=>{
 let remote={revision:0,envelope:null},writes=0;
 const client={get:async()=>structuredClone(remote),put:async(revision,envelope)=>{
  assert.equal(revision,remote.revision);writes++;remote={revision:revision+1,envelope};return structuredClone(remote);
 }};
 const params={area,endpoint,password,client};
 await db.replaceAll(empty());await db.put('meta',defaultSettings());
 assert.equal((await localSyncState(params)).status,'setup');
 await executeSync({plan:await prepareSync(params),choices:{},password,client,confirmed:true});
 const first=await localSyncState(params);
 assert.equal(first.status,'clean');assert.equal(first.revision,1);
 assert.ok(Number.isFinite(Date.parse(first.successfulAt)));
 const before=await db.get('meta','sync-checkpoint-school');
 await syncPersonalArea(params);
 assert.equal(writes,1);
 assert.deepEqual(await db.get('meta','sync-checkpoint-school'),before);
 await db.put('classes',{id:'pending-class',name:'Synthetic class'});
 assert.equal((await localSyncState(params)).status,'pending');
 assert.equal(writes,1);
 assert.equal((await localSyncState({...params,endpoint:'https://other.example.test'})).status,'review');
 await syncPersonalArea(params);
 assert.equal(writes,2);
 const next=await localSyncState(params);
 assert.equal(next.status,'clean');assert.equal(next.revision,2);
 assert.ok(Number.isFinite(Date.parse(next.successfulAt)));
 const record=await db.get('meta','sync-checkpoint-status-school');
 await db.put('meta',{...record,revision:1});
 assert.equal((await localSyncState(params)).successfulAt,null);
 await disconnectSync(area,true);
 assert.equal((await localSyncState(params)).status,'setup');
 assert.equal(await db.get('meta','sync-checkpoint-status-school'),undefined);
 assert.ok(await db.get('classes','pending-class'));
});

test('only transient transport failures receive bounded expedited retries',async()=>{
 const token='a'.repeat(43);
 const clientFor=status=>relayClient(endpoint,area,token,{fetcher:async()=>new Response('{}',{status})});
 await assert.rejects(clientFor(503).get(),e=>e.retryable===true);
 await assert.rejects(clientFor(401).get(),e=>e.retryable!==true);
 await assert.rejects(clientFor(409).get(),e=>e.retryable!==true);
 await assert.rejects(clientFor(429).get(),e=>e.retryable!==true);
 const offline=relayClient(endpoint,area,token,{fetcher:async()=>{throw new TypeError('synthetic network error');}});
 await assert.rejects(offline.get(),e=>e.retryable===true);
 const code=createPersonalCode(endpoint);
 const report=await runPersonalSync({getCode:()=>code,online:()=>true,clientFactory:()=>({}),runArea:async({area})=>{
  if(area==='school')throw Object.assign(Error('temporary'),{retryable:true});return {area,status:'synced'};
 }});
 assert.equal(report.areas[0].retryable,true);
 assert.equal(syncRetryDelay(report,0),5000);
 assert.equal(syncRetryDelay(report,1),15000);
 assert.equal(syncRetryDelay(report,2),null);
 assert.equal(syncRetryDelay({phase:'finished',areas:[{status:'conflict'}]},0),null);
 assert.equal(syncRetryDelay({...report,phase:'interrupted'},0),null);
});

test('conflict summary explains only divergent fields and does not modify records',()=>{
 const base={id:'a',mark:3,note:'old',same:true};
 const local={...base,mark:4},remote={...base,mark:5,note:'new'};
 const originals=structuredClone({base,local,remote});
 const result=describeSyncConflict({base,local,remote});
 assert.equal(result.kind,'changed');
 assert.deepEqual(result.fields,[
  {key:'mark',local:4,remote:5,localChanged:true,remoteChanged:true},
  {key:'note',local:'old',remote:'new',localChanged:false,remoteChanged:true}
 ]);
 assert.deepEqual({base,local,remote},originals);
 assert.equal(describeSyncConflict({base,local:null,remote}).kind,'deleted');
 assert.equal(describeSyncConflict({base:null,local,remote}).kind,'created');
});

test('Sync packet byte estimate equals real encrypted PUT, including non-ASCII data',async()=>{
 const data=empty();data.meta.push(defaultSettings());data.classes.push({id:'c-size',name:'Класс «А» 🏐'});
 const before=structuredClone(data),snapshot=projectScope(data,'school');
 const estimate=localScopeUploadSize(data,'school');
 assert.deepEqual(data,before);assert.equal(estimate.bytes,syncUploadBytes(snapshot,{area:'school',workspaceId:'00000000-0000-4000-8000-000000000000',expectedRevision:0}));
 assert.equal(defaultCloudflarePacketLimit,1048576);assert.ok(estimate.bytes>0);
 await db.replaceAll(data);let writes=0;
 const client={get:async()=>({revision:0,envelope:null}),put:async(expectedRevision,envelope)=>{
  writes++;
  assert.equal(new TextEncoder().encode(JSON.stringify({expectedRevision,envelope})).length,estimate.bytes);
  return {revision:1,envelope};
 }};
 const plan=await prepareSync({area,endpoint,password,client});
 await executeSync({plan,choices:{},password,client,confirmed:true});assert.equal(writes,1);
});
test('413 identifies oversized packet without fast retry or leaking error content',async()=>{
 const client=relayClient(endpoint,area,'a'.repeat(43),{fetcher:async()=>new Response('{}',{status:413})});
 await assert.rejects(client.put(0,{}),e=>e.code==='packet-too-large'&&!e.retryable);
 const code=createPersonalCode(endpoint);
 const report=await runPersonalSync({getCode:()=>code,online:()=>true,clientFactory:()=>client,runArea:async({area})=>{
  if(area==='school')await client.put(0,{});
  return {area,status:'synced'};
 }});
 assert.equal(report.areas[0].status,'error');assert.equal(report.areas[0].reason,'packet-too-large');assert.equal(syncRetryDelay(report,0),null);
 assert.equal(report.areas[1].status,'synced');
});

test('Foreground permission loss is latched across the attempt and does not start the second area',async()=>{
 const code=createPersonalCode(endpoint);let allowed=true,seen=[];
 const report=await runPersonalSync({getCode:()=>code,online:()=>true,permitted:()=>allowed,clientFactory:()=>({}),runArea:async({area,stillAllowed})=>{
  seen.push(area);allowed=false;assert.equal(stillAllowed(),false);allowed=true;assert.equal(stillAllowed(),false);return {area,status:'paused'};
 }});
 assert.equal(report.phase,'interrupted');assert.deepEqual(seen,['school']);assert.deepEqual(report.areas.map(r=>r.status),['paused','paused']);
});

test('Future backup format is surfaced as an update requirement without accelerated retry',async()=>{
 const code=createPersonalCode(endpoint);
 const report=await runPersonalSync({getCode:()=>code,online:()=>true,clientFactory:()=>({}),runArea:async({area})=>{if(area==='school')throw Object.assign(Error('future format'),{code:'newer-backup-format'});return {area,status:'synced'};}});
 assert.equal(report.areas[0].status,'error');assert.equal(report.areas[0].reason,'newer-backup-format');assert.equal(syncRetryDelay(report,0),null);assert.equal(report.areas[1].status,'synced');
});

test('foreground cancellation discards a late TID response and forwards the attempt signal',async()=>{
 const {syncAttemptRuntime}=await import('../js/auto-sync.js');
 const controller=new AbortController();
 let finish,received;
 const source=new Promise(resolve=>{finish=resolve;});
 const client=syncAttemptRuntime({request(path,method,body,options){received=[path,method,body,options.signal];return source;}},controller.signal);
 const result=client.request('account-sync/snapshot','GET');
 await Promise.resolve();
 assert.deepEqual(received,['account-sync/snapshot','GET',undefined,controller.signal]);
 controller.abort();
 await assert.rejects(result,{name:'AbortError'});
 finish({revision:4}); // no late response can feed the attempt after cancellation
 await assert.rejects(client.request('account-sync/snapshot','PUT',{expectedRevision:4}),{name:'AbortError'});
 assert.equal(received[1],'GET');
});

test('legacy foreground cancellation unwinds a hung transport without entering another area',async()=>{
 const controller=new AbortController(),code=createPersonalCode(endpoint);
 let finish,entered;const pending=new Promise(resolve=>{finish=resolve;}),started=new Promise(resolve=>{entered=resolve;});
 const result=runPersonalSync({getCode:()=>code,signal:controller.signal,
  clientFactory:(_endpoint,_area,_token,options)=>{assert.equal(options.signal,controller.signal);return {get:()=>{entered();return pending;}};},
  runArea:async({client})=>client.get(),
 });
 await started;controller.abort();const status=await result;
 assert.equal(status.phase,'interrupted');assert.deepEqual(status.areas.map(x=>x.status),['paused','paused']);
 finish({revision:4});
});

test('Committed edits are batched, rate bounded and canceled across account changes or closed editing gates',async()=>{
 const {createCommitSyncTrigger}=await import('../js/auto-sync.js');
 let now=0,timer=null,scope='owner/a/pc',allowed=true,runs=0;
 const trigger=createCommitSyncTrigger({run:()=>{runs++;},scope:()=>scope,allowed:()=>allowed,now:()=>now,
  set(fn,delay){assert.equal(timer,null);timer={fn,at:now+delay};return timer;},
  clear(id){assert.equal(timer,id);timer=null;}});
 function tick(t){now=t;if(timer?.at<=now){const {fn}=timer;timer=null;fn();}}
 trigger.note();tick(600);trigger.note();tick(1799);assert.equal(runs,0);
 tick(1800);assert.equal(runs,1);assert.equal(trigger.isDirty(),true);
 const previous=trigger.version();tick(1900);trigger.note();trigger.settle(previous);
 assert.equal(timer.at,9800);assert.equal(trigger.isDirty(),true);
 allowed=false;tick(9800);assert.equal(runs,1);assert.equal(timer,null);assert.equal(trigger.isDirty(),true);
 allowed=true;trigger.settle(trigger.version());assert.equal(trigger.isDirty(),false);
 trigger.note();scope='owner/b/other';tick(11200);assert.equal(runs,1);
 trigger.reset();trigger.note();tick(12400);assert.equal(runs,2);
 trigger.note();trigger.reset();tick(30000);assert.equal(runs,2);assert.equal(trigger.isDirty(),false);
});
