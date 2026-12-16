import test from 'node:test';
import assert from 'node:assert/strict';
import {SCHEMA} from '../js/db.js';
import {defaultSettings} from '../js/model.js';
import {projectTidData,mergeTidData,createTidSyncEngine,TID_CHECKPOINT,tidNeedsFirstReview} from '../js/tid-sync.js';
const names=Object.keys(SCHEMA);
const blank=()=>Object.fromEntries(names.map(n=>[n,n==='meta'?[defaultSettings()]:[]]));
const cls=id=>({id,name:id,gradeLevel:7});
function device(seed){
 let data=structuredClone(seed);
 return {dumpAll:async()=>structuredClone(data),edit:fn=>fn(data),syncTransaction:async(_names,_mode,fn)=>{
  const next=structuredClone(data),stores=Object.fromEntries(names.map(n=>[n,{getAll:async()=>structuredClone(next[n]),delete:async id=>{next[n]=next[n].filter(r=>r.id!==id);},put:async row=>{next[n]=next[n].filter(r=>r.id!==row.id).concat(structuredClone(row));}}]));
  await fn(stores);data=next;
 }};
}
function cloud(){
 let revision=0,envelope=null,writes=0;const binding='a'.repeat(64),key='b'.repeat(64);
 return {writes:()=>writes,runtime(id){
  const actor={uid:'owner',workspace:'demo',deviceId:id,member:{role:'owner'}};
  return {nativeSyncEnabled:true,status:()=>actor,request:async(path,method='GET',body)=>{
   if(path==='account-sync/key')return {binding,key,revision};
   if(method==='PUT'){assert.equal(body.expectedRevision,revision);revision++;writes++;envelope=structuredClone(body.envelope);}
   return {revision,envelope:structuredClone(envelope)};
  }};
 }};
}
test('TID projection contains shared work records but never security settings, old checkpoints or active LIVE drafts',()=>{
 const d=blank();d.meta.push({id:'sync-checkpoint-school',secret:'private'},{id:'local-auth',secret:'private'});
 d.meta[0].theme='dark';d.workRecords.push({id:'exercise-1',kind:'exercise',name:'Test',category:'warmup',activityId:'other',minutes:5,description:'Test',equipment:'',level:'all'});
 const p=projectTidData(d);assert.equal(p.workRecords.length,1);assert.equal(p.meta.length,1);assert.equal(p.meta[0].theme,undefined);assert.doesNotMatch(JSON.stringify(p),/private/);
});
test('Account sync enrolls existing data once, then a blank second device pulls automatically and sequential updates propagate',async()=>{
 const source=blank();source.classes.push(cls('7A'));source.meta.push({id:'sync-checkpoint-school',endpoint:'old',revision:1});
 const pc=device(source),phone=device(blank()),server=cloud(),p=server.runtime('pc'),i=server.runtime('iphone');
 const a=createTidSyncEngine({access:pc}),b=createTidSyncEngine({access:phone});
 assert.equal((await a({runtime:p})).status,'setup');assert.equal(server.writes(),0);
 assert.equal((await a({runtime:p,initialize:true})).status,'synced');assert.equal(server.writes(),1);
 assert.equal((await b({runtime:i})).status,'synced');assert.deepEqual((await phone.dumpAll()).classes,[cls('7A')]);
 assert.equal(server.writes(),1);assert.ok((await pc.dumpAll()).meta.some(r=>r.id==='sync-checkpoint-school'));
 phone.edit(d=>d.classes.push(cls('7B')));assert.equal((await b({runtime:i})).status,'synced');
 assert.equal((await a({runtime:p})).status,'synced');assert.equal((await pc.dumpAll()).classes.length,2);
 assert.equal(server.writes(),2);
 assert.ok((await phone.dumpAll()).meta.some(r=>r.id===TID_CHECKPOINT));
 phone.edit(d=>{d.classes=d.classes.filter(c=>c.id!=='7B');});
 assert.equal((await b({runtime:i})).reason,'deletion');assert.equal(server.writes(),2);
 const preview=await b({runtime:i,review:true});assert.equal(preview.status,'review-ready');assert.equal(preview.deletes,1);assert.equal(server.writes(),2);
 assert.equal((await b({runtime:i,resolution:{fingerprint:preview.fingerprint,choices:{},allowDeletes:true}})).status,'synced');
 assert.equal((await a({runtime:p})).status,'synced');assert.equal((await pc.dumpAll()).classes.length,1);assert.equal(server.writes(),3);
});
test('TID three-way merging preserves disjoint changes and stops same-record conflicts',()=>{
 const base=blank();base.classes.push(cls('7A'));
 const l=structuredClone(base),r=structuredClone(base);l.classes.push(cls('7B'));r.classes.push(cls('7C'));
 assert.equal(mergeTidData(projectTidData(base),projectTidData(l),projectTidData(r)).data.classes.length,3);
 l.classes[0].name='Local';r.classes[0].name='Remote';assert.equal(mergeTidData(projectTidData(base),projectTidData(l),projectTidData(r)).conflicts,1);
});
test('TID refuses account changes and experimental migration before any write',async()=>{
 const d=blank();d.meta.push({id:TID_CHECKPOINT,binding:'f'.repeat(64),revision:1,envelope:{}});
 const pc=device(d),server=cloud(),run=createTidSyncEngine({access:pc});
 assert.equal((await run({runtime:server.runtime('pc'),initialize:true})).reason,'different-account');
 pc.edit(x=>x.meta.push({id:'sync-checkpoint-migration-school'}));
 assert.equal((await run({runtime:server.runtime('pc'),initialize:true})).reason,'legacy-migration');
 assert.equal(server.writes(),0);
});

