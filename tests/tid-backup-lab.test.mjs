import test from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {DatabaseSync} from 'node:sqlite';
import {SCHEMA} from '../js/db.js';
import {defaultSettings} from '../js/model.js';
import {projectTidData} from '../js/tid-sync.js';
import {deriveTidLedgerKey,dispatchTidLedgerLab,tidLedgerSqlStorage} from '../server/tid-ledger-lab.mjs';
import {dispatchTidBackupLab,tidBackupSqlStorage} from '../server/tid-backup-lab.mjs';
import {TID_BACKUP_LIMITS,sealTidBackup,tidBackupKey} from '../server/tid-backup-wire-lab.mjs';
import {createTidBackupLab,verifyTidBackup,restoreTidRecordsLab} from '../tools/tid-backup-client-lab.mjs';
import {recoverTidLedger,prepareTidCompaction} from '../tools/tid-ledger-recovery-lab.mjs';
import {openTidClientLabStore} from '../tools/tid-client-store-lab.mjs';
import {createTidClientLab,createTidClientLabScheduler} from '../tools/tid-client-lab.mjs';
const blank=()=>projectTidData(Object.fromEntries(Object.keys(SCHEMA).map(n=>[n,n==='meta'?[defaultSettings()]:[]])));
const cls=id=>({id,name:id,gradeLevel:7});
const identity='a'.repeat(64),auth='b'.repeat(64),epoch='c'.repeat(64),phoneAuth='d'.repeat(64),now=1000;
async function setup(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 let fail=false;const sql={exec(q,...args){if(fail&&q.startsWith('INSERT INTO tid_backup_lab_part'))throw Error('injected backup failure');const s=db.prepare(q);if(q.startsWith('SELECT'))return {toArray:()=>s.all(...args)};s.run(...args);return {toArray:()=>[]};}};
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}};
 const storage=tidLedgerSqlStorage(sql,tx),k=await deriveTidLedgerKey('e'.repeat(64),'demo',identity);
 const state={id:'demo',members:[{role:'owner',identityHash:identity,revokedAt:null,expiresAt:999999999,deviceSessions:[{id:'pc',tokenHash:auth,epoch,until:999999999},{id:'phone',tokenHash:phoneAuth,epoch,until:999999999}]}]};
 const archive=tidBackupSqlStorage(sql,tx);let clock=now;
 const input={lab:true,candidate:true,identityProvider:'firebase',operatorIdentity:identity,auth,epoch,workspaceId:'demo'};
 const run=patch=>dispatchTidLedgerLab({input:{...input,...patch},binding:k.binding,storage,now,loadState:()=>state});
 const makeTransport=token=>{const sent=[],reads=[];return {sent,reads,head:async()=>run({auth:token,method:'GET',path:'head'}),entry:async revision=>{reads.push(revision);return run({auth:token,method:'GET',path:'entry',revision});},append:async body=>{sent.push(structuredClone(body));return run({auth:token,method:'PUT',path:'append',body});}};};
 const indexedDB=new IDBFactory(),opened=[];
 t.after(()=>opened.forEach(s=>s.close()));
 const open=async(name,seed=blank(),binding=k.binding)=>{const s=await openTidClientLabStore({indexedDB,name:'teachapp-tid-lab-'+name,seed,binding});opened.push(s);return s;};
 const pc=makeTransport(auth),phone=makeTransport(phoneAuth);
 const client=(store,transport,opts={})=>createTidClientLab({store,transport,...k,...opts});
 const backup=patch=>dispatchTidBackupLab({input:{...input,...patch},binding:k.binding,ledger:storage,storage:archive,now:clock,loadState:()=>state});
 const transport={list:async()=>backup({method:'GET',path:'list'}),copy:async id=>backup({method:'GET',path:'copy',id}),put:async body=>backup({method:'PUT',path:'copy',body})};
 const ledger={getHead:async()=> (await pc.head()).body,getEntry:pc.entry};
 const makeBackup=opts=>createTidBackupLab({...k,transport,ledger,now:clock,...opts});
 return {k,run,open,client,pc,phone,indexedDB,backup,transport,ledger,makeBackup,advance:()=>{clock+=TID_BACKUP_LIMITS.interval;},fail:v=>{fail=v;},db,state};
}

