import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {SCHEMA} from '../js/db.js';
import {IDBFactory,IDBObjectStore} from 'fake-indexeddb';
import {prepareNativeEncryptionCopy,activateNativeEncryption,openEncryptedStorage,exportEncryptedRecoveryCopy,verifyCurrentEncryptedRecoveryCopy,recoverIntoEmptyEncryptedStorage,PROTECTED_TID_LOCAL_COMMIT} from '../js/encrypted-storage.js';
import {prepareProtectedTidV2,migratePreparedTidV2,cancelPreparedTidV2,adoptProtectedTidV2,createProtectedTidV2Store,joinBlankProtectedTidV2,prepareJoinProtectedTidV2,finishJoinProtectedTidV2,finishProtectedTidV2Rollback,TID_V2_CHECKPOINT} from '../js/tid-v2-storage.js';
import {runProtectedTidV2,tidV2RuntimeAllowed,protectedTidV2Maintenance,tidV2Capacity} from '../js/tid-v2-runtime.js';
import {createTidSyncEngine,TID_CHECKPOINT} from '../js/tid-sync.js';
import {splitDeviceSnapshot,TID_GRADE_CONFLICTS,validateDeviceCheckpoints} from '../js/device-checkpoint-migration.js';
import {defaultSettings} from '../js/model.js';
import {appendGradeHistory,gradeState,lessonHistoryKey} from '../js/grade-history.js';
import {projectTidData} from '../js/tid-sync.js';
import {BACKUP_VERSION} from '../js/backup.js';
import {encryptBackup,decryptBackup} from '../js/privacy.js';
import {tidSyncKey,tidSqlStorage} from '../server/tid-sync.mjs';
import {tidLedgerSqlStorage,deriveTidLedgerKey,sealTidLedgerPacket} from '../server/tid-ledger-lab.mjs';
import {tidBackupSqlStorage} from '../server/tid-backup-lab.mjs';
import {tidMigrationSqlStorage,tidV2LabAllowed,prepareTidProtocolTransition,dispatchTidProtocol} from '../server/tid-migration-lab.mjs';
import {tidDataDigest,buildTidDelta} from '../tools/tid-delta-lab.mjs';
import {TID_KEY_EPOCH_SIZE,TID_LEDGER_LIMITS,normalizeTidLedgerPacket,tidPacketKey,openTidLedgerPacket} from '../js/tid-v2-wire.js';
import {makeTidAnchor} from '../js/tid-v2-recovery.js';
import {reviewTidV2Merge} from '../js/tid-v2-client.js';
import {planTidPartialLessonGrade} from '../tools/tid-partial-grade-lab.mjs';
import {applyTidDelta} from '../js/tid-v2-delta.js';
const identity='a'.repeat(64),auth='b'.repeat(64),epoch='c'.repeat(64),phone='d'.repeat(64),secret='e'.repeat(64),now=1000;
const blank=()=>projectTidData(Object.fromEntries(Object.keys(SCHEMA).map(n=>[n,n==='meta'?[defaultSettings()]:[]])));
async function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());let fail='';
 const sql={exec(q,...args){if(fail&&q.startsWith(fail))throw Error('injected transaction failure');const s=db.prepare(q);if(q.startsWith('SELECT'))return {toArray:()=>s.all(...args)};s.run(...args);return {toArray:()=>[]};}};
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}};
 const state={id:'demo',members:[{role:'owner',identityHash:identity,revokedAt:null,expiresAt:99999,deviceSessions:[{id:'pc',tokenHash:auth,epoch,until:99999},{id:'phone',tokenHash:phone,epoch,until:99999}]}]};
 const access={v1:tidSqlStorage(sql),ledger:tidLedgerSqlStorage(sql,fn=>fn()),backup:tidBackupSqlStorage(sql,fn=>fn()),migration:tidMigrationSqlStorage(sql)};
 const keys={v1:await tidSyncKey(secret,'demo',identity),v2:await deriveTidLedgerKey(secret,'demo',identity)};
 const input={workspaceId:'demo',candidate:true,accountSync:true,tidV2Lab:true,identityProvider:'firebase',operatorIdentity:identity,auth,epoch,path:'account-sync/snapshot',method:'GET'};
 const run=(patch={},prepared=null)=>tx(()=>dispatchTidProtocol({state,input:{...input,...patch},keys,access,prepared,now}));
 const prepare=patch=>prepareTidProtocolTransition({input:{...input,...patch},keys,access,readState:()=>state,transaction:tx,now});
 const data=blank();data.classes.push({id:'one',name:'Synthetic',gradeLevel:7});
 const envelope=(data,revision)=>encryptBackup({app:'teachapp-tid-sync',version:1,backupVersion:BACKUP_VERSION,binding:keys.v1.tag,revision,data},keys.v1.key);
 assert.equal(run({method:'PUT',body:{expectedRevision:0,envelope:await envelope(data,1)}}).status,200);
 const confirm={expectedRevision:1,expectedDigest:await tidDataDigest(data),confirmed:true,backupVerified:true};
 const request={path:'account-sync/v2/migrate',method:'POST',body:confirm};
 return {db,state,access,keys,run,prepare,data,envelope,request,confirm,fail:q=>{fail=q;}};
}

