import test from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {DatabaseSync} from 'node:sqlite';
import {SCHEMA} from '../js/db.js';
import {defaultSettings} from '../js/model.js';
import {projectTidData} from '../js/tid-sync.js';
import {deriveTidLedgerKey,dispatchTidLedgerLab,tidLedgerSqlStorage} from '../server/tid-ledger-lab.mjs';
import {openTidClientLabStore} from '../tools/tid-client-store-lab.mjs';
import {createTidClientLab,createTidClientLabScheduler} from '../tools/tid-client-lab.mjs';
const blank=()=>projectTidData(Object.fromEntries(Object.keys(SCHEMA).map(n=>[n,n==='meta'?[defaultSettings()]:[]])));
const cls=id=>({id,name:id,gradeLevel:7});
const identity='a'.repeat(64),auth='b'.repeat(64),epoch='c'.repeat(64),phoneAuth='d'.repeat(64),now=1000;
async function setup(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const sql={exec(q,...args){const s=db.prepare(q);if(q.startsWith('SELECT'))return {toArray:()=>s.all(...args)};s.run(...args);return {toArray:()=>[]};}};
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}};
 const storage=tidLedgerSqlStorage(sql,tx),k=await deriveTidLedgerKey('e'.repeat(64),'demo',identity);
 const state={id:'demo',members:[{role:'owner',identityHash:identity,revokedAt:null,expiresAt:99999,deviceSessions:[{id:'pc',tokenHash:auth,epoch,until:99999},{id:'phone',tokenHash:phoneAuth,epoch,until:99999}]}]};
 const input={lab:true,candidate:true,identityProvider:'firebase',operatorIdentity:identity,auth,epoch,workspaceId:'demo'};
 const run=patch=>dispatchTidLedgerLab({input:{...input,...patch},binding:k.binding,storage,now,loadState:()=>state});
 const makeTransport=token=>{const sent=[],reads=[];return {sent,reads,head:async()=>run({auth:token,method:'GET',path:'head'}),entry:async revision=>{reads.push(revision);return run({auth:token,method:'GET',path:'entry',revision});},append:async body=>{sent.push(structuredClone(body));return run({auth:token,method:'PUT',path:'append',body});}};};
 const indexedDB=new IDBFactory(),opened=[];
 t.after(()=>opened.forEach(s=>s.close()));
 const open=async(name,seed=blank(),binding=k.binding)=>{const s=await openTidClientLabStore({indexedDB,name:'teachapp-tid-lab-'+name,seed,binding});opened.push(s);return s;};
 const pc=makeTransport(auth),phone=makeTransport(phoneAuth);
 const client=(store,transport,opts={})=>createTidClientLab({store,transport,...k,...opts});
 return {k,run,open,client,pc,phone,indexedDB};
}
test('TID client LAB first import, blank second device, offline merge and incremental reads',async t=>{
 const f=await setup(t),seed=blank();seed.classes.push(cls('base'));
 const a=await f.open('pc',seed),b=await f.open('phone'),x=f.client(a,f.pc),y=f.client(b,f.phone);
 assert.equal((await x()).reason,'first-sync');assert.equal(f.pc.sent.length,0);
 assert.equal((await x({initialize:true})).revision,1);
 assert.equal((await y()).revision,1);
 await a.edit(d=>d.classes.push(cls('pc')));await b.edit(d=>d.classes.push(cls('phone')));
 assert.equal((await x()).revision,2);
 assert.equal((await y()).revision,3);
 assert.equal((await x()).revision,3);
 assert.deepEqual((await a.read()).local.classes.map(r=>r.id),['base','pc','phone']);
 assert.deepEqual((await b.read()).local,(await a.read()).local);
 f.pc.reads.length=0;await x();assert.deepEqual(f.pc.reads,[3]);
});
test('TID client LAB lost ACK persists exact ciphertext through restart and preserves intervening edits',async t=>{
 const f=await setup(t),seed=blank();seed.classes.push(cls('base'));
 let a=await f.open('pc',seed),lost=true;
 const transport={...f.pc,append:async p=>{const r=await f.pc.append(p);if(lost){lost=false;throw Error('network lost after commit');}return r;}};
 await assert.rejects(f.client(a,transport)({initialize:true}),/network lost/);
 const staged=await a.read();assert.equal(staged.pending.acked,false);assert.equal(f.run({method:'GET',path:'head'}).body.revision,1);
 a.close();a=await f.open('pc');await a.edit(d=>d.classes.push(cls('offline')));
 const x=f.client(a,transport);const ack=await x();assert.equal(ack.revision,1);assert.equal(ack.pendingLocal,true);
 assert.deepEqual(f.pc.sent[0],f.pc.sent[1]);assert.equal((await a.read()).pending,null);
 assert.deepEqual((await a.read()).local.classes.map(r=>r.id),['base','offline']);
 const sent=await x();assert.equal(sent.revision,2);assert.equal(sent.pendingLocal,false);assert.equal(f.pc.sent.length,3);
 const b=await f.open('phone');await f.client(b,f.phone)();assert.deepEqual((await b.read()).local,(await a.read()).local);
});
test('TID client LAB concurrent server CAS failure keeps local edits and retries after rebase',async t=>{
 const f=await setup(t),seed=blank();seed.classes.push(cls('base'));const a=await f.open('pc',seed),b=await f.open('phone');
 await f.client(a,f.pc)({initialize:true});await f.client(b,f.phone)();
 await a.edit(d=>d.classes.push(cls('pc')));await b.edit(d=>d.classes.push(cls('phone')));
 let raced=false;const y=f.client(b,f.phone);
 const x=f.client(a,{...f.pc,append:async p=>{if(!raced){raced=true;await y();}return f.pc.append(p);}});
 assert.equal((await x()).reason,'remote-changed');assert.equal((await a.read()).pending,null);
 assert.deepEqual((await a.read()).local.classes.map(r=>r.id),['base','pc']);
 assert.equal((await x()).revision,3);await y();assert.deepEqual((await a.read()).local,(await b.read()).local);
});
test('TID client LAB conflicts, stale review and explicit deletion approval',async t=>{
 const f=await setup(t),seed=blank();seed.classes.push(cls('base'));const a=await f.open('pc',seed),b=await f.open('phone'),x=f.client(a,f.pc),y=f.client(b,f.phone);
 await x({initialize:true});await y();await a.edit(d=>d.classes[0].name='PC');await b.edit(d=>d.classes[0].name='Phone');await x();
 const r=await y({review:true});assert.equal(r.status,'conflict');assert.equal(r.details.length,1);
 const resolution={fingerprint:r.fingerprint,choices:{[r.details[0].key]:'local'}};
 await b.edit(d=>d.classes[0].name='Phone newer');assert.equal((await y({resolution})).reason,'changed');
 const fresh=await y({review:true});assert.equal((await y({resolution:{...resolution,fingerprint:fresh.fingerprint}})).status,'synced');
 await x();assert.equal((await a.read()).local.classes[0].name,'Phone newer');
 await b.edit(d=>d.classes=[]);assert.equal((await y()).reason,'deletion');
 const deletion=await y({review:true});assert.equal(deletion.deletes,1);
 assert.equal((await y({resolution:{fingerprint:deletion.fingerprint,choices:{},allowDeletes:true}})).status,'synced');
 assert.equal((await x()).status,'synced');assert.deepEqual((await a.read()).local.classes,[]);
});
test('TID client LAB revoked session, wrong binding and local transaction CAS never discard pending data',async t=>{
 const f=await setup(t),seed=blank();seed.classes.push(cls('base'));const a=await f.open('pc',seed);
 await assert.rejects(f.open('pc',blank(),'f'.repeat(64)),/different account/);
 await assert.rejects(openTidClientLabStore({indexedDB:f.indexedDB,name:'teachapp',seed,binding:f.k.binding}),/isolated/);
 const before=await a.read();await a.edit(d=>d.classes.push(cls('second')));assert.equal(await a.compareAndSwap(before.generation,before),false);
 let allowed=true,revokeOnce=true;const x=f.client(a,{...f.pc,append:async p=>{const ack=await f.pc.append(p);if(revokeOnce){revokeOnce=false;allowed=false;}return ack;}},{permitted:()=>allowed});
 await assert.rejects(x({initialize:true}),/interrupted/);const row=await a.read();assert.ok(row.pending);assert.equal(row.pending.acked,false);
 assert.equal((await x()).status,'interrupted');allowed=true;assert.equal((await x()).revision,1);assert.equal((await a.read()).pending,null);
});
test('TID client LAB scheduler startup, online, timer, manual and stop',async()=>{
 const events=new EventTarget();let tick=null,calls=0,clears=0;
 const clock={setInterval(fn,ms){assert.equal(ms,60000);tick=fn;return 1;},clearInterval(id){assert.equal(id,1);clears++;}};
 const scheduler=createTidClientLabScheduler({run:async()=>{calls++;return {status:'synced'};},events,clock});
 scheduler.start();await Promise.resolve();assert.equal(calls,1);await scheduler.syncNow();assert.equal(calls,2);
 events.dispatchEvent(new Event('online'));await Promise.resolve();assert.equal(calls,3);await tick();assert.equal(calls,4);
 scheduler.stop();events.dispatchEvent(new Event('online'));await scheduler.syncNow();assert.equal(calls,4);assert.equal(clears,1);
});