async function seeded(t){
 const f=await setup(t),seed=blank();seed.classes.push(cls('base'),cls('deleted'));
 const a=await f.open('pc',seed),x=f.client(a,f.pc);
 assert.equal((await x({initialize:true})).revision,1);
 return {...f,a,x};
}
test('TID backup LAB daily due policy, manual verification, independent key and archive survives compaction',async t=>{
 const f=await seeded(t);
 assert.notEqual(await tidBackupKey(f.k.key,f.k.binding),f.k.key);
 const one=await f.makeBackup();assert.equal(one.status,'verified');assert.equal(one.revision,1);
 assert.equal((await f.makeBackup()).status,'not-due');
 assert.equal((await f.makeBackup({manual:true})).id,one.id);
 await f.a.edit(d=>d.classes.push(cls('new')));await f.x();
 assert.equal((await f.makeBackup()).status,'not-due');
 f.advance();const two=await f.makeBackup();assert.equal(two.revision,2);
 const compact=await prepareTidCompaction({...f.k,...f.ledger},{requestId:'1'.repeat(32),backupVerified:true});
 assert.equal(f.run({method:'PUT',path:'append',body:compact,allowCompaction:true}).status,201);
 assert.equal(f.run({method:'GET',path:'entry',revision:1}).status,410);
 const old=await verifyTidBackup((await f.transport.copy(one.id)).body,f.k);
 assert.deepEqual(old.data.classes.map(r=>r.id),['base','deleted']);
 assert.deepEqual((await f.transport.list()).body.copies.map(r=>r.revision),[2,1]);
});
test('TID backup LAB CAS, exact replay, foreign role, rollback and corrupt chunk rejection',async t=>{
 const f=await seeded(t),current=await recoverTidLedger({...f.k,...f.ledger});
 const value={format:1,binding:f.k.binding,revision:1,digest:current.digest,data:current.data};
 const packet=await sealTidBackup(value,f.k.key,{binding:f.k.binding,requestId:'a'.repeat(32),revision:1});
 const put=()=>f.backup({method:'PUT',path:'copy',body:packet});
 f.fail(true);assert.throws(put,/injected backup failure/);f.fail(false);
 assert.equal((await f.transport.list()).body.copies.length,0);
 for(const table of ['tid_backup_lab_copy','tid_backup_lab_part','tid_backup_lab_receipt'])assert.equal(f.db.prepare('SELECT COUNT(*) n FROM '+table).get().n,0);
 assert.equal(put().status,201);assert.equal(put().status,200);
 assert.equal(f.backup({method:'GET',path:'copy',id:packet.requestId,auth:'f'.repeat(64)}).status,401);
 f.state.members[0].role='coach';assert.equal(put().status,401);f.state.members[0].role='owner';
 await f.a.edit(d=>d.classes.push(cls('latest')));await f.x();
 const stale=await sealTidBackup(value,f.k.key,{binding:f.k.binding,requestId:'b'.repeat(32),revision:1});
 assert.equal(f.backup({method:'PUT',path:'copy',body:stale}).body.error,'revision');
 const changed=await sealTidBackup(value,f.k.key,{binding:f.k.binding,requestId:packet.requestId,revision:1});
 assert.equal(f.backup({method:'PUT',path:'copy',body:changed}).body.error,'request-id-reused');
 f.db.exec("UPDATE tid_backup_lab_part SET data='invalid'");
 await assert.rejects(f.transport.copy(packet.requestId),/chunks corrupted/);
});
test('TID backup LAB bounded history, explicit pruning, last copy protection and retained nonce receipt',async t=>{
 const f=await seeded(t),first=await f.makeBackup({manual:true});
 const firstPacket=(await f.transport.copy(first.id)).body.packet;
 for(let i=2;i<=TID_BACKUP_LIMITS.copies;i++){await f.a.edit(d=>d.classes.push(cls('class-'+i)));await f.x();assert.equal((await f.makeBackup({manual:true})).status,'verified');}
 await f.a.edit(d=>d.classes.push(cls('overflow')));await f.x();
 assert.equal((await f.makeBackup({manual:true})).reason,'backup-full');
 const newest=(await f.transport.list()).body.copies[0].id;
 const prune=(id,expectedNewest,confirmed=true)=>f.backup({method:'DELETE',path:'copy',body:{id,expectedNewest,confirmed}});
 assert.equal(prune(newest,newest).status,409);assert.equal(prune(first.id,first.id).status,409);assert.equal(prune(first.id,newest,false).status,400);
 assert.equal(prune(first.id,newest).status,200);
 assert.equal(f.backup({method:'PUT',path:'copy',body:firstPacket}).status,410);
 assert.equal(f.backup({method:'PUT',path:'copy',body:{...firstPacket,requestId:'f'.repeat(32)}}).body.error,'nonce-reused');
 assert.equal((await f.makeBackup({manual:true})).status,'verified');
});
test('TID backup LAB restore only missing selected rows, stale review cannot overwrite edits, normal sync publishes restore',async t=>{
 const f=await seeded(t),copy=await f.makeBackup({manual:true});
 await f.a.edit(d=>d.classes=d.classes.filter(r=>r.id!=='deleted'));
 const r=await f.x({review:true});await f.x({resolution:{fingerprint:r.fingerprint,choices:{},allowDeletes:true}});
 const options={...f.k,store:f.a,transport:f.transport,copyId:copy.id,selection:[{store:'classes',id:'deleted'}]};
 const preview=await restoreTidRecordsLab(options);assert.equal(preview.status,'review');assert.equal(preview.added.length,1);
 assert.deepEqual((await f.a.read()).local.classes.map(r=>r.id),['base']);
 await f.a.edit(d=>d.classes.push(cls('unrelated')));
 assert.equal((await restoreTidRecordsLab({...options,confirm:preview.fingerprint})).reason,'changed');
 const next=await restoreTidRecordsLab(options);assert.equal((await restoreTidRecordsLab({...options,confirm:next.fingerprint})).status,'restored');
 assert.deepEqual((await f.a.read()).local.classes.map(r=>r.id),['base','deleted','unrelated']);
 assert.equal((await f.x()).status,'synced');
 const other=await f.open('phone');await f.client(other,f.phone)();assert.deepEqual((await other.read()).local,(await f.a.read()).local);
 await f.a.edit(d=>d.classes.find(r=>r.id==='base').name='edited');
 const conflict=await restoreTidRecordsLab({...options,selection:[{store:'classes',id:'base'}]});assert.equal(conflict.status,'conflict');
 await assert.rejects(restoreTidRecordsLab({...options,selection:[{store:'meta',id:'settings'}]}),/invalid restore item/);
});
test('TID backup LAB lost response can verify existing copy, wrong key and mismatched metadata fail closed',async t=>{
 const f=await seeded(t);
 const transport={...f.transport,put:async p=>{await f.transport.put(p);throw Error('lost acknowledgement');}};
 await assert.rejects(f.makeBackup({transport,manual:true}),/lost acknowledgement/);
 const again=await f.makeBackup({manual:true});assert.equal(again.status,'verified');assert.equal((await f.transport.list()).body.copies.length,1);
 const row=(await f.transport.copy(again.id)).body;
 await assert.rejects(verifyTidBackup(row,{...f.k,key:'f'.repeat(64)}));
 await assert.rejects(verifyTidBackup({...row,revision:2},f.k),/metadata/);
});