test('Conflict review is read-only, exact choices are applied and stale review cannot overwrite newer changes',async()=>{
 const seed=blank();seed.classes.push(cls('7A'));const pc=device(seed),phone=device(blank()),server=cloud(),p=server.runtime('pc'),i=server.runtime('iphone'),a=createTidSyncEngine({access:pc}),b=createTidSyncEngine({access:phone});
 await a({runtime:p,initialize:true});await b({runtime:i});pc.edit(d=>d.classes[0].name='PC');phone.edit(d=>d.classes[0].name='Phone');await a({runtime:p});
 const preview=await b({runtime:i,review:true});assert.equal(preview.status,'conflict');assert.equal(preview.details.length,1);assert.equal(server.writes(),2);
 const resolution={fingerprint:preview.fingerprint,choices:{[preview.details[0].key]:'local'},allowDeletes:true};
 assert.equal((await b({runtime:i,review:true,resolution})).status,'review-ready');assert.equal(server.writes(),2);
 phone.edit(d=>d.classes[0].name='New');assert.equal((await b({runtime:i,resolution})).reason,'changed');assert.equal(server.writes(),2);
 const fresh=await b({runtime:i,review:true});assert.equal((await b({runtime:i,resolution:{...resolution,fingerprint:fresh.fingerprint}})).status,'synced');await a({runtime:p});assert.equal((await pc.dumpAll()).classes[0].name,'New');
});

test('First-sync review routes only the first-enrollment guard and does not write until confirmed',async()=>{
 const source=blank(),other=blank();source.classes.push(cls('7A'));other.classes.push(cls('7B'));
 // Both devices use the same non-default school calendar. No actual rollover occurred.
 source.meta[0].year.to=other.meta[0].year.to='2027-06-30';
 const pc=device(source),phone=device(other),server=cloud(),p=server.runtime('pc'),i=server.runtime('phone');
 const a=createTidSyncEngine({access:pc}),b=createTidSyncEngine({access:phone});
 await a({runtime:p,initialize:true});
 const blocked=await b({runtime:i,autoEnroll:true});
 assert.equal(blocked.reason,'first-sync');
 assert.equal(tidNeedsFirstReview({phase:'finished',areas:[blocked]}),true);
 assert.equal(tidNeedsFirstReview({phase:'running',areas:[blocked]}),false);
 assert.equal(tidNeedsFirstReview({phase:'finished',areas:[{status:'review',reason:'different-account'}]}),false);
 assert.equal(tidNeedsFirstReview(null),false);
 const preview=await b({runtime:i,initialize:true,review:true});
 assert.equal(preview.status,'review-ready');assert.equal(preview.deletes,0);
 assert.equal(server.writes(),1);assert.deepEqual((await phone.dumpAll()).classes,[cls('7B')]);
 const applied=await b({runtime:i,initialize:true,resolution:{fingerprint:preview.fingerprint,choices:{},allowDeletes:false}});
 assert.equal(applied.status,'synced');assert.equal(server.writes(),2);
 assert.deepEqual((await phone.dumpAll()).classes.map(x=>x.id).sort(),['7A','7B']);
 assert.equal((await b({runtime:i})).status,'synced');
 assert.equal((await a({runtime:p})).status,'synced');
 assert.deepEqual((await pc.dumpAll()).classes.map(x=>x.id).sort(),['7A','7B']);
});

