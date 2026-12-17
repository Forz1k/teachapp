import 'fake-indexeddb/auto';
import {IDBFactory} from 'fake-indexeddb';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../js/db.js';
import {probeStorageMode,prepareNativeEncryptionCopy,activateNativeEncryption,openEncryptedStorage,exportEncryptedRecoveryCopy,verifyCurrentEncryptedRecoveryCopy,inspectEncryptedRecoveryCopy,inspectNativeRecoveryCopy,recoverIntoEmptyEncryptedStorage,rotateEncryptedStorage} from '../js/encrypted-storage.js';
import {createVaultCipher,storageCipher} from '../js/vault-cipher.js';
import {BACKUP_VERSION} from '../js/backup.js';
import {encryptBackup} from '../js/privacy.js';
import {projectScope,prepareSync,executeSync,localSyncState,rebindDeltaDevice,cutoverDeltaMigrationDevice,rollbackDeltaMigrationDevice} from '../js/sync.js';
import * as C from '../js/coach.js';
import {createPersonalCode,savePersonalCode,readPersonalCode} from '../js/personal-sync.js';
import {clearSessionSyncCredentials} from '../js/sync-credential-storage.js';
const passwords={school:'synthetic-school-key',coach:'synthetic-coach-key',workspace:'synthetic-owner-key'},next={school:'synthetic-school-next',coach:'synthetic-coach-next',workspace:'synthetic-owner-next'},backupPassword='independent-copy-password',syncPassword='synthetic-sync-password';
const area='school',endpoint='https://synthetic.invalid',workspaceId='12345678-1234-1234-1234-123456789abc';
const storage=()=>{const values=new Map();return {getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)};};
const locks={request:async(name,options,fn)=>fn({name})};
function setupGlobals(t){
 const saved=Object.fromEntries(['navigator','localStorage','indexedDB'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 const install=(k,value)=>Object.defineProperty(globalThis,k,{configurable:true,value,writable:true});install('navigator',{locks});install('localStorage',storage());install('indexedDB',new IDBFactory());
 t.after(()=>{for(const [k,d] of Object.entries(saved)){if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];}});
}
async function seed(data){
 const q=indexedDB.open('teachapp',10),db=await new Promise((resolve,reject)=>{q.onupgradeneeded=()=>{for(const [n,d] of Object.entries(D.SCHEMA)){const s=q.result.createObjectStore(n,{keyPath:d.keyPath});for(const [i,k,o] of d.indexes)s.createIndex(i,k,o||{});}};q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
 await new Promise((resolve,reject)=>{const tx=db.transaction(Object.keys(D.SCHEMA),'readwrite');for(const [n,rows] of Object.entries(data))for(const row of rows)tx.objectStore(n).add(row);tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});db.close();
}
async function fixture(){
 const data=Object.fromEntries(Object.keys(D.SCHEMA).map(n=>[n,[]]));
 data.classes=[{id:'c',name:'Synthetic class',gradeLevel:7}];data.students=[{id:'p',classId:'c',fullName:'Synthetic pupil',number:1,normGroup:'girls'}];data.coachTeams=[{id:'t',name:'Synthetic team',archived:false}];
 const envelope=await encryptBackup({app:'teachapp-sync',version:1,backupVersion:BACKUP_VERSION,area,workspaceId,revision:1,snapshot:projectScope(data,area)},syncPassword);
 data.meta=[{id:'sync-checkpoint-school',endpoint,workspaceId,revision:1,envelope}];return data;
}
const read=(a,n)=>a.transaction(n,'readonly',s=>s[n].getAll());
async function editNativeClass(row){const q=indexedDB.open('teachapp',10),db=await new Promise((resolve,reject)=>{q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});try{await new Promise((resolve,reject)=>{const tx=db.transaction('classes','readwrite');tx.objectStore('classes').put(row);tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});}finally{db.close();}}
test('Shared codec rejects cross-domain ciphertext even with the same scope, bundle and password',async()=>{
 const bundleId=workspaceId,data={bundleMeta:[{id:'bundle',scope:area,bundleId}],classes:[{id:'c',name:'Synthetic'}]};
 const lab=createVaultCipher('teachapp-vault-lab'),rows=await lab.sealPartitionScope({scope:area,bundleId,password:passwords.school,data});
 await assert.rejects(storageCipher.openPartitionKeySession({scope:area,bundleId,password:passwords.school,rows}),/не удалось открыть/i);
});
test('Actual v10 → v11 requires verified independent file and checkpoint password; routes normal app/sync, rotates and recovers into empty profile',async t=>{
 setupGlobals(t);assert.equal(await probeStorageMode(),'empty');const data=await fixture();await seed(data);assert.equal(await probeStorageMode(),'native');
 localStorage.setItem('teachapp.personal-sync.v1','unsafe');await assert.rejects(prepareNativeEncryptionCopy({backupPassword}),/код/);localStorage.removeItem('teachapp.personal-sync.v1');
 const file=await prepareNativeEncryptionCopy({backupPassword});assert.doesNotMatch(file,/Synthetic|sync-checkpoint/);
 const args={passwords,backupPassword,file,checkpointPasswords:{school:syncPassword},confirmed:true};
 const report=await inspectNativeRecoveryCopy(args);assert.deepEqual(report,{records:3,checkpoints:1,pendingMigrations:0,currentVerified:true,authenticated:true,activationAllowed:false});assert.doesNotMatch(JSON.stringify(report),/Synthetic|synthetic.invalid|12345678/);assert.equal(await probeStorageMode(),'native');
 await assert.rejects(inspectNativeRecoveryCopy({...args,backupPassword:'wrong-copy-password'}));await assert.rejects(inspectNativeRecoveryCopy({...args,checkpointPasswords:{school:'wrong-password'}}));await assert.rejects(inspectNativeRecoveryCopy({...args,stillAllowed:()=>false}),/отменена/);assert.equal(await probeStorageMode(),'native');
 await assert.rejects(activateNativeEncryption({...args,checkpointPasswords:{school:'wrong-password'}}),/аутентификацию/);assert.equal(await probeStorageMode(),'native');
 await assert.rejects(activateNativeEncryption({...args,confirmed:false}),/подтверждение/);
 await editNativeClass({...data.classes[0],name:'Changed after copy'});await assert.rejects(inspectNativeRecoveryCopy(args),/устарела/);await assert.rejects(activateNativeEncryption(args),/не соответствует/);assert.equal(await probeStorageMode(),'native');await editNativeClass(data.classes[0]);
 const add=IDBObjectStore.prototype.add;let injected=false;
 IDBObjectStore.prototype.add=function(...values){if(this.transaction.mode==='versionchange'&&this.name==='school'){injected=true;throw new DOMException('Synthetic quota','QuotaExceededError');}return add.apply(this,values);};
 try{await assert.rejects(activateNativeEncryption(args),{name:'QuotaExceededError'});}finally{IDBObjectStore.prototype.add=add;}
 assert.equal(injected,true);assert.equal(await probeStorageMode(),'native');
 await activateNativeEncryption(args);assert.equal(await probeStorageMode(),'encrypted');
 await assert.rejects(openEncryptedStorage({passwords:{...passwords,coach:'incorrect-password'}}),/не удалось открыть/i);
 const access=await openEncryptedStorage({passwords});let active=true;D.configureEncryptedStorage({...access,isUnlocked:()=>active&&!access.isClosed()});
 assert.equal(D.isEncryptedStorage(),true);await assert.rejects(D.open(),{name:'NativeStorageFencedError'});
 for(const fn of [rebindDeltaDevice,cutoverDeltaMigrationDevice,rollbackDeltaMigrationDevice])await assert.rejects(fn({}),/Delta LAB/);
 assert.deepEqual(await D.getAll('students'),data.students);
 await assert.rejects(D.del('meta','sync-checkpoint-school'),/контрольных точек/);
 await D.put('classes',{id:'c',name:'Edited class',gradeLevel:7});
 const players=[];for(let i=0;i<6;i++)players.push(await C.savePlayer({teamId:'t',name:'Synthetic '+i,number:i+1,position:i===0?'setter':'outside'}));
 const roster=players.map(p=>p.id),live=await C.startLiveMatch({teamId:'t',date:'2025-09-01',opponent:'Synthetic LIVE',competition:'Cup',scheme:'5-1',roster,lineup:roster,bestOf:3,target:15,decider:15,firstServe:'ours'});
 await C.probeLiveStorage();const scored=await C.changeLiveMatch(live.id,0,{type:'rally',side:'ours',kind:'point'});assert.equal(scored.revision,1);
 await assert.rejects(C.changeLiveMatch(live.id,0,null),/изменился/);assert.equal((await C.readLiveMatch(live.id)).revision,1);
 const code=createPersonalCode(endpoint);savePersonalCode(code);assert.equal(readPersonalCode(),code);assert.equal(localStorage.getItem('teachapp.personal-sync.v1'),null);
 let remote={revision:1,envelope:data.meta[0].envelope};const client={get:async()=>structuredClone(remote),put:async(expected,envelope)=>{assert.equal(expected,remote.revision);return remote={revision:expected+1,envelope};}};
 const plan=await prepareSync({area,endpoint,password:syncPassword,client});await executeSync({plan,choices:{},password:syncPassword,client,confirmed:true});
 assert.equal((await D.get('meta','sync-checkpoint-school')).revision,2);assert.equal((await localSyncState({area,endpoint,password:syncPassword})).status,'clean');
 await assert.rejects(rotateEncryptedStorage({...args,newPasswords:next}),/устарела/);
 const latestData=await D.dumpAll(),latest=await exportEncryptedRecoveryCopy({data:latestData,backupPassword});assert.equal((await inspectEncryptedRecoveryCopy({...args,file:latest,current:latestData})).currentVerified,true);await assert.rejects(inspectEncryptedRecoveryCopy({...args,file,current:latestData}),/устарела/);
 await rotateEncryptedStorage({...args,file:latest,newPasswords:next});
 await assert.rejects(D.getAll('classes'),/не удалось открыть/i);assert.equal(access.isClosed(),true);active=false;clearSessionSyncCredentials();assert.equal(readPersonalCode(),null);
 const newAccess=await openEncryptedStorage({passwords:next});assert.equal((await read(newAccess,'classes'))[0].name,'Edited class');
 await assert.rejects(recoverIntoEmptyEncryptedStorage({...args,file:latest}),/зашифрованная|native fallback|заменена|существует/i);
 const original=indexedDB;newAccess.close();globalThis.indexedDB=new IDBFactory();globalThis.localStorage=storage();
 assert.equal(await probeStorageMode(),'empty');assert.equal((await inspectEncryptedRecoveryCopy({...args,file:latest})).currentVerified,false);assert.equal(await probeStorageMode(),'empty');await recoverIntoEmptyEncryptedStorage({...args,file:latest,passwords:next});
 const recovered=await openEncryptedStorage({passwords:next});assert.equal((await read(recovered,'classes'))[0].name,'Edited class');assert.equal((await read(recovered,'meta')).find(r=>r.id==='sync-checkpoint-school').revision,2);assert.equal((await read(recovered,'coachLive'))[0].revision,1);recovered.close();
 globalThis.indexedDB=original;assert.equal(await probeStorageMode(),'encrypted');
 globalThis.indexedDB=new IDBFactory();await assert.rejects(probeStorageMode(),/fallback/);
 const freshModule=await import('../js/db.js?lost-vault-marker');await assert.rejects(freshModule.open(),{name:'NativeStorageFencedError'});
});

test('Protected TeachID grant survives reopening and vault rekey, never enters recovery or normal DB snapshots',async t=>{
 setupGlobals(t);
 const data=await fixture();await seed(data);
 const file=await prepareNativeEncryptionCopy({backupPassword});
 const args={passwords,backupPassword,file,checkpointPasswords:{school:syncPassword},confirmed:true};
 await activateNativeEncryption(args);
 const binding='https://synthetic.invalid/teachid/workspace',other='synthetic-other',value='synthetic-device-token',renewed='synthetic-renewed-token';
 const a=await openEncryptedStorage({passwords});
 assert.equal(await a.loadLogin(binding),null);
 const generation=await a.writeLogin(binding,null,value);assert.ok(generation);
 assert.equal(await a.writeLogin(other,null,value),null);
 assert.equal(await a.loadLogin(other),null);
 assert.equal(await a.writeLogin(other,generation,value),null);
 assert.equal(await a.writeLogin(binding,crypto.randomUUID(),null),null);
 await a.syncTransaction(['classes'],'readwrite',s=>s.classes.put({...data.classes[0],name:'Changed after enabling login'}));
 const snapshot=await a.transaction(Object.keys(D.SCHEMA),'readonly',async stores=>Object.fromEntries(await Promise.all(Object.keys(D.SCHEMA).map(async name=>[name,await stores[name].getAll()]))));
 assert.doesNotMatch(JSON.stringify(snapshot),/synthetic-device-token|teachid-device-login/);
 const copy=await exportEncryptedRecoveryCopy({data:snapshot,backupPassword});
 a.close();await assert.rejects(a.loadLogin(binding),/закрыт/);
 const reopened=await openEncryptedStorage({passwords});
 assert.deepEqual(await reopened.loadLogin(binding),{generation,value});
 assert.equal(await reopened.writeLogin(binding,generation,renewed),generation);
 reopened.close();
 await rotateEncryptedStorage({...args,file:copy,newPasswords:next});
 const rotated=await openEncryptedStorage({passwords:next});
 assert.deepEqual(await rotated.loadLogin(binding),{generation,value:renewed});
 const original={indexedDB,localStorage};
 try{
  globalThis.indexedDB=new IDBFactory();globalThis.localStorage=storage();
  await recoverIntoEmptyEncryptedStorage({...args,file:copy,passwords:next});
  const recovered=await openEncryptedStorage({passwords:next});
  assert.equal(await recovered.loadLogin(binding),null);
  assert.equal((await read(recovered,'classes'))[0].name,'Changed after enabling login');recovered.close();
 }finally{Object.assign(globalThis,original);}
 assert.equal(await rotated.writeLogin(binding,generation,null),generation);
 assert.equal(await rotated.loadLogin(binding),null);rotated.close();
});

test('Synthetic hint reads only authenticated owner metadata, rechecks new revisions and never returns another binding',async t=>{
 setupGlobals(t);
 const data=await fixture();await seed(data);
 const file=await prepareNativeEncryptionCopy({backupPassword});
 await activateNativeEncryption({passwords,backupPassword,file,checkpointPasswords:{school:syncPassword},confirmed:true});
 const db=await openEncryptedStorage({passwords});
 const binding='synthetic-binding',value='synthetic-local-grant';
 try{
  assert.deepEqual(await db.readTidWatchState(binding),{revision:null,login:null});
  const generation=await db.writeLogin(binding,null,value);
  assert.ok(generation);
  const {projectTidData}=await import('../js/tid-sync.js'),{tidDataDigest}=await import('../js/tid-v2-delta.js');
  const view=projectTidData(data),digest=await tidDataDigest(view),key='b'.repeat(64),source={kind:'new',binding:'a'.repeat(64),revision:1,digest};
  const update=revision=>db.syncTransaction('meta','readwrite',s=>s.meta.put({id:'sync-checkpoint-tid-v2',phase:'active',binding:key,generation:revision,source,checkpoint:{binding:key,revision,data:view,digest},pending:null}));
  await update(3);
  const getAll=IDBObjectStore.prototype.getAll,stores=[];
  IDBObjectStore.prototype.getAll=function(...args){stores.push(this.name);return getAll.apply(this,args);};
  try{
   assert.deepEqual(await db.readTidWatchState(),{revision:3,login:null});
   assert.deepEqual(await db.readTidWatchState('other'),{revision:3,login:null});
   assert.deepEqual(await db.readTidWatchState(binding),{revision:3,login:{generation,value}});
   assert.deepEqual(stores,['workspace','workspace','workspace']);
  }finally{IDBObjectStore.prototype.getAll=getAll;}
  assert.equal(await db.writeLogin(binding,generation,null),generation);
  await update(4);
  assert.deepEqual(await db.readTidWatchState(binding),{revision:4,login:null});
  // A hint cannot authorize a malformed school snapshot. Tamper only with
  // this isolated fixture and prove the ordinary account path still refuses.
  const opened=indexedDB.open('teachapp',11),raw=await new Promise((ok,no)=>{opened.onsuccess=()=>ok(opened.result);opened.onerror=()=>no(opened.error);});
  try{await new Promise((ok,no)=>{
   const tx=raw.transaction('school','readwrite');tx.objectStore('school').delete('manifest');
   tx.oncomplete=ok;tx.onabort=()=>no(tx.error);
  });}finally{raw.close();}
  assert.deepEqual(await db.readTidWatchState(),{revision:4,login:null});
  await assert.rejects(db.loadLogin(binding));
  assert.equal(db.isClosed(),true);
 }finally{db.close();}
 await assert.rejects(db.readTidWatchState(binding),/закрыт/);
});

test('v11 copy authenticates before reading the current snapshot and refuses old or interrupted comparisons',async t=>{
 setupGlobals(t);
 const original=await fixture(),file=await exportEncryptedRecoveryCopy({data:original,backupPassword});
 const latest=structuredClone(original);latest.classes[0].name='Synthetic newer class';
 let reads=0,active=true;
 const compare=(loadCurrent,extra={})=>verifyCurrentEncryptedRecoveryCopy({file,backupPassword,loadCurrent:async()=>{reads++;return loadCurrent();},stillAllowed:()=>active,...extra});
 await assert.rejects(compare(()=>original,{backupPassword:'incorrect-independent-password'}));
 assert.equal(reads,0);
 assert.equal(await compare(()=>original),true);assert.equal(reads,1);
 await assert.rejects(compare(()=>latest),/устарела/);assert.equal(reads,2);
 await assert.rejects(compare(()=>{active=false;return original;}),/отменена/);assert.equal(reads,3);
 await assert.rejects(compare(()=>original),/отменена/);assert.equal(reads,3);
 assert.equal(await probeStorageMode(),'empty','comparison must not create or restore IndexedDB');
});