const names=Object.keys(SCHEMA),passwords={school:'synthetic-school-key',coach:'synthetic-coach-key',workspace:'synthetic-owner-key'},backupPassword='independent-copy-password';
function globals(t){
 const saved=Object.fromEntries(['navigator','localStorage','indexedDB'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)])),values=new Map();
 const install=(k,value)=>Object.defineProperty(globalThis,k,{configurable:true,writable:true,value});
 install('navigator',{locks:{request:async(name,options,fn)=>fn({name})}});install('localStorage',{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)});install('indexedDB',new IDBFactory());
 t?.after(()=>{for(const [k,d] of Object.entries(saved)){if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];}});
}
async function nativeSeed(data){
 const q=indexedDB.open('teachapp',10),d=await new Promise((resolve,reject)=>{q.onupgradeneeded=()=>{for(const [n,v] of Object.entries(SCHEMA)){const s=q.result.createObjectStore(n,{keyPath:v.keyPath});for(const [i,k,o] of v.indexes)s.createIndex(i,k,o||{});}};q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
 await new Promise((resolve,reject)=>{const tx=d.transaction(names,'readwrite');for(const n of names)for(const r of data[n])tx.objectStore(n).add(r);tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});d.close();
}
async function vault(t,data){
 globals(t);await nativeSeed(data);
 const file=await prepareNativeEncryptionCopy({backupPassword});await activateNativeEncryption({passwords,backupPassword,file,confirmed:true});
 return openVaultAccess(t);
}
async function openVaultAccess(t){
 let session=await openEncryptedStorage({passwords});t.after(()=>session.close());
 const access={isEncryptedStorage:()=>true,encryptedStorageAllowed:()=>!session.isClosed(),dumpAll:()=>session.transaction(names,'readonly',async s=>Object.fromEntries(await Promise.all(names.map(async n=>[n,await s[n].getAll()])))),syncTransaction:(...args)=>session.syncTransaction(...args),edit:(n,r)=>session.transaction([n],'readwrite',s=>s[n].put(r)),reopen:async()=>{session.close();session=await openEncryptedStorage({passwords});},close:()=>session.close()};
 return access;
}
function runtimeFor(f,{deviceId='pc',bearer=auth}={}){
 let active=true,lost=false,drop=false;const actor={uid:'synthetic-owner',workspace:'demo',deviceId,member:{role:'owner'}};
 const r={nativeSyncEnabled:true,status:()=>active?actor:null,request:async(path,method='GET',body)=>{
  if(drop&&path==='account-sync/v2/append'){drop=false;throw Error('not sent');}
  const input={path,method,body,auth:bearer};const prepared=method==='POST'?await f.prepare(input):null;
  const result=f.run(input,prepared);
  if(result.status>=400)throw Object.assign(Error(result.body.error),{status:result.status,code:result.body.error});
  if(lost&&path==='account-sync/v2/append'){lost=false;throw Error('lost ACK');}
  return result.body;
 },lose:()=>{lost=true;},drop:()=>{drop=true;},setActive:v=>{active=v;}};
 return r;
}
const marker=d=>d.meta.find(r=>r.id===TID_V2_CHECKPOINT),cp=d=>d.meta.find(r=>r.id===TID_CHECKPOINT);
async function setup(t,configure=()=>{}){
 const f=await fixture(t),data=structuredClone(f.data);data.meta[0].theme='dark';data.classes.push({id:'offline',name:'Offline before migration',gradeLevel:7});
 configure(data);
 data.meta.push({id:TID_CHECKPOINT,binding:f.keys.v1.tag,revision:1,envelope:f.run().body.envelope,successfulAt:new Date(now).toISOString()});
 const access=await vault(t,data),runtime=runtimeFor(f),backupFile=await exportEncryptedRecoveryCopy({data:await access.dumpAll(),backupPassword});
 return {f,access,runtime,backupFile,prepare:opts=>prepareProtectedTidV2({runtime,access,backupFile,backupPassword,confirmed:true,...opts}),migrate:opts=>migratePreparedTidV2({runtime,access,confirmed:true,...opts}),sync:options=>runProtectedTidV2({runtime,access,enabled:true,options})};
}
test('Protected TID v2 authenticates backup, stages exact v1 checkpoint, migrates and survives encrypted vault reopen with unsent edits',async t=>{
 const a=await setup(t);
 await assert.rejects(a.prepare({backupPassword:'wrong-copy-password'}));assert.equal(marker(await a.access.dumpAll()),undefined);
 await a.prepare();assert.equal(marker(await a.access.dumpAll()).phase,'prepared');
 assert.equal((await createTidSyncEngine({access:a.access})({runtime:a.runtime})).reason,'v2-pending');
 assert.equal((await a.migrate()).revision,1);assert.equal(marker(await a.access.dumpAll()).phase,'active');
 assert.equal((await a.access.dumpAll()).classes.length,2);
 const before=cp(await a.access.dumpAll());a.runtime.lose();
 await assert.rejects(a.sync(),/lost ACK/);const pending=marker(await a.access.dumpAll()).pending;assert.ok(pending);assert.equal(pending.acked,false);
 await a.access.reopen();await a.access.edit('classes',{id:'during',name:'Edit during network outage',gradeLevel:7});
 assert.equal((await a.sync()).revision,2);assert.equal((await a.sync()).revision,3);
 const final=await a.access.dumpAll();assert.equal(final.meta.find(r=>r.id==='settings').theme,'dark');assert.deepEqual(cp(final),before);assert.equal(marker(final).pending,null);
 assert.deepEqual(final.classes.map(r=>r.id).sort(),['during','offline','one']);
 const separated=splitDeviceSnapshot(final);assert.equal(separated.device.length,2);assert.ok(!separated.portable.meta.some(r=>r.id.startsWith('sync-checkpoint-')));
 const q=indexedDB.open('teachapp',11),db=await new Promise((res,rej)=>{q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);});
 try{assert.deepEqual([...db.objectStoreNames].sort(),['coach','school','state','workspace']);for(const name of db.objectStoreNames){const rows=await new Promise((res,rej)=>{const r=db.transaction(name).objectStore(name).getAll();r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});assert.doesNotMatch(JSON.stringify(rows),/Offline before migration|Edit during network outage|sync-checkpoint-tid-v2/);}}finally{db.close();}
});
test('Protected TID v2 rejects stale independent copy, permits cancel before migration only, and detects direct edits outside sync CAS',async t=>{
 const a=await setup(t);await a.access.edit('classes',{id:'one',name:'Edited after copy',gradeLevel:7});await assert.rejects(a.prepare(),/устарела/);
 const fresh=await exportEncryptedRecoveryCopy({data:await a.access.dumpAll(),backupPassword});await a.prepare({backupFile:fresh});
 await cancelPreparedTidV2({runtime:a.runtime,access:a.access,confirmed:true});assert.equal(marker(await a.access.dumpAll()),undefined);
 await a.prepare({backupFile:fresh});await a.migrate();await assert.rejects(cancelPreparedTidV2({runtime:a.runtime,access:a.access,confirmed:true}));
 const store=createProtectedTidV2Store({access:a.access,binding:a.f.keys.v2.binding});const row=await store.read();
 await a.access.edit('classes',{id:'one',name:'Edited after review',gradeLevel:7});assert.equal(await store.compareAndSwap(row.generation,row),false);
 const final=await a.access.dumpAll();assert.equal(final.classes.find(r=>r.id==='one').name,'Edited after review');
 const corrupt={...marker(final),binding:'f'.repeat(64)};assert.throws(()=>validateDeviceCheckpoints([cp(final),corrupt]),/TID v2/);
 a.access.close();await assert.rejects(a.sync(),/закрыто/);
});
test('Protected TID v2 requires a fresh independent local copy after edits made during preparation',async t=>{
 const a=await setup(t);await a.prepare();
 await a.access.edit('classes',{id:'late',name:'After preparation',gradeLevel:7});
 await a.access.reopen();
 await assert.rejects(a.migrate(),/Копия после подготовки устарела/);
 assert.equal(a.f.run({path:'account-sync/v2/status'}).body.mode,'v1');
 assert.equal(a.f.run().body.revision,1);
 assert.ok((await a.access.dumpAll()).classes.some(x=>x.id==='late'));
 await cancelPreparedTidV2({runtime:a.runtime,access:a.access,confirmed:true});
 await a.prepare({backupFile:await exportEncryptedRecoveryCopy({data:await a.access.dumpAll(),backupPassword})});
 assert.equal((await a.migrate()).revision,1);
 assert.ok((await a.access.dumpAll()).classes.some(x=>x.id==='late'));
 assert.equal(Object.hasOwn(marker(await a.access.dumpAll()),'localBackupDigest'),false);
});

test('Prepared device can finish an already-switched cloud without losing newer local edits',async t=>{
 const a=await setup(t);await a.prepare();
 await a.access.edit('classes',{id:'late',name:'While another device switched',gradeLevel:7});
 await migrateCloud(a.f);
 assert.equal((await a.migrate()).revision,1);
 assert.ok((await a.access.dumpAll()).classes.some(x=>x.id==='late'));
 assert.equal(marker(await a.access.dumpAll()).phase,'active');
});

test('Protected TID v2 source binding and deployment gate are fail closed',async t=>{
 const a=await setup(t);await a.prepare();
 const fake={...a.runtime,request:async(path,...args)=>path==='account-sync/v2/status'?{mode:'v2',sourceRevision:1,sourceBinding:'f'.repeat(64),anchorDigest:a.f.confirm.expectedDigest}:a.runtime.request(path,...args)};
 await assert.rejects(adoptProtectedTidV2({runtime:fake,access:a.access}),/не совпадает/);
 assert.equal(marker(await a.access.dumpAll()).phase,'prepared');
 const cfg={tidV2Lab:true,origin:'https://platform-ui.example.invalid',apiOrigin:'https://platform-api.example.invalid',firebase:{projectId:'teachapp-synthetic'}};
 assert.equal(tidV2RuntimeAllowed(cfg,{origin:cfg.origin}),true);assert.equal(tidV2RuntimeAllowed({...cfg,origin:'https://forz1k.github.io'},{origin:'https://forz1k.github.io'}),false);
 await assert.rejects(runProtectedTidV2({runtime:a.runtime,access:a.access}),/не активирован/);
});

async function migrateCloud(f,data=f.data,revision=1){
 const request={path:'account-sync/v2/migrate',method:'POST',body:{...f.confirm,expectedRevision:revision,expectedDigest:await tidDataDigest(data)}};
 assert.equal(f.run(request,await f.prepare(request)).status,201);
}
async function appendCloud(f,base,next,revision,requestId='a'.repeat(32)){
 const delta=await buildTidDelta(base,next,{binding:f.keys.v2.binding,baseRevision:revision});
 const packet=await sealTidLedgerPacket(delta,f.keys.v2.key,{binding:f.keys.v2.binding,requestId,kind:'delta',expectedRevision:revision});
 assert.equal(f.run({path:'account-sync/v2/append',method:'PUT',body:packet,auth:phone}).status,201);
}
test('Protected TID v2 blank device joins existing account without codes or v1 checkpoint; source route and baseline protected',async t=>{
 const f=await fixture(t);await migrateCloud(f);
 const data=blank();data.meta[0].theme='dark';const access=await vault(t,data),runtime=runtimeFor(f);
 assert.equal((await joinBlankProtectedTidV2({runtime,access})).revision,1);
 const current=await access.dumpAll();assert.equal(current.classes[0].id,'one');assert.equal(current.meta.find(r=>r.id==='settings').theme,'dark');
 assert.equal(cp(current),undefined);assert.equal(marker(current).source.kind,'new');
 assert.equal((await runProtectedTidV2({runtime,access,enabled:true})).status,'synced');
 await access.reopen();assert.equal(marker(await access.dumpAll()).phase,'active');
 assert.equal(f.run({path:'account-sync/v2/source-key',auth:'f'.repeat(64)}).status,401);
 assert.equal(f.run({path:'account-sync/v2/source-key'}).body.binding,f.keys.v1.tag);
 const copy=f.run({path:'account-sync/v2/backups'}).body.copies[0];
 assert.equal(f.run({path:'account-sync/v2/backup/prune',method:'POST',body:{id:copy.id,expectedNewest:copy.id,confirmed:true}}).body.error,'migration-backup-protected');
});
test('Protected TID v2 late offline v1 device uses its authenticated historical base and never publishes a stale review',async t=>{
 const f=await fixture(t),data=structuredClone(f.data);
 data.meta.push({id:TID_CHECKPOINT,binding:f.keys.v1.tag,revision:1,envelope:f.run().body.envelope,successfulAt:new Date(now).toISOString()});
 data.classes[0].name='Offline edit';data.classes.push({id:'offline',name:'Offline class',gradeLevel:7});
 const latest=structuredClone(f.data);latest.classes[0].name='Online edit';latest.classes.push({id:'online',name:'Online class',gradeLevel:7});
 assert.equal(f.run({method:'PUT',body:{expectedRevision:1,envelope:await f.envelope(latest,2)}}).status,200);await migrateCloud(f,latest,2);
 const access=await vault(t,data),runtime=runtimeFor(f),backupFile=await exportEncryptedRecoveryCopy({data:await access.dumpAll(),backupPassword});
 assert.equal((await joinBlankProtectedTidV2({runtime,access})).reason,'v2-join-review');
 await prepareJoinProtectedTidV2({runtime,access,backupFile,backupPassword,confirmed:true});assert.equal(marker(await access.dumpAll()).phase,'joining');
 const review=await finishJoinProtectedTidV2({runtime,access,review:true});assert.equal(review.status,'conflict');assert.equal(review.details.length,1);
 const choices={[review.details[0].key]:'local'};
 await access.edit('classes',{id:'later',name:'Later edit',gradeLevel:7});
 assert.equal((await finishJoinProtectedTidV2({runtime,access,resolution:{fingerprint:review.fingerprint,choices}})).reason,'changed');
 const fresh=await finishJoinProtectedTidV2({runtime,access,review:true});assert.equal(fresh.status,'conflict');
 assert.equal((await finishJoinProtectedTidV2({runtime,access,resolution:{fingerprint:fresh.fingerprint,choices}})).status,'synced');
 assert.equal(f.run({path:'account-sync/v2/head'}).body.revision,1);
 const local=await access.dumpAll();assert.equal(local.classes.find(r=>r.id==='one').name,'Offline edit');assert.deepEqual(local.classes.map(r=>r.id).sort(),['later','offline','one','online']);
 assert.equal((await runProtectedTidV2({runtime,access,enabled:true})).revision,2);
});
test('Protected TID v2 nonempty new device requires verified copy and explicit review; wrong account cannot join',async t=>{
 const f=await fixture(t);await migrateCloud(f);
 const data=blank();data.classes.push({id:'local',name:'Existing class',gradeLevel:7});
 const access=await vault(t,data),runtime=runtimeFor(f),backupFile=await exportEncryptedRecoveryCopy({data:await access.dumpAll(),backupPassword});
 assert.equal((await joinBlankProtectedTidV2({runtime,access})).reason,'v2-join-review');
 await assert.rejects(prepareJoinProtectedTidV2({runtime,access,backupFile,backupPassword:'wrong',confirmed:true}));
 await prepareJoinProtectedTidV2({runtime,access,backupFile,backupPassword,confirmed:true});
 assert.equal((await finishJoinProtectedTidV2({runtime,access,initialize:true})).reason,'v2-join-review');
 const wrong={...runtime,request:async(path,...args)=>path==='account-sync/v2/key'?{binding:'f'.repeat(64),key:'e'.repeat(64),revision:1}:runtime.request(path,...args)};
 await assert.rejects(finishJoinProtectedTidV2({runtime:wrong,access,review:true}),/Другая привязка/);
 const review=await finishJoinProtectedTidV2({runtime,access,review:true});assert.equal(review.status,'review-ready');
 assert.equal((await finishJoinProtectedTidV2({runtime,access,resolution:{fingerprint:review.fingerprint,choices:{}}})).status,'synced');
 assert.deepEqual((await access.dumpAll()).classes.map(r=>r.id).sort(),['local','one']);
 assert.equal(cp(await access.dumpAll()),undefined);
});
test('Protected TID v2 forward rollback retains server and local offline changes and restores v1 checkpoint atomically',async t=>{
 const a=await setup(t);await a.prepare();await a.migrate();await a.sync();
 const current=marker(await a.access.dumpAll()).checkpoint,remote=structuredClone(current.data);remote.classes.push({id:'server',name:'Server edit',gradeLevel:7});
 await appendCloud(a.f,current.data,remote,current.revision);
 await a.access.edit('classes',{id:'local',name:'Offline after migration',gradeLevel:7});
 const req={path:'account-sync/v2/rollback',method:'POST',body:{...a.f.confirm,expectedRevision:current.revision+1,expectedDigest:await tidDataDigest(remote)}};
 assert.equal(a.f.run(req,await a.f.prepare(req)).status,200);
 assert.equal((await a.sync()).reason,'v2-rollback-review');
 const review=await a.sync({review:true});assert.equal(review.status,'review-ready');
 await a.access.edit('classes',{id:'later',name:'Later edit',gradeLevel:7});
 assert.equal((await a.sync({resolution:{fingerprint:review.fingerprint,choices:{}}})).reason,'changed');
 const fresh=await a.sync({review:true});
 const returned=await a.sync({resolution:{fingerprint:fresh.fingerprint,choices:{}}});
 assert.equal(returned.status,'synced');assert.equal(returned.pendingLocal,true);
 assert.equal(a.f.run().body.revision,2,'returning the device must not claim or perform a cloud write');
 const final=await a.access.dumpAll();assert.equal(marker(final),undefined);assert.equal(cp(final).revision,2);
 assert.deepEqual(final.classes.map(r=>r.id).sort(),['later','local','offline','one','server']);
 const v1=createTidSyncEngine({access:a.access});assert.equal((await v1({runtime:a.runtime})).status,'synced');
 assert.equal(a.f.run().body.revision,3);
});
test('Protected TID v2 forward rollback cannot discard a lost acknowledgement',async t=>{
 const a=await setup(t);await a.prepare();await a.migrate();a.runtime.lose();await assert.rejects(a.sync(),/lost ACK/);
 const before=await a.access.dumpAll(),pending=marker(before).pending;
 const row=marker(before),next=row.pending.source;
 // Remote committed operation is reconstructed by the server; the device's
 // acknowledgement is still uncertain and must not be silently forgotten.
 const req={path:'account-sync/v2/rollback',method:'POST',body:{...a.f.confirm,expectedRevision:2,expectedDigest:await tidDataDigest(next)}};
 assert.equal(a.f.run(req,await a.f.prepare(req)).status,200);
 await assert.rejects(finishProtectedTidV2Rollback({runtime:a.runtime,access:a.access,review:true}),/очередь/);
 assert.deepEqual(marker(await a.access.dumpAll()).pending,pending);
});

test('Protected TID v2 settles a committed lost ACK read-only after rollback and retains newer edits',async t=>{
 const a=await setup(t);await a.prepare();await a.migrate();a.runtime.lose();await assert.rejects(a.sync(),/lost ACK/);
 const pending=marker(await a.access.dumpAll()).pending;
 const path='account-sync/v2/rollback-receipt',receipt={path,method:'POST',body:pending.packet};
 assert.equal(a.f.run(receipt).body.error,'tid-v2-inactive');
 const req={path:'account-sync/v2/rollback',method:'POST',body:{...a.f.confirm,expectedRevision:2,expectedDigest:pending.targetDigest}};
 assert.equal(a.f.run(req,await a.f.prepare(req)).status,200);
 const frozen=a.f.run({path:'account-sync/v2/status'}).body;
 assert.equal(a.f.run({...receipt,auth:'f'.repeat(64)}).status,401);
 assert.equal(a.f.run({...receipt,tidV2Lab:false}).status,404);
 assert.equal(a.f.run({...receipt,method:'PUT'}).status,405);
 assert.equal(a.f.run(receipt).body.revision,2);
 assert.equal(a.f.run({...receipt,body:{...pending.packet,expectedRevision:3}}).body.error,'request-id-reused');
 assert.equal(a.f.run({path:'account-sync/v2/append',method:'PUT',body:pending.packet}).body.error,'tid-v2-inactive');
 await a.access.reopen();await a.access.edit('classes',{id:'after-ack',name:'Offline after ACK',gradeLevel:7});
 assert.equal((await a.sync({review:true})).reason,'pending-ack');
 assert.deepEqual(marker(await a.access.dumpAll()).pending,pending);
 const settled=await a.sync();assert.equal(settled.reason,'v2-rollback-review');
 const m=marker(await a.access.dumpAll());assert.equal(m.pending,null);assert.equal(m.checkpoint.revision,2);
 const preview=await a.sync({review:true});assert.equal(preview.status,'review-ready');
 assert.equal((await a.sync({resolution:{fingerprint:preview.fingerprint,choices:{}}})).status,'synced');
 const local=await a.access.dumpAll();assert.equal(marker(local),undefined);assert.equal(cp(local).revision,2);
 assert.deepEqual(local.classes.map(r=>r.id).sort(),['after-ack','offline','one']);
 assert.deepEqual(a.f.run({path:'account-sync/v2/status'}).body,frozen);
});
test('Independent encrypted restore reconciles divergent linked records and a lost ACK without concurrent protocol writers',async t=>{
 const lesson={id:'lesson-lab',classId:'one',date:'2026-09-10'};
 const pupil={id:'student-a',classId:'one',fullName:'Synthetic A'};
 const mark={id:'mark-a',lessonId:lesson.id,studentId:pupil.id,value:'5'};
 const a=await setup(t,data=>{data.students.push(pupil);data.lessons.push(lesson);data.marks.push(mark);});
 await a.prepare();await a.migrate();
 assert.equal(a.f.run({method:'PUT',body:{expectedRevision:1,envelope:await a.f.envelope(a.f.data,2)}}).status,409);
 a.runtime.lose();await assert.rejects(a.sync(),/lost ACK/);
 const pending=marker(await a.access.dumpAll()).pending;
 assert.equal(pending.acked,false);assert.equal(pending.source.marks[0].id,mark.id);
 const remote=structuredClone(pending.source);
 remote.classes.find(r=>r.id==='one').name='Synthetic remote rename';
 await appendCloud(a.f,pending.source,remote,2,'b'.repeat(32));

 const pupilB={...pupil,id:'student-b',fullName:'Synthetic B'};
 const markB={...mark,id:'mark-b',studentId:pupilB.id,value:'4'};
 await a.access.edit('students',pupilB);await a.access.edit('marks',markB);
 const source=await a.access.dumpAll(),file=await exportEncryptedRecoveryCopy({data:source,backupPassword});
 const expected=structuredClone(remote);expected.students.push(pupilB);expected.marks.push(markB);
 const expectedDigest=await tidDataDigest(projectTidData(expected));
 a.access.close(); // two copies share a device marker; never run both writers.
 const original={indexedDB,localStorage,navigator};
 globals();
 await assert.rejects(recoverIntoEmptyEncryptedStorage({passwords,file,backupPassword:'wrong-backup-password',confirmed:true}));
 assert.deepEqual(await indexedDB.databases(),[]);
 await recoverIntoEmptyEncryptedStorage({passwords,file,backupPassword,confirmed:true});
 await assert.rejects(recoverIntoEmptyEncryptedStorage({passwords,file,backupPassword,confirmed:true}),/fallback запрещён|перезапись запрещена/);
 const recovered=await openVaultAccess(t);
 assert.deepEqual(await recovered.dumpAll(),source);

 const rollback={path:'account-sync/v2/rollback',method:'POST',body:{...a.f.confirm,expectedRevision:3,expectedDigest:await tidDataDigest(remote)}};
 assert.equal(a.f.run(rollback,await a.f.prepare(rollback)).status,200);
 assert.equal(a.f.run({path:'account-sync/v2/append',method:'PUT',body:pending.packet}).body.error,'tid-v2-inactive');
 const sync=options=>runProtectedTidV2({runtime:a.runtime,access:recovered,enabled:true,options});
 assert.equal((await sync()).reason,'v2-rollback-review');
 const review=await sync({review:true});assert.equal(review.status,'review-ready');
 assert.equal((await sync({resolution:{fingerprint:review.fingerprint,choices:{}}})).status,'synced');
 const merged=await recovered.dumpAll();assert.equal(marker(merged),undefined);
 assert.equal(await tidDataDigest(projectTidData(merged)),expectedDigest);
 assert.equal((await createTidSyncEngine({access:recovered})({runtime:a.runtime})).status,'synced');
 const published=a.f.run().body;assert.equal(published.revision,3);
 assert.equal(await tidDataDigest((await decryptBackup(published.envelope,a.f.keys.v1.key)).data),expectedDigest);
 assert.equal(a.f.run({path:'account-sync/v2/append',method:'PUT',body:pending.packet}).body.error,'tid-v2-inactive');

 recovered.close();
 Object.assign(globalThis,original);
 await a.access.reopen();assert.deepEqual(await a.access.dumpAll(),source);
});

test('Protected TID v2 proves never-committed packet absent after rollback without dropping local edits',async t=>{
 const a=await setup(t);await a.prepare();await a.migrate();a.runtime.drop();await assert.rejects(a.sync(),/not sent/);
 const pending=marker(await a.access.dumpAll()).pending;
 const req={path:'account-sync/v2/rollback',method:'POST',body:{...a.f.confirm,expectedRevision:1,expectedDigest:a.f.confirm.expectedDigest}};
 assert.equal(a.f.run(req,await a.f.prepare(req)).status,200);
 assert.equal(a.f.run({path:'account-sync/v2/rollback-receipt',method:'POST',body:pending.packet}).body.error,'revision');
 assert.equal((await a.sync()).reason,'v2-rollback-review');
 const m=marker(await a.access.dumpAll());assert.equal(m.pending,null);assert.equal(m.checkpoint.revision,1);
 const preview=await a.sync({review:true});assert.equal(preview.status,'review-ready');
 assert.equal((await a.sync({resolution:{fingerprint:preview.fingerprint,choices:{}}})).status,'synced');
 const local=await a.access.dumpAll();assert.equal(marker(local),undefined);assert.deepEqual(local.classes.map(r=>r.id).sort(),['offline','one']);
 const v1=createTidSyncEngine({access:a.access});assert.equal((await v1({runtime:a.runtime})).status,'synced');
 assert.equal(a.f.run().body.revision,3);
 assert.equal(a.f.run({path:'account-sync/v2/status'}).body.revision,1);
});

test('Protected TID v2 foreground backup, capacity, restore, prune and verified compaction',async t=>{
 const team={id:'synthetic-team',name:'Synthetic team',archived:false};
 const athlete={id:'synthetic-athlete',teamId:team.id,name:'Synthetic athlete',number:8,position:'setter',archived:false,restrictions:[]};
 const a=await setup(t,data=>{data.coachTeams.push(team);data.coachPlayers.push(athlete);});await a.prepare();await a.migrate();
 const args={runtime:a.runtime,access:a.access,enabled:true};
 const maintain=options=>protectedTidV2Maintenance(args,options);
 const synced=await a.sync();assert.equal(synced.status,'synced');
 assert.equal(synced.maintenance?.status,'verified');
 const paths=[];
 const wrapper={...a.runtime,request:(path,...args)=>{paths.push(path);return a.runtime.request(path,...args);}};
 const idle=await runProtectedTidV2({runtime:wrapper,access:a.access,enabled:true});
 assert.equal(idle.changed,false);assert.equal(idle.maintenance,undefined);
 assert.ok(!paths.includes('account-sync/v2/backups'));
 assert.ok(!paths.includes('account-sync/v2/status'),'active sync key read already checks the server-side fence');
 assert.equal(paths.filter(path=>path==='account-sync/v2/key').length,1);
 const refused=[];
 const blocked={...a.runtime,request:async path=>{refused.push(path);throw Object.assign(Error('limited'),{status:429,retryAfter:60});}};
 const beforeLimit=await a.access.dumpAll();
 await assert.rejects(runProtectedTidV2({runtime:blocked,access:a.access,enabled:true}),{status:429,retryAfter:60});
 assert.deepEqual(refused,['account-sync/v2/key'],'a rate limit must not trigger another route, retry or write');
 assert.deepEqual(await a.access.dumpAll(),beforeLimit);


 let h=await maintain({action:'history'});assert.equal(h.copies.length,2);assert.equal(h.capacity.copies,2);
 const newest=h.copies[0],baseline=h.copies[1];assert.equal(baseline.revision,1);assert.equal(newest.revision,2);
 assert.equal((await maintain({action:'backup',manual:false,now:newest.createdAt+1000})).status,'not-due');
 const verified=await maintain({action:'verify',copyId:newest.id});
 assert.equal(verified.revision,2);
 assert.deepEqual(verified.data.coachPlayers,[athlete],'account backup restores roster fields, independent of the private portrait database');
 assert.equal(verified.data.coachTeams[0].id,team.id);

 await assert.rejects(maintain({action:'prune',copyId:baseline.id,confirm:newest.id,confirmed:true}),/защищена/);
 await a.access.syncTransaction(names,'readwrite',async s=>{await s.classes.delete('offline');await s.coachPlayers.delete(athlete.id);});
 const selection=[{store:'classes',id:'offline'},{store:'coachPlayers',id:athlete.id}];
 const review=await maintain({action:'restore',copyId:newest.id,selection});assert.equal(review.status,'review');
 await a.access.edit('classes',{id:'later',name:'Another local edit',gradeLevel:7});
 assert.equal((await maintain({action:'restore',copyId:newest.id,selection,confirm:review.fingerprint})).reason,'changed');
 const fresh=await maintain({action:'restore',copyId:newest.id,selection});
 assert.deepEqual(await maintain({action:'restore',copyId:newest.id,selection,confirm:fresh.fingerprint}),{status:'restored',added:2});
 assert.deepEqual((await a.access.dumpAll()).coachPlayers,[athlete]);
 assert.equal((await a.sync({maintenance:false})).revision,3);
 h=await maintain({action:'backup'});assert.equal(h.status,'verified');assert.equal(h.copies.length,3);
 await assert.rejects(maintain({action:'prune',copyId:newest.id,confirm:newest.id,confirmed:true}),/защищена/);
 h=await maintain({action:'prune',copyId:newest.id,confirm:h.copies[0].id,confirmed:true});assert.equal(h.copies.length,2);
 assert.ok(h.copies.some(c=>c.id===baseline.id));
 await assert.rejects(maintain({action:'compact',confirmed:true,backupFile:a.backupFile,backupPassword}));
 const backupFile=await exportEncryptedRecoveryCopy({data:await a.access.dumpAll(),backupPassword});
 const comp=await maintain({action:'compact',confirmed:true,backupFile,backupPassword});
 assert.equal(comp.status,'compacted');assert.equal(comp.revision,4);assert.equal(comp.capacity.entries,1);
 assert.equal((await a.sync({maintenance:false})).revision,4);
 assert.deepEqual((await a.access.dumpAll()).classes.map(r=>r.id).sort(),['later','offline','one']);
 const rollbackFile=await exportEncryptedRecoveryCopy({data:await a.access.dumpAll(),backupPassword});
 await assert.rejects(maintain({action:'rollback',backupFile:rollbackFile,backupPassword,confirmed:false}),/Подтвердите/);
 const rolled=await maintain({action:'rollback',backupFile:rollbackFile,backupPassword,confirmed:true});
 assert.equal(rolled.status,'rolled-back');
 const back=await a.sync({review:true});assert.equal(back.status,'review-ready');
 assert.equal((await a.sync({resolution:{fingerprint:back.fingerprint,choices:{}}})).status,'synced');
 assert.equal(marker(await a.access.dumpAll()),undefined);
 a.runtime.setActive(false);await assert.rejects(maintain({action:'history'}),/владелец/);
});
test('Protected restore confirms full missing lesson grade context without overwriting existing pupil or grade',async t=>{
 const group={id:'restore-school-group',name:'Synthetic 7R',gradeLevel:7};
 const pupil={id:'restore-school-pupil',classId:group.id,fullName:'Synthetic pupil'};
 const lesson={id:'restore-school-lesson',classId:group.id,date:'2026-09-10'};
 const mark={id:'restore-school-grade',studentId:pupil.id,lessonId:lesson.id,value:'4',source:'manual',flag:null};
 const historyKey=lessonHistoryKey(pupil.id,lesson.id);
 const a=await setup(t,d=>{d.classes.push(group);d.students.push(pupil);d.lessons.push(lesson);d.marks.push(mark);});
 await a.prepare();await a.migrate();
 await a.access.syncTransaction('workRecords','readwrite',s=>appendGradeHistory(s.workRecords,{scope:'lesson',studentId:pupil.id,lessonId:lesson.id},gradeState(null),gradeState(mark)));
 await a.sync({maintenance:false});
 const policy={runtime:a.runtime,access:a.access,enabled:true};
 const maintain=options=>protectedTidV2Maintenance(policy,options);
 const saved=await maintain({action:'backup'});assert.equal(saved.status,'verified');
 const verify=await maintain({action:'verify',copyId:saved.id});
 const history=verify.data.workRecords.find(r=>r.id===historyKey);assert.equal(history.events.at(-1).after.value,'4');
 await a.access.syncTransaction(['marks','lessons','students','classes','workRecords'],'readwrite',async tx=>{
  for(const [table,id] of [['marks',mark.id],['workRecords',history.id],['lessons',lesson.id],['students',pupil.id],['classes',group.id]])await tx[table].delete(id);
 });
 const deletionReview=await a.sync({review:true});
 assert.equal(deletionReview.status,'review-ready');assert.equal(deletionReview.deletes,5);
 assert.equal((await a.sync({resolution:{fingerprint:deletionReview.fingerprint,choices:{},allowDeletes:true},maintenance:false})).status,'synced');
 const opts={action:'restore',copyId:saved.id,selection:[{store:'marks',id:mark.id}]};
 const preview=await maintain(opts);
 assert.equal(preview.status,'review');
 assert.deepEqual(preview.added,[{store:'classes',id:group.id},{store:'students',id:pupil.id},{store:'lessons',id:lesson.id},{store:'workRecords',id:history.id},{store:'marks',id:mark.id}]);
 const absent=await a.access.dumpAll();assert.ok(!absent.marks.some(r=>r.id===mark.id));
 const rev=marker(absent).checkpoint.revision;
 const renamed={...group,name:'New synthetic title'};
 await a.access.edit('classes',renamed);
 assert.deepEqual(await maintain({...opts,confirm:preview.fingerprint}),{status:'review',reason:'changed'});
 const fresh=await maintain(opts);assert.equal(fresh.added.length,4,'an existing line is not replaced');
 assert.deepEqual(await maintain({...opts,confirm:fresh.fingerprint}),{status:'restored',added:4});
 const restored=await a.access.dumpAll();
 assert.deepEqual(restored.classes.find(r=>r.id===group.id),renamed);
 assert.deepEqual(restored.students.find(r=>r.id===pupil.id),pupil);
 assert.deepEqual(restored.lessons.find(r=>r.id===lesson.id),lesson);
 assert.deepEqual(restored.marks.find(r=>r.id===mark.id),mark);
 assert.deepEqual(restored.workRecords.find(r=>r.id===history.id),history);
 assert.equal(a.f.run({path:'account-sync/v2/head'}).body.revision,rev,'restore remains a local edit until normal sync');
 await a.access.syncTransaction('marks','readwrite',async s=>{await s.marks.delete(mark.id);await s.marks.put({...mark,id:'replacement-grade',value:'5'});});
 const competing=await a.access.dumpAll();
 assert.deepEqual(await maintain(opts),{status:'conflict',conflicts:[{store:'marks',id:'replacement-grade'}],added:[],skipped:[]});
 assert.deepEqual(await a.access.dumpAll(),competing);
 await a.access.syncTransaction(['marks','workRecords','students'],'readwrite',async tx=>{
  await tx.marks.delete('replacement-grade');await tx.workRecords.delete(history.id);
  await tx.students.put({...pupil,classId:'one'});
 });
 const moved=await a.access.dumpAll();
 assert.deepEqual(await maintain(opts),{status:'conflict',conflicts:[{store:'students',id:pupil.id}],added:[],skipped:[]});
 assert.deepEqual(await a.access.dumpAll(),moved,'a past grade must not move a pupil back to the old class');
});
test('TID v2 capacity warnings are bounded and reject malformed inventory',()=>{
 const h={revision:120,count:100,bytes:13*1024*1024};
 const copies=Array.from({length:7},(_,i)=>({id:String(i).repeat(32),revision:100-i,createdAt:1000,bytes:1024}));
 const c=tidV2Capacity(h,copies);assert.equal(c.compactRecommended,true);assert.equal(c.backupNearLimit,true);assert.equal(c.receiptNearLimit,false);
 assert.throws(()=>tidV2Capacity(h,[...copies,copies[0]]),/история/i);
 assert.throws(()=>tidV2Capacity({...h,count:130},[]),/лимиты/i);
});

test('Protected TID v2 rotates epoch at a verified compact, keeps old receipts and unsent local records',async t=>{
 const a=await setup(t);await a.prepare();await a.migrate();await a.sync({maintenance:false});
 const f=a.f,k=f.keys.v2,scope=JSON.stringify(['demo',identity]),head=f.access.ledger.head(scope),data=marker(await a.access.dumpAll()).checkpoint.data;
 const oldEntry=f.access.ledger.entry(scope,2).packet,oldDigest=await tidDataDigest(data);
 // Test-only sparse setup: jump the adapter to a valid authenticated compact
 // at the epoch boundary, without spending 16k network writes in CI.
 const boundary=TID_KEY_EPOCH_SIZE;
 const anchor=await sealTidLedgerPacket(await makeTidAnchor(data,{binding:k.binding,revision:boundary}),k.key,{binding:k.binding,requestId:'5'.repeat(32),kind:'compact',expectedRevision:boundary-1});
 f.access.ledger.append(scope,k.binding,boundary,normalizeTidLedgerPacket(anchor,k.binding),head);
 assert.equal(f.run({path:'account-sync/v2/head'}).body.count,1);
 assert.equal(await tidPacketKey(k.key,k.binding,boundary-1),k.key);
 assert.notEqual(await tidPacketKey(k.key,k.binding,boundary),k.key);
 const next=structuredClone(data);next.classes.push({id:'uncommitted',name:'Unsent class',gradeLevel:7});
 const rejected=await sealTidLedgerPacket(await buildTidDelta(data,next,{binding:k.binding,baseRevision:boundary}),k.key,{binding:k.binding,requestId:'6'.repeat(32),kind:'delta',expectedRevision:boundary});
 assert.equal(f.run({path:'account-sync/v2/append',method:'PUT',body:rejected}).body.error,'epoch-rotation-required');
 assert.equal(f.run({path:'account-sync/v2/append',method:'PUT',body:oldEntry}).body.replayed,true);
 await a.access.edit('classes',next.classes.at(-1));
 assert.equal((await a.sync({maintenance:false})).reason,'epoch-rotation-required');
 assert.equal(marker(await a.access.dumpAll()).pending,null);
 const maintain=options=>protectedTidV2Maintenance({runtime:a.runtime,access:a.access,enabled:true},options);
 assert.equal((await maintain({action:'history'})).capacity.rotationRequired,true);
 const backupFile=await exportEncryptedRecoveryCopy({data:await a.access.dumpAll(),backupPassword});
 const compact=await maintain({action:'compact',backupFile,backupPassword,confirmed:true});
 assert.equal(compact.revision,boundary+1);assert.equal(compact.capacity.epoch,2);assert.equal(compact.capacity.entries,1);
 assert.equal((await a.access.dumpAll()).classes.some(r=>r.id==='uncommitted'),true);
 const rotated=f.access.ledger.entry(scope,boundary+1).packet;
 assert.equal((await openTidLedgerPacket(rotated,k.key,k.binding)).digest,oldDigest);
 // Opening the new ciphertext with the old epoch's key cannot succeed.
 const raw=Uint8Array.from(k.key.match(/../g),v=>parseInt(v,16)),iv=Uint8Array.from(atob(rotated.iv),c=>c.charCodeAt(0)),ciphertext=Uint8Array.from(atob(rotated.data),c=>c.charCodeAt(0));
 const legacy=await crypto.subtle.importKey('raw',raw,{name:'AES-GCM'},false,['decrypt']);
 const aad=new TextEncoder().encode(JSON.stringify(['teachapp-tid-ledger-lab-v1',rotated.binding,rotated.requestId,rotated.kind,rotated.expectedRevision]));
 await assert.rejects(crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad},legacy,ciphertext));
 assert.equal(f.run({path:'account-sync/v2/append',method:'PUT',body:oldEntry}).body.replayed,true);
 await a.access.reopen();
 assert.equal((await a.sync({maintenance:false})).revision,boundary+2);
 assert.equal((await maintain({action:'backup'})).status,'verified');
 const latest=await a.access.dumpAll();assert.equal(marker(latest).checkpoint.revision,boundary+2);assert.ok(latest.classes.some(r=>r.id==='uncommitted'));
 assert.equal(tidV2Capacity({revision:TID_LEDGER_LIMITS.receipts,count:1,bytes:100},[]).receiptHardLimit,true);
});

