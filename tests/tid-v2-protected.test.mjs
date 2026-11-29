import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {SCHEMA} from '../js/db.js';
import {IDBFactory} from 'fake-indexeddb';
import {prepareNativeEncryptionCopy,activateNativeEncryption,openEncryptedStorage,exportEncryptedRecoveryCopy} from '../js/encrypted-storage.js';
import {prepareProtectedTidV2,migratePreparedTidV2,cancelPreparedTidV2,adoptProtectedTidV2,createProtectedTidV2Store,TID_V2_CHECKPOINT} from '../js/tid-v2-storage.js';
import {runProtectedTidV2,tidV2RuntimeAllowed} from '../js/tid-v2-runtime.js';
import {createTidSyncEngine,TID_CHECKPOINT} from '../js/tid-sync.js';
import {splitDeviceSnapshot,validateDeviceCheckpoints} from '../js/device-checkpoint-migration.js';
import {defaultSettings} from '../js/model.js';
import {projectTidData} from '../js/tid-sync.js';
import {BACKUP_VERSION} from '../js/backup.js';
import {encryptBackup,decryptBackup} from '../js/privacy.js';
import {tidSyncKey,tidSqlStorage} from '../server/tid-sync.mjs';
import {tidLedgerSqlStorage,deriveTidLedgerKey,sealTidLedgerPacket} from '../server/tid-ledger-lab.mjs';
import {tidBackupSqlStorage} from '../server/tid-backup-lab.mjs';
import {tidMigrationSqlStorage,tidV2LabAllowed,prepareTidProtocolTransition,dispatchTidProtocol} from '../server/tid-migration-lab.mjs';
import {tidDataDigest,buildTidDelta} from '../tools/tid-delta-lab.mjs';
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
 t.after(()=>{for(const [k,d] of Object.entries(saved)){if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];}});
}
async function nativeSeed(data){
 const q=indexedDB.open('teachapp',10),d=await new Promise((resolve,reject)=>{q.onupgradeneeded=()=>{for(const [n,v] of Object.entries(SCHEMA)){const s=q.result.createObjectStore(n,{keyPath:v.keyPath});for(const [i,k,o] of v.indexes)s.createIndex(i,k,o||{});}};q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
 await new Promise((resolve,reject)=>{const tx=d.transaction(names,'readwrite');for(const n of names)for(const r of data[n])tx.objectStore(n).add(r);tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});d.close();
}
async function vault(t,data){
 globals(t);await nativeSeed(data);
 const file=await prepareNativeEncryptionCopy({backupPassword});await activateNativeEncryption({passwords,backupPassword,file,confirmed:true});
 let session=await openEncryptedStorage({passwords});t.after(()=>session.close());
 const access={isEncryptedStorage:()=>true,encryptedStorageAllowed:()=>!session.isClosed(),dumpAll:()=>session.transaction(names,'readonly',async s=>Object.fromEntries(await Promise.all(names.map(async n=>[n,await s[n].getAll()])))),syncTransaction:(...args)=>session.syncTransaction(...args),edit:(n,r)=>session.transaction([n],'readwrite',s=>s[n].put(r)),reopen:async()=>{session.close();session=await openEncryptedStorage({passwords});},close:()=>session.close()};
 return access;
}
function runtimeFor(f){
 let active=true,lost=false;const actor={uid:'synthetic-owner',workspace:'demo',deviceId:'pc',member:{role:'owner'}};
 const r={nativeSyncEnabled:true,status:()=>active?actor:null,request:async(path,method='GET',body)=>{
  const input={path,method,body};const prepared=method==='POST'?await f.prepare(input):null;
  const result=f.run(input,prepared);
  if(result.status>=400)throw Object.assign(Error(result.body.error),{status:result.status,code:result.body.error});
  if(lost&&path==='account-sync/v2/append'){lost=false;throw Error('lost ACK');}
  return result.body;
 },lose:()=>{lost=true;},setActive:v=>{active=v;}};
 return r;
}
const marker=d=>d.meta.find(r=>r.id===TID_V2_CHECKPOINT),cp=d=>d.meta.find(r=>r.id===TID_CHECKPOINT);
async function setup(t){
 const f=await fixture(t),data=structuredClone(f.data);data.meta[0].theme='dark';data.classes.push({id:'offline',name:'Offline before migration',gradeLevel:7});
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
test('Protected TID v2 source binding and deployment gate are fail closed',async t=>{
 const a=await setup(t);await a.prepare();
 const fake={...a.runtime,request:async(path,...args)=>path==='account-sync/v2/status'?{mode:'v2',sourceRevision:1,sourceBinding:'f'.repeat(64),anchorDigest:a.f.confirm.expectedDigest}:a.runtime.request(path,...args)};
 await assert.rejects(adoptProtectedTidV2({runtime:fake,access:a.access}),/не совпадает/);
 assert.equal(marker(await a.access.dumpAll()).phase,'prepared');
 const cfg={tidV2Lab:true,origin:'https://platform-ui.example.invalid',apiOrigin:'https://platform-api.example.invalid',firebase:{projectId:'teachapp-synthetic'}};
 assert.equal(tidV2RuntimeAllowed(cfg,{origin:cfg.origin}),true);assert.equal(tidV2RuntimeAllowed({...cfg,origin:'https://forz1k.github.io'},{origin:'https://forz1k.github.io'}),false);
 await assert.rejects(runProtectedTidV2({runtime:a.runtime,access:a.access}),/не активирован/);
});