test('First union with distinct calendars requests explicit settings choice and preserves both devices’ records',async()=>{
 const source=blank(),other=blank();
 source.classes.push(cls('7A'),{...cls('shared'),name:'Cloud'});
 other.classes.push(cls('7B'),{...cls('shared'),name:'PC'});
 source.meta[0].year.to='2027-06-30';
 const phone=device(source),pc=device(other),server=cloud(),i=server.runtime('phone'),p=server.runtime('pc');
 const a=createTidSyncEngine({access:phone}),b=createTidSyncEngine({access:pc});
 await a({runtime:i,initialize:true});
 const preview=await b({runtime:p,initialize:true,review:true});
 assert.equal(preview.status,'conflict');assert.equal(preview.details.length,2);
 const settings=preview.details.find(row=>row.store==='meta');
 const shared=preview.details.find(row=>row.store==='classes');
 assert.equal(settings.id,'settings');assert.equal(settings.base,null);
 assert.equal(settings.remote.year.to,'2027-06-30');assert.equal(settings.local.year.to,'2027-05-31');
 assert.equal(server.writes(),1);
 assert.equal((await b({runtime:p,initialize:true})).status,'conflict');
 assert.equal(server.writes(),1);
 const incomplete={fingerprint:preview.fingerprint,choices:{[settings.key]:'remote'},allowDeletes:false};
 assert.equal((await b({runtime:p,initialize:true,review:true,resolution:incomplete})).status,'conflict');
 const resolution={...incomplete,choices:{...incomplete.choices,[shared.key]:'local'}};
 const ready=await b({runtime:p,initialize:true,review:true,resolution});
 assert.equal(ready.status,'review-ready');assert.equal(ready.deletes,0);assert.equal(server.writes(),1);
 assert.equal((await b({runtime:p,initialize:true,resolution})).status,'synced');
 assert.equal(server.writes(),2);
 assert.equal((await a({runtime:i})).status,'synced');
 for(const d of [await pc.dumpAll(),await phone.dumpAll()]){
  assert.deepEqual(d.classes.map(x=>x.id).sort(),['7A','7B','shared']);
  assert.equal(d.classes.find(x=>x.id==='shared').name,'PC');
  assert.equal(d.meta.find(x=>x.id==='settings').year.to,'2027-06-30');
 }
});
test('Actual concurrent calendar change and school edits after enrollment still block unsafe merge',()=>{
 const base=blank(),left=blank(),right=blank();
 left.meta[0].year.to='2027-06-30';right.classes.push(cls('7A'));
 assert.throws(()=>mergeTidData(projectTidData(base),projectTidData(left),projectTidData(right)),/Учебный год изменён/);
});

test('Protected delta fast follow-up is bounded, jittered and respects Retry-After',async()=>{
 const {protectedTidRetryDelay,tidSyncLabel}=await import('../js/tid-sync.js');
 const report=row=>({phase:'finished',areas:[row]});
 const delay=(row,attempt=0)=>protectedTidRetryDelay(report(row),attempt,()=>.5);
 assert.equal(delay({status:'synced',pendingLocal:true}),1250);
 assert.equal(delay({status:'retry',reason:'local-changed'},1),3250);
 assert.equal(delay({status:'error',retryable:true,retryAfter:17}),17250);
 assert.equal(delay({status:'synced',pendingLocal:true},2),null);
 for(const row of [{status:'conflict'},{status:'review',reason:'deletion'},{status:'synced'},{status:'error',reason:'sign-in'},{status:'capacity'}])assert.equal(delay(row),null);
 assert.match(tidSyncLabel(report({status:'synced',pendingLocal:true})),/ждут отправки/);
});