test('Protected commit hint only fires for durable local changes in the active delta workspace',async t=>{
 const prior=Object.getOwnPropertyDescriptor(globalThis,'window'),events=new EventTarget();
 Object.defineProperty(globalThis,'window',{configurable:true,value:events});
 t.after(()=>prior?Object.defineProperty(globalThis,'window',prior):delete globalThis.window);
 const seen=[];events.addEventListener(PROTECTED_TID_LOCAL_COMMIT,e=>seen.push(e));
 const a=await setup(t);
 const saved={id:'hint',name:'Synthetic',gradeLevel:7};
 await a.access.edit('classes',saved);assert.equal(seen.length,0);
 // Preparation requires the exact independent copy. Use the actual, current vault.
 const backupFile=await exportEncryptedRecoveryCopy({data:await a.access.dumpAll(),backupPassword});
 await a.prepare({backupFile});await a.migrate();assert.equal(seen.length,0);
 const current=(await a.access.dumpAll()).meta.find(r=>r.id==='settings');
 await a.access.edit('meta',{...current,theme:'light'});assert.equal(seen.length,0);
 await a.access.edit('classes',saved);assert.equal(seen.length,0);
 await assert.rejects(a.access.edit('classes',{id:'invalid',name:'',gradeLevel:99}));
 assert.equal(seen.length,0);
 const after={...saved,name:'Durably saved'};
 await a.access.edit('classes',after);
 assert.equal(seen.length,1);assert.equal(seen[0].detail,undefined);
 await a.access.reopen();assert.deepEqual((await a.access.dumpAll()).classes.find(r=>r.id==='hint'),after);
 await a.sync({maintenance:false});assert.equal(seen.length,1);
 await a.access.edit('meta',{...current,theme:'light',rules:{...current.rules,capAt3OnBad:true}});
 assert.equal(seen.length,2);
});

