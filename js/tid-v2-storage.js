/* TID v2 protected workspace adapter. Only unlocked v11 is supported.
 * A local v1 checkpoint remains intact for recovery; v2 never becomes portable.
 */
import * as db from './db.js';
import {validateBackup,BACKUP_VERSION} from './backup.js';
import {defaultSettings} from './model.js';
import {projectTidData,TID_CHECKPOINT} from './tid-sync.js';
import {checkedTidProjection,tidDataDigest} from './tid-v2-delta.js';
import {syncValuesEqual as same} from './sync.js';
import {verifyCurrentEncryptedRecoveryCopy} from './encrypted-storage.js';
import {decryptBackup} from './privacy.js';
import {verifyTidBackup} from './tid-v2-backup.js';
export const TID_V2_CHECKPOINT='sync-checkpoint-tid-v2';
const names=Object.keys(db.SCHEMA),check=(ok,msg)=>{if(!ok)throw Error(msg);};
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const meta=(d,id)=>d.meta.find(r=>r.id===id)??null;
const sorted=r=>[...r].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
const sameAll=(a,b)=>names.every(n=>same(sorted(a[n]),sorted(b[n])));
const fields=['id','year','trimesters','rules','holidays','healthGroups'];
const protectedGuard=(access,permitted)=>()=>check(access.isEncryptedStorage()&&access.encryptedStorageAllowed()&&permitted(),'Требуется открытое защищённое хранилище TID');
const load=async stores=>Object.fromEntries(await Promise.all(names.map(async n=>[n,await stores[n].getAll()])));
function eligible(d){
 check(!d.coachLive.length,'Завершите активный матч');
 check(!d.meta.some(r=>r.id.startsWith('sync-checkpoint-migration-')||r.protocol==='delta-v3'),'Незавершённый перенос старого протокола');
}
function actorGuard(runtime,permitted){
 const a=runtime.status();check(runtime.nativeSyncEnabled&&a?.member?.role==='owner','Требуется владелец TID');
 return ()=>{const b=runtime.status();return permitted()&&b?.uid===a.uid&&b?.workspace===a.workspace&&b?.deviceId===a.deviceId&&b?.member?.role==='owner';};
}
async function writeMarker(access,current,marker,guard){
 await access.syncTransaction(names,'readwrite',async stores=>{
  guard();const latest=await load(stores);eligible(latest);check(sameAll(current,latest),'Локальные данные изменились');
  await stores.meta.put(marker);guard();
 });
}
export async function prepareProtectedTidV2({runtime,access=db,backupFile,backupPassword,confirmed=false,permitted=()=>true}){
 check(confirmed===true,'Подтвердите подготовку перехода');
 const allowed=actorGuard(runtime,permitted),guard=protectedGuard(access,allowed);guard();
 const current=await access.dumpAll();guard();eligible(current);check(!meta(current,TID_V2_CHECKPOINT),'Переход уже подготовлен');
 const cp=meta(current,TID_CHECKPOINT);check(cp&&rev(cp.revision)&&cp.revision>0,'Сначала синхронизируйте 8.1');
 await verifyCurrentEncryptedRecoveryCopy({data:current,file:backupFile,backupPassword});guard();
 const status=await runtime.request('account-sync/v2/status');guard();check(status.mode==='v1'&&status.sourceBinding===cp.binding&&status.sourceRevision===cp.revision,'Сначала синхронизируйте 8.1 на всех устройствах');
 const key=await runtime.request('account-sync/key'),remote=await runtime.request('account-sync/snapshot');guard();
 check(hash(key.key)&&key.binding===cp.binding&&key.revision===cp.revision&&remote.revision===cp.revision&&same(remote.envelope,cp.envelope),'Контрольная точка 8.1 не совпадает с облаком');
 const payload=await decryptBackup(cp.envelope,key.key);guard();
 check(payload.app==='teachapp-tid-sync'&&payload.version===1&&payload.backupVersion===BACKUP_VERSION&&payload.binding===cp.binding&&payload.revision===cp.revision,'Некорректная контрольная точка 8.1');
 const data=checkedTidProjection(payload.data),digest=await tidDataDigest(data);guard();
 const marker={id:TID_V2_CHECKPOINT,phase:'prepared',binding:null,generation:0,source:{binding:cp.binding,revision:cp.revision,digest},checkpoint:null,pending:null};
 await writeMarker(access,current,marker,guard);
 return {expectedRevision:cp.revision,expectedDigest:digest,confirmed:true,backupVerified:true};
}
export async function migratePreparedTidV2({runtime,access=db,confirmed=false,permitted=()=>true}){
 check(confirmed===true,'Подтвердите переключение облака');
 const allowed=actorGuard(runtime,permitted),guard=protectedGuard(access,allowed);guard();
 const current=await access.dumpAll();eligible(current);
 const marker=meta(current,TID_V2_CHECKPOINT);
 check(marker?.phase==='prepared','Сначала подготовьте устройство');
 const status=await runtime.request('account-sync/v2/status');guard();
 check(status.sourceBinding===marker.source.binding&&status.sourceRevision===marker.source.revision,'Исходная привязка изменилась');
 if(status.mode==='v1'){
  await runtime.request('account-sync/v2/migrate','POST',{expectedRevision:marker.source.revision,expectedDigest:marker.source.digest,confirmed:true,backupVerified:true});guard();
 }else check(status.mode==='v2','Переход уже завершён или отменён');
 return adoptProtectedTidV2({runtime,access,permitted:allowed});
}
export async function cancelPreparedTidV2({runtime,access=db,confirmed=false,permitted=()=>true}){
 check(confirmed===true,'Подтвердите отмену');
 const allowed=actorGuard(runtime,permitted),guard=protectedGuard(access,allowed);guard();
 const current=await access.dumpAll();eligible(current);
 const marker=meta(current,TID_V2_CHECKPOINT);check(marker?.phase==='prepared','Нет незавершённой подготовки');
 const status=await runtime.request('account-sync/v2/status');guard();
 check(status.mode==='v1'&&status.sourceBinding===marker.source.binding,'Облако уже переключено');
 await access.syncTransaction(names,'readwrite',async stores=>{
  guard();check(sameAll(current,await load(stores)),'Локальные данные изменились');await stores.meta.delete(TID_V2_CHECKPOINT);guard();
 });
}
export async function adoptProtectedTidV2({runtime,access=db,permitted=()=>true}){
 const allowed=actorGuard(runtime,permitted),guard=protectedGuard(access,allowed);guard();
 const current=await access.dumpAll();eligible(current);const marker=meta(current,TID_V2_CHECKPOINT),cp=meta(current,TID_CHECKPOINT);
 check(marker?.phase==='prepared'&&cp?.binding===marker.source.binding&&cp.revision===marker.source.revision,'Нет проверенной подготовки устройства');
 const status=await runtime.request('account-sync/v2/status');guard();check(status.mode==='v2'&&status.sourceBinding===marker.source.binding&&status.sourceRevision===marker.source.revision&&status.anchorDigest===marker.source.digest,'Снимок миграции не совпадает');
 const key=await runtime.request('account-sync/v2/key');guard();check(hash(key.binding)&&hash(key.key)&&key.revision>=1,'Некорректная привязка');
 const list=await runtime.request('account-sync/v2/backups');guard();check(list.binding===key.binding&&Array.isArray(list.copies),'История не подтверждена');
 const first=list.copies.find(c=>c.revision===1);check(first,'Исходная копия недоступна');
 const row=await runtime.request('account-sync/v2/backup/'+first.id);guard();
 const verified=await verifyTidBackup(row,key);guard();check(verified.id===first.id&&verified.revision===1&&verified.digest===marker.source.digest,'Исходная копия не совпадает');
 const next={...marker,phase:'active',binding:key.binding,generation:1,checkpoint:{binding:key.binding,revision:1,digest:verified.digest,data:verified.data}};
 await writeMarker(access,current,next,guard);
 return {binding:key.binding,revision:1};
}
export function createProtectedTidV2Store({access=db,binding,permitted=()=>true}){
 check(hash(binding),'Некорректная привязка TID');const guard=protectedGuard(access,permitted);let captured=null;
 function view(d){eligible(d);const m=meta(d,TID_V2_CHECKPOINT);check(m?.phase==='active'&&m.binding===binding,'Устройство не подготовлено для TID v2');return {binding,generation:m.generation,local:projectTidData(d),checkpoint:structuredClone(m.checkpoint),pending:structuredClone(m.pending)};}
 return {
  async read(){guard();const data=await access.dumpAll();guard();const row=view(data);captured={row:structuredClone(row),marker:structuredClone(meta(data,TID_V2_CHECKPOINT))};return row;},
  async compareAndSwap(generation,next,allowed=()=>true){
   guard();const old=captured;check(old&&next.binding===binding&&rev(generation)&&rev(generation+1),'Некорректная запись TID');
   if(old.row.generation!==generation)return false;
   const local=checkedTidProjection(next.local);
   return access.syncTransaction(names,'readwrite',async stores=>{
    guard();check(allowed(),'Обмен прерван');const latest=await load(stores),row=view(latest);
    if(!same(row,old.row)||!same(meta(latest,TID_V2_CHECKPOINT),old.marker))return false;
    const settings={...(meta(latest,'settings')??defaultSettings())};for(const k of fields)delete settings[k];Object.assign(settings,local.meta[0]);
    const marker={...old.marker,generation:generation+1,checkpoint:structuredClone(next.checkpoint),pending:structuredClone(next.pending)};
    const final={...local,coachLive:latest.coachLive,meta:latest.meta.filter(r=>!['settings',TID_V2_CHECKPOINT].includes(r.id)).concat(settings,marker)};
    validateBackup({app:'teachapp',version:BACKUP_VERSION,data:final});
    for(const n of names){const a=new Map(latest[n].map(r=>[r.id,r])),b=new Map(final[n].map(r=>[r.id,r]));for(const [id,r] of a)if(!b.has(id)||!same(r,b.get(id)))await stores[n].delete(id);for(const [id,r] of b)if(!a.has(id)||!same(r,a.get(id)))await stores[n].put(r);}
    guard();check(allowed(),'Обмен прерван');return true;
   });
  }
 };
}