test('TID client LAB edit during ACK and offline startup preserve exact staged operation',async t=>{
 const f=await setup(t),seed=blank();seed.classes.push(cls('base'));const a=await f.open('pc',seed);
 let online=false,editOnce=true;
 const x=f.client(a,{...f.pc,append:async p=>{const ack=await f.pc.append(p);if(editOnce){editOnce=false;await a.edit(d=>d.classes.push(cls('during-ack')));}return ack;}},{online:()=>online});
 assert.equal((await x({initialize:true})).status,'offline');assert.equal(f.pc.sent.length,0);assert.equal((await a.read()).pending,null);
 online=true;assert.equal((await x({initialize:true})).reason,'local-changed');assert.ok((await a.read()).pending);
 assert.equal((await x()).revision,1);assert.deepEqual(f.pc.sent[0],f.pc.sent[1]);assert.deepEqual((await a.read()).local.classes.map(r=>r.id),['base','during-ack']);
 assert.equal((await x()).revision,2);assert.equal((await a.read()).pending,null);
});

test('TID client capacity denial clears only a provably rejected outbox, unknown denial retains exact ciphertext',async t=>{
 const f=await setup(t),seed=blank();seed.classes.push(cls('base'));const a=await f.open('pc',seed);
 await f.client(a,f.pc)({initialize:true});await a.edit(d=>d.classes.push(cls('local')));
 const transport={...f.pc,append:async()=>({status:507,body:{error:'unknown'}})};
 assert.equal((await f.client(a,transport)()).reason,'outbox-pending');
 const staged=await a.read();assert.ok(staged.pending);
 await a.edit(d=>d.classes.push(cls('later')));
 const denied={...f.pc,append:async p=>{assert.deepEqual(p,staged.pending.packet);return {status:507,body:{error:'ledger-full'}};}};
 assert.deepEqual(await f.client(a,denied)(),{status:'capacity',reason:'ledger-full'});
 const local=await a.read();assert.equal(local.pending,null);assert.deepEqual(local.checkpoint,staged.checkpoint);
 assert.deepEqual(local.local.classes.map(r=>r.id),['base','later','local']);
 assert.equal((await f.client(a,f.pc)()).revision,2);
 assert.equal((await a.read()).pending,null);
});