test('Two protected journals retain conflicting grade edits and reject a grade/history choice from different devices',async t=>{
 const pupil={id:'synthetic-pupil',classId:'one',fullName:'Synthetic pupil'};
 const lesson={id:'synthetic-lesson',classId:'one',date:'2026-09-10'};
 const mark={id:'synthetic-mark',studentId:pupil.id,lessonId:lesson.id,value:'3'};
 const historyKey=lessonHistoryKey(pupil.id,lesson.id);
 const otherClass={id:'other-existing',name:'Other synthetic class',gradeLevel:7};
 const otherPupil={id:'zz-independent-pupil',classId:otherClass.id,fullName:'Independent synthetic pupil'};
 const otherLesson={id:'zz-independent-lesson',classId:otherClass.id,date:'2026-09-10'};
 const otherMark={id:'zz-independent-mark',studentId:otherPupil.id,lessonId:otherLesson.id,value:'3',flag:null,source:'manual'};
 const otherHistory=lessonHistoryKey(otherPupil.id,otherLesson.id);
 const a=await setup(t,data=>{data.classes.push(otherClass);data.students.push(pupil,otherPupil);data.lessons.push(lesson,otherLesson);data.marks.push(mark,otherMark);});
 await a.prepare();await a.migrate();const base=await a.sync({maintenance:false});
 const environment=()=>({indexedDB,localStorage,navigator});
 const home=environment();
 const use=async(env,fn)=>{const saved=environment();Object.assign(globalThis,env);try{return await fn();}finally{Object.assign(globalThis,saved);}};
 globals();const away=environment();Object.assign(globalThis,home);
 const other=runtimeFor(a.f,{deviceId:'phone',bearer:phone});
 const b=await use(away,async()=>{
  await nativeSeed(blank());const file=await prepareNativeEncryptionCopy({backupPassword});
  await activateNativeEncryption({passwords,backupPassword,file,confirmed:true});
  const access=await openVaultAccess(t);assert.equal((await joinBlankProtectedTidV2({runtime:other,access})).revision,base.revision);return access;
 });
 const edit=async(access,value,target=mark)=>access.syncTransaction(['marks','workRecords'],'readwrite',async s=>{
  const before=await s.marks.get(target.id),after={...before,value};await s.marks.put(after);
  await appendGradeHistory(s.workRecords,{scope:'lesson',studentId:target.studentId,lessonId:target.lessonId},gradeState(before),gradeState(after));
 });
 const phoneSync=options=>use(away,()=>runProtectedTidV2({runtime:other,access:b,enabled:true,options:{maintenance:false,...options}}));
 await edit(a.access,'4');await edit(a.access,'2',otherMark);await a.access.edit('classes',{id:'independent',name:'Independent pending class',gradeLevel:7});
 await use(away,()=>edit(b,'5'));const remote=await phoneSync();
 assert.equal(remote.status,'synced');assert.equal(remote.revision,base.revision+1);
 const archiveOf=d=>d.meta.find(r=>r.id===TID_GRADE_CONFLICTS);
 const first=await a.sync({maintenance:false});assert.equal(first.status,'conflict');assert.equal(first.conflicts,2);assert.equal(first.details,undefined);
 const untouched=await a.access.dumpAll();
 assert.equal(archiveOf(untouched),undefined,'capture is disabled by default');
 a.runtime.canCaptureSyntheticGradeConflicts=()=>true;
 const add=IDBObjectStore.prototype.add;
 IDBObjectStore.prototype.add=function(...args){
  if(this.transaction.mode==='readwrite'&&this.name==='workspace')throw new DOMException('Synthetic quota','QuotaExceededError');
  return add.apply(this,args);
 };
 try{await assert.rejects(a.sync({maintenance:false}),{name:'QuotaExceededError'});}
 finally{IDBObjectStore.prototype.add=add;}
 assert.deepEqual(await a.access.dumpAll(),untouched,'failed encrypted capture is atomic');
 await a.sync({maintenance:false});await a.access.reopen();
 const archive=archiveOf(await a.access.dumpAll());assert.equal(archive.entries.length,1);
 const [entry]=archive.entries;
 assert.deepEqual([entry.base.grade.value,entry.local.grade.value,entry.cloud.grade.value],['3','4','5']);
 assert.deepEqual([entry.local.history.events.at(-1).after.value,entry.cloud.history.events.at(-1).after.value],['4','5']);
 assert.equal(entry.baseRevision,base.revision);assert.equal(entry.cloudRevision,remote.revision);
 await a.sync({maintenance:false});assert.deepEqual(archiveOf(await a.access.dumpAll()),archive,'retry does not duplicate evidence');
 const local=await a.access.dumpAll(),otherBefore=await use(away,()=>b.dumpAll());
 assert.equal(local.marks[0].value,'4');assert.equal(otherBefore.marks[0].value,'5');
 assert.equal(local.workRecords.find(r=>r.id===historyKey).events.at(-1).after.value,'4');
 assert.equal(otherBefore.workRecords.find(r=>r.id===historyKey).events.at(-1).after.value,'5');
 assert.ok(local.classes.some(x=>x.id==='independent'));assert.ok(!otherBefore.classes.some(x=>x.id==='independent'));
 assert.equal(marker(local).checkpoint.revision,base.revision);assert.equal(marker(local).pending,null);
 // Evaluate the actual encrypted-delta format on the authenticated peer
 // checkpoint, without staging or sending a packet before a durable fence exists.
 const options={base:marker(local).checkpoint.data,local:projectTidData(local),cloud:marker(otherBefore).checkpoint.data,binding:a.f.keys.v2.binding,revision:remote.revision};
 const plan=await planTidPartialLessonGrade(options);
 assert.ok(plan);assert.deepEqual(plan.delta.ops.map(({store,id})=>[store,id]),[['classes','independent'],['marks',otherMark.id],['workRecords',otherHistory]]);
 const packet=await sealTidLedgerPacket(plan.delta,a.f.keys.v2.key,{binding:options.binding,requestId:'b'.repeat(32),kind:'delta',expectedRevision:options.revision});
 const decoded=await openTidLedgerPacket(packet,a.f.keys.v2.key,options.binding);
 const committed=await applyTidDelta(options.cloud,decoded,{binding:options.binding,revision:options.revision});
 assert.equal(committed.marks[0].value,'5');
 assert.equal(committed.workRecords.find(r=>r.id===historyKey).events.at(-1).after.value,'5');
 assert.ok(committed.classes.some(r=>r.id==='independent'));
 assert.equal(committed.marks.find(r=>r.id===otherMark.id).value,'2');
 assert.equal(committed.workRecords.find(r=>r.id===otherHistory).events[0].after.value,'2');
 const localAfterAck=reviewTidV2Merge({base:plan.source,local:options.local,remote:committed,postAck:true,previousApproval:true});
 assert.equal(localAfterAck.next.marks[0].value,'4');
 assert.equal(localAfterAck.next.workRecords.find(r=>r.id===historyKey).events.at(-1).after.value,'4');
 // Critical negative control: a naive next sync would treat the conflict
 // as a one-sided update once the cloud checkpoint has advanced.
 const unsafe=reviewTidV2Merge({base:committed,local:localAfterAck.next,remote:committed,previousApproval:true});
 assert.equal(unsafe.next.marks[0].value,'4');
 const wouldLeak=await buildTidDelta(committed,unsafe.next,{binding:options.binding,baseRevision:decoded.targetRevision});
 assert.ok(wouldLeak.ops.some(r=>r.store==='marks'&&r.value.value==='4'));
 const unsafeRelation=structuredClone(options.local);unsafeRelation.lessons[0].date='2026-09-11';
 assert.equal(await planTidPartialLessonGrade({...options,local:unsafeRelation}),null);
 const unrelatedDeletion=structuredClone(options.local);unrelatedDeletion.classes=unrelatedDeletion.classes.filter(r=>r.id!=='offline');
 assert.equal(await planTidPartialLessonGrade({...options,local:unrelatedDeletion}),null);
 const unpaired=structuredClone(options.local);unpaired.workRecords=unpaired.workRecords.filter(r=>r.id!==otherHistory);
 assert.equal(await planTidPartialLessonGrade({...options,local:unpaired}),null);
 const newMark=structuredClone(options);
 for(const d of [newMark.base,newMark.cloud])d.marks=d.marks.filter(r=>r.id!==otherMark.id);
 newMark.local.workRecords.find(r=>r.id===otherHistory).events[0].before=gradeState(null);
 const newPlan=await planTidPartialLessonGrade(newMark);
 assert.equal(newPlan?.delta.ops.find(r=>r.id===otherMark.id)?.before,null,'first mark with a paired history event can be queued');
 assert.equal(newPlan?.delta.ops.find(r=>r.id===otherHistory)?.value.events[0].before.value,null);
 const notManual=structuredClone(options.local);notManual.workRecords.find(r=>r.id===otherHistory).events[0].source='norm';
 assert.equal(await planTidPartialLessonGrade({...options,local:notManual}),null);
 const movedLesson=structuredClone(options.local);movedLesson.lessons.find(r=>r.id===otherLesson.id).date='2026-09-11';
 assert.equal(await planTidPartialLessonGrade({...options,local:movedLesson}),null);
 // Persist OPEN before staging an actual independent packet. Drop its ACK
 // after SQLite commits, then restart and settle the exact receipt.
 a.runtime.canFenceSyntheticGradeConflicts=()=>true;
 assert.equal((await a.sync({maintenance:false})).status,'conflict');
 await a.access.reopen();const opened=await a.access.dumpAll();assert.equal(archiveOf(opened).open.entryId,entry.id);
 // A correctly sealed packet with the history operation removed still
 // fails business validation after restart, before any server append.
 const incomplete=structuredClone(committed);incomplete.workRecords=incomplete.workRecords.filter(r=>r.id!==otherHistory);
 const badDelta=await buildTidDelta(options.cloud,incomplete,{binding:options.binding,baseRevision:options.revision});
 const badPacket=await sealTidLedgerPacket(badDelta,a.f.keys.v2.key,{binding:options.binding,requestId:'c'.repeat(32),kind:'delta',expectedRevision:options.revision});
 await a.access.syncTransaction('meta','readwrite',s=>s.meta.put({...marker(opened),pending:{packet:badPacket,source:plan.source,base:options.cloud,targetDigest:badDelta.targetHash,acked:false,openGradeBatch:entry.id}}));
 await a.access.reopen();
 await assert.rejects(a.sync({maintenance:false}),/спорную оценку или связанную запись/);
 assert.equal(a.f.run({path:'account-sync/v2/head'}).body.revision,options.revision);
 await a.access.syncTransaction('meta','readwrite',s=>s.meta.put(marker(opened)));
 a.runtime.canPartiallySyncSyntheticGrades=()=>true;a.runtime.lose();
 await assert.rejects(a.sync({maintenance:false}),/lost ACK/);
 const waitingClass=await a.access.dumpAll(),pendingClass=marker(waitingClass).pending;
 assert.equal(pendingClass.openGradeBatch,entry.id);assert.equal(pendingClass.acked,false);
 const outstandingCopy=await exportEncryptedRecoveryCopy({data:waitingClass,backupPassword});
 await assert.rejects(protectedTidV2Maintenance({runtime:a.runtime,access:a.access,enabled:true},{action:'rollback',backupFile:outstandingCopy,backupPassword,confirmed:true}),/завершите матч и обмен TID/);
 assert.deepEqual(await a.access.dumpAll(),waitingClass,'rollback must keep the outbox and both dispute branches');

 assert.equal(archiveOf(waitingClass).open.entryId,entry.id);assert.equal(waitingClass.marks[0].value,'4');
 const ackedRevision=a.f.run({path:'account-sync/v2/head'}).body.revision;
 assert.equal(ackedRevision,decoded.targetRevision);
 await a.access.reopen();
 const member=a.f.state.members[0],grants=member.deviceSessions;
 member.deviceSessions=grants.filter(g=>g.id!=='pc');
 try{await assert.rejects(a.sync({maintenance:false}),e=>e.status===401);}
 finally{member.deviceSessions=grants;}
 assert.deepEqual(await a.access.dumpAll(),waitingClass);
 const settledClass=await a.sync({maintenance:false});assert.equal(settledClass.reason,'open-grade');assert.equal(settledClass.revision,ackedRevision);
 assert.equal((await a.sync({maintenance:false})).reason,'open-grade');
 assert.equal(a.f.run({path:'account-sync/v2/head'}).body.revision,ackedRevision,'retry after ACK cannot upload the scoped-out grade');
 await phoneSync();
 const receivedClass=await use(away,()=>b.dumpAll());
 assert.equal(receivedClass.marks[0].value,'5');assert.equal(receivedClass.workRecords.find(r=>r.id===historyKey).events.at(-1).after.value,'5');
 assert.equal(receivedClass.classes.find(r=>r.id==='independent').name,'Independent pending class');
 assert.equal(receivedClass.marks.find(r=>r.id===otherMark.id).value,'2');
 assert.equal(receivedClass.workRecords.find(r=>r.id===otherHistory).events[0].after.value,'2');
 await use(away,()=>edit(b,'5',otherMark));
 const peerWrite=await phoneSync();assert.equal(peerWrite.revision,ackedRevision+1);
 await a.access.reopen();const receivedOnly=await a.sync({maintenance:false});
 assert.deepEqual(receivedOnly,{status:'conflict',conflicts:1,reason:'open-grade',revision:peerWrite.revision,pushed:false,changed:true});
 const afterReceive=await a.access.dumpAll();
 assert.equal(afterReceive.marks.find(r=>r.id===otherMark.id).value,'5');
 assert.equal(afterReceive.workRecords.find(r=>r.id===otherHistory).events.at(-1).after.value,'5');
 assert.equal(afterReceive.marks.find(r=>r.id===mark.id).value,'4');assert.equal(archiveOf(afterReceive).open.entryId,entry.id);
 await a.access.reopen();assert.equal((await a.sync({maintenance:false})).reason,'open-grade');
 assert.deepEqual(await a.access.dumpAll(),afterReceive);
 const oldPreview=await a.sync({review:true});
 const oldGrade=oldPreview.details.find(r=>r.store==='marks'),oldHistory=oldPreview.details.find(r=>r.id===historyKey);
 await use(away,()=>edit(b,'2'));const changedDispute=await phoneSync();
 assert.equal(changedDispute.revision,peerWrite.revision+1);
 assert.equal((await a.sync({maintenance:false})).reason,'open-grade-changed');
 assert.deepEqual(await a.access.dumpAll(),afterReceive,'changed cloud side may not replace local grade or advance checkpoint');
 assert.equal((await a.sync({resolution:{fingerprint:oldPreview.fingerprint,choices:{[oldGrade.key]:'remote',[oldHistory.key]:'remote'}}})).reason,'changed');
 assert.deepEqual(await a.access.dumpAll(),afterReceive,'stale review did not rewrite or archive another branch');
 a.runtime.canPartiallySyncSyntheticGrades=()=>false;
 const beforeReview=await a.access.dumpAll();
 assert.equal(beforeReview.marks[0].value,'4');assert.equal(marker(beforeReview).checkpoint.revision,peerWrite.revision);assert.equal(marker(beforeReview).pending,null);
 assert.deepEqual(await a.sync({maintenance:false}),{status:'conflict',conflicts:1,reason:'open-grade'});
 assert.equal(a.f.run({path:'account-sync/v2/head'}).body.revision,changedDispute.revision,'receiving and reopening must not write the quarantined grade');
 await assert.rejects(protectedTidV2Maintenance({runtime:a.runtime,access:a.access,enabled:true},{action:'rollback',confirmed:true}),/сверку спорной оценки/);
 await a.access.edit('marks',{...beforeReview.marks[0],value:'2'});
 assert.equal((await a.sync({review:true})).reason,'open-grade-changed','a changed branch cannot be silently closed');
 await a.access.edit('marks',beforeReview.marks[0]);
 const preview=await a.sync({review:true}),grade=preview.details.find(x=>x.store==='marks'),history=preview.details.find(x=>x.id===historyKey);
 assert.deepEqual([grade.base.value,grade.local.value,grade.remote.value],['3','4','2']);assert.ok(history);
 assert.notEqual(preview.fingerprint,oldPreview.fingerprint);
 await assert.rejects(a.sync({resolution:{fingerprint:preview.fingerprint,choices:{[grade.key]:'local',[history.key]:'remote'}}}),/одну версию/);
 assert.deepEqual(await a.access.dumpAll(),beforeReview);
 assert.equal(a.f.run({path:'account-sync/v2/head'}).body.revision,changedDispute.revision);
 await a.access.edit('classes',{id:'independent',name:'Independent edit after review',gradeLevel:7});
 assert.equal((await a.sync({resolution:{fingerprint:preview.fingerprint,choices:{[grade.key]:'remote',[history.key]:'remote'}}})).reason,'changed');
 const renewed=await a.sync({review:true});
 const confirmed={fingerprint:renewed.fingerprint,choices:{[grade.key]:'remote',[history.key]:'remote'}};
 const dry=await a.sync({review:true,resolution:confirmed});assert.equal(dry.status,'review-ready');
 assert.equal(archiveOf(await a.access.dumpAll()).entries.length,1,'review does not write private evidence');
 a.runtime.lose();
 await assert.rejects(a.sync({resolution:{fingerprint:renewed.fingerprint,choices:{[grade.key]:'remote',[history.key]:'remote'}}}),/lost ACK/);
 const waiting=await a.access.dumpAll();
 assert.equal(archiveOf(waiting).open.entryId,entry.id);
 const [firstEvidence,fresh]=archiveOf(waiting).entries;
 assert.deepEqual(firstEvidence,entry);assert.deepEqual([fresh.base.grade.value,fresh.local.grade.value,fresh.cloud.grade.value],['3','4','2']);
 assert.equal(fresh.cloud.history.events.at(-1).after.value,'2');assert.equal(fresh.cloudRevision,changedDispute.revision);
 assert.equal(marker(waiting).pending.openGradeResolution,entry.id);
 const alreadyCommitted=a.f.run({path:'account-sync/v2/head'}).body.revision;
 await a.access.reopen();
 a.runtime.setActive(false);
 await assert.rejects(a.sync({maintenance:false}),/владелец/);
 assert.equal(archiveOf(await a.access.dumpAll()).open.entryId,entry.id);
 a.runtime.setActive(true);
 assert.equal((await a.sync({maintenance:false})).status,'synced');
 assert.equal(a.f.run({path:'account-sync/v2/head'}).body.revision,alreadyCommitted,'receipt replay does not add another revision');
 await phoneSync();
 const final=await use(away,()=>b.dumpAll());
 assert.equal(final.marks[0].value,'2');assert.equal(final.workRecords.find(r=>r.id===historyKey).events.at(-1).after.value,'2');
 assert.equal(final.classes.find(r=>r.id==='independent').name,'Independent edit after review');
 assert.equal(archiveOf(final),undefined,'private conflict evidence must not enter the normal ledger or peer profile');
 await a.access.reopen();const resolved=await a.access.dumpAll();
 const finalArchive={...archive,entries:[entry,fresh]};
 assert.deepEqual(archiveOf(resolved),finalArchive,'original and newly reviewed branches survive choosing the active grade');
 assert.equal(archiveOf(projectTidData(resolved)),undefined);
 assert.equal(archiveOf(splitDeviceSnapshot(resolved).portable),undefined);
 const deviceState=splitDeviceSnapshot(resolved).device;
 assert.deepEqual(validateDeviceCheckpoints(deviceState).find(r=>r.id===TID_GRADE_CONFLICTS),finalArchive);
 const wrong={...archive,binding:'f'.repeat(64)};
 assert.throws(()=>validateDeviceCheckpoints(deviceState.map(r=>r.id===TID_GRADE_CONFLICTS?wrong:r)),/другой базе/);
 const protectedFile=await exportEncryptedRecoveryCopy({data:resolved,backupPassword});
 assert.doesNotMatch(protectedFile,/synthetic-pupil|grade-conflicts/);
 globals();const restored=environment();Object.assign(globalThis,home);
 await use(restored,async()=>{
  await recoverIntoEmptyEncryptedStorage({passwords,backupPassword,file:protectedFile,confirmed:true});
  const device=await openVaultAccess(t),data=await device.dumpAll();
  assert.equal(data.marks[0].value,'2');assert.deepEqual(archiveOf(data),finalArchive);
 });
 // A newly entered score may happen to equal the old losing branch. The
 // closed evidence must not quarantine that legitimate, independent edit.
 await edit(a.access,'4');assert.equal((await a.sync({maintenance:false})).status,'synced');
 await phoneSync();assert.equal((await use(away,()=>b.dumpAll())).marks[0].value,'4');
 assert.deepEqual(archiveOf(await a.access.dumpAll()),finalArchive);
 // Confirm the changed cloud branch without an outgoing operation when the
 // workspace has no other edits. The verified revision must not increase.
 await edit(a.access,'2');await use(away,()=>edit(b,'5'));await phoneSync();
 assert.equal((await a.sync({maintenance:false})).status,'conflict');
 await use(away,()=>edit(b,'3'));const cloudOnly=await phoneSync();
 const refresh=await a.sync({review:true});
 assert.equal(refresh.status,'conflict');
 const versions=Object.fromEntries(refresh.details.map(r=>[r.key,'remote']));
 const applied=await a.sync({resolution:{fingerprint:refresh.fingerprint,choices:versions}});
 assert.equal(applied.status,'synced');assert.equal(applied.pushed,false);
 const resolvedAgain=await a.access.dumpAll();
 assert.equal(resolvedAgain.marks[0].value,'3');assert.equal(archiveOf(resolvedAgain).open,undefined);
 assert.ok(archiveOf(resolvedAgain).entries.some(r=>r.base.grade.value==='4'&&r.local.grade.value==='2'&&r.cloud.grade.value==='3'));
 assert.equal(a.f.run({path:'account-sync/v2/head'}).body.revision,cloudOnly.revision);
 // Optional cross-version compatibility check. Uses disposable in-memory
 // databases only, and never strips metadata from the source vault.
 if(process.env.TEACHAPP_LEGACY_VAULT_QA){
  const legacy=await import(pathToFileURL(resolve(process.env.TEACHAPP_LEGACY_VAULT_QA,'js/encrypted-storage.js')).href);
  await edit(a.access,'4');
  const source=await a.access.dumpAll();
  assert.equal(marker(source).pending,null);assert.equal(archiveOf(source).open,undefined);
  await assert.rejects(verifyCurrentEncryptedRecoveryCopy({data:source,file:protectedFile,backupPassword}),/устарела/);
  const exact=await exportEncryptedRecoveryCopy({data:source,backupPassword});
  assert.equal(await verifyCurrentEncryptedRecoveryCopy({data:source,file:exact,backupPassword}),true);
  a.access.close();
  await assert.rejects(legacy.openEncryptedStorage({passwords}),/Неизвестная контрольная точка устройства/);
  await a.access.reopen();assert.deepEqual(await a.access.dumpAll(),source);
  const expected={...source,meta:source.meta.filter(r=>r.id!==TID_GRADE_CONFLICTS)};
  const disposableFile=await exportEncryptedRecoveryCopy({data:expected,backupPassword});
  const restoreInFreshProfile=async(file,verify)=>{
   globals();const detached=environment();Object.assign(globalThis,home);
   return use(detached,async()=>{
    await recoverIntoEmptyEncryptedStorage({passwords,backupPassword,file,confirmed:true});
    await verify();
   });
  };
  await restoreInFreshProfile(disposableFile,async()=>{
   const instance=await legacy.openEncryptedStorage({passwords});
   try{
    const actual=await instance.transaction(names,'readonly',async stores=>Object.fromEntries(await Promise.all(names.map(async name=>[name,await stores[name].getAll()]))));
    assert.deepEqual(actual,expected,'all journal tables and the newer unsent grade must be retained');
    assert.equal(actual.marks.find(r=>r.id===mark.id).value,'4');
    assert.equal(actual.workRecords.find(r=>r.id===historyKey).events.at(-1).after.value,'4');
   }finally{instance.close();}
  });
  await restoreInFreshProfile(exact,async()=>{
   const rehydrated=await openVaultAccess(t);assert.deepEqual(await rehydrated.dumpAll(),source);
  });
  assert.deepEqual(await a.access.dumpAll(),source,'neither test copy touches the original journal or archive');
  assert.equal(a.f.run({path:'account-sync/v2/head'}).body.revision,cloudOnly.revision);
 }

});