test('TID backup authenticates a retained checkpoint and only reads the suffix instead of the full history',async t=>{
 const f=await seeded(t);
 for(let i=2;i<=16;i++){
  await f.a.edit(data=>data.classes.push(cls('fixture-'+i)));
  assert.equal((await f.x()).revision,i);
 }
 const checkpoint=await recoverTidLedger({...f.k,...f.ledger});
 for(let i=17;i<=19;i++){
  await f.a.edit(data=>data.classes.push(cls('fixture-'+i)));
  assert.equal((await f.x()).revision,i);
 }
 const reads=[],wrong={...checkpoint,digest:'f'.repeat(64)};
 const ledger={...f.ledger,getEntry:async r=>{reads.push(r);return f.ledger.getEntry(r);}};
 await assert.rejects(f.makeBackup({ledger,checkpoint:wrong,manual:true}),/checkpoint digest mismatch/);
 assert.equal((await f.transport.list()).body.copies.length,0);
 const unreadable={...ledger,getEntry:async r=>r===checkpoint.revision?{status:404,body:{}}:ledger.getEntry(r)};
 await assert.rejects(f.makeBackup({ledger:unreadable,checkpoint,manual:true}),/checkpoint entry mismatch/);
 assert.equal((await f.transport.list()).body.copies.length,0);
 const copy=await f.makeBackup({ledger,checkpoint,manual:true});
 assert.equal(copy.status,'verified');assert.deepEqual(reads,[16,17,18,19]);assert.equal(copy.revision,19);
 const expected=await recoverTidLedger({...f.k,...f.ledger}),result=await verifyTidBackup((await f.transport.copy(copy.id)).body,f.k);
 assert.equal(result.digest,expected.digest);assert.deepEqual(result.data,expected.data);
 const wrongAnchor={...f.ledger,getEntry:async()=>({status:404,body:{}})};
 await assert.rejects(f.makeBackup({ledger:wrongAnchor,manual:true}),/history changed/);
});