test('TID v2 changes signal follows visible records, not ACK or checkpoint activity',async t=>{
 const f=await setup(t),seed=blank();seed.classes.push(cls('initial'));
 const a=await f.open('pc',seed),b=await f.open('phone'),x=f.client(a,f.pc),y=f.client(b,f.phone);
 assert.equal((await x({initialize:true})).changed,false);
 assert.equal((await y()).changed,true);
 assert.equal((await y()).changed,false);
 await a.edit(d=>d.classes[0].name='local');
 assert.equal((await x()).changed,false);
 assert.equal((await y()).changed,true);
 assert.equal((await b.read()).local.classes[0].name,'local');
 assert.equal((await y()).changed,false);
});

test('TID v2 reconciles a class rename and unrelated explicit norms level across two offline devices',async t=>{
 const f=await setup(t),seed=blank();seed.classes.push(cls('initial'));
 const a=await f.open('pc',seed),b=await f.open('phone'),x=f.client(a,f.pc),y=f.client(b,f.phone);
 await x({initialize:true});await y();
 await a.edit(d=>d.classes[0].name='new label');
 await b.edit(d=>d.classes[0].gradeLevel=8);
 await x();const merged=await y();
 assert.equal(merged.status,'synced');assert.equal(merged.revision,3);assert.equal(merged.changed,true);
 await x();
 const expected={id:'initial',name:'new label',gradeLevel:8};
 assert.deepEqual((await a.read()).local.classes,[expected]);assert.deepEqual((await b.read()).local.classes,[expected]);
});

test('V2 class rename retains an explicit conflict if old grade level was inferred or a deletion raced',async t=>{
 const f=await setup(t),seed=blank();seed.classes.push({id:'cls',name:'7A'});
 const a=await f.open('pc',seed),b=await f.open('phone'),x=f.client(a,f.pc),y=f.client(b,f.phone);
 await x({initialize:true});await y();await a.edit(d=>d.classes[0].name='8A');await b.edit(d=>d.classes[0].gradeLevel=6);
 await x();const conflict=await y({review:true});
 assert.equal(conflict.status,'conflict');assert.equal(conflict.details[0].base.gradeLevel,undefined);
 assert.equal(conflict.details[0].local.gradeLevel,6);assert.equal(conflict.details[0].remote.name,'8A');
 await b.edit(d=>d.classes=[]);const deletion=await y({review:true});
 assert.equal(deletion.status,'conflict');assert.equal(deletion.details[0].local,null);assert.equal(deletion.details[0].remote.name,'8A');
 assert.equal(f.phone.sent.length,0);assert.equal(f.run({method:'GET',path:'head'}).body.revision,2);
});