test('Protected two-device sync stops when a deleted pupil has a new grade on the peer',async t=>{
 const pupil={id:'linked-synthetic-pupil',classId:'one',fullName:'Synthetic pupil'};
 const lesson={id:'linked-synthetic-lesson',classId:'one',date:'2026-09-10'};
 const mark={id:'linked-synthetic-grade',studentId:pupil.id,lessonId:lesson.id,value:'4',source:'manual',flag:null};
 const a=await setup(t,d=>{d.students.push(pupil);d.lessons.push(lesson);});
 await a.prepare();await a.migrate();
 const initial=await a.sync({maintenance:false});
 const environment=()=>({indexedDB,localStorage,navigator});
 const home=environment();
 const use=async(env,fn)=>{const saved=environment();Object.assign(globalThis,env);try{return await fn();}finally{Object.assign(globalThis,saved);}};
 globals();const away=environment();Object.assign(globalThis,home);
 const other=runtimeFor(a.f,{deviceId:'phone',bearer:phone});
 const peer=await use(away,async()=>{
  await nativeSeed(blank());const file=await prepareNativeEncryptionCopy({backupPassword});
  await activateNativeEncryption({passwords,backupPassword,file,confirmed:true});
  const access=await openVaultAccess(t);assert.equal((await joinBlankProtectedTidV2({runtime:other,access})).revision,initial.revision);return access;
 });
 await a.access.syncTransaction('students','readwrite',s=>s.students.delete(pupil.id));
 await use(away,()=>peer.syncTransaction(['marks','workRecords'],'readwrite',async stores=>{
  await stores.marks.put(mark);await appendGradeHistory(stores.workRecords,{scope:'lesson',studentId:pupil.id,lessonId:lesson.id},gradeState(null),gradeState(mark));
 }));
 const uploaded=await use(away,()=>runProtectedTidV2({runtime:other,access:peer,enabled:true,options:{maintenance:false}}));
 assert.equal(uploaded.revision,initial.revision+1);
 const local=await a.access.dumpAll(),remote=await use(away,()=>peer.dumpAll());
 assert.equal(local.students.length,0);assert.deepEqual(remote.students,[pupil]);assert.deepEqual(remote.marks,[mark]);
 const blocked={status:'review',reason:'linked-school-records'};
 assert.deepEqual(await a.sync({maintenance:false}),blocked);
 assert.deepEqual(await a.sync({review:true,maintenance:false}),blocked);
 await a.access.reopen();assert.deepEqual(await a.sync({maintenance:false}),blocked);
 assert.deepEqual(await a.access.dumpAll(),local);
 assert.deepEqual(await use(away,()=>peer.dumpAll()),remote);
 assert.equal(a.f.run({path:'account-sync/v2/head'}).body.revision,uploaded.revision);
});
