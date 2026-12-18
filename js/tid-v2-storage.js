/* TID v2 protected workspace adapter. Only unlocked v11 is supported.
 * A local v1 checkpoint remains intact for recovery; v2 never becomes portable.
 */
import * as db from './db.js';
import {validateBackup,BACKUP_VERSION} from './backup.js';
import {defaultSettings} from './model.js';
import {projectTidData,TID_CHECKPOINT} from './tid-sync.js';
import {checkedTidProjection,tidDataDigest} from './tid-v2-delta.js';
import {gradeState,lessonHistoryKey} from './grade-history.js';
import {syncValuesEqual as same} from './sync.js';
import {verifyCurrentEncryptedRecoveryCopy,encryptedRecoverySnapshotDigest} from './encrypted-storage.js';
import {decryptBackup} from './privacy.js';
import {verifyTidBackup} from './tid-v2-backup.js';
import {recoverTidLedger} from './tid-v2-recovery.js';
import {reviewTidV2Merge} from './tid-v2-client.js';
import {TID_GRADE_CONFLICTS,tidGradeConflictLimit,validateTidGradeConflictArchive} from './device-checkpoint-migration.js';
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
 const localBackupDigest=await encryptedRecoverySnapshotDigest(current);guard();
 const marker={id:TID_V2_CHECKPOINT,phase:'prepared',binding:null,generation:0,source:{binding:cp.binding,revision:cp.revision,digest},checkpoint:null,pending:null,localBackupDigest};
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
  // The user can keep editing after preparing a copy. Do not send the switch
  // request until the independent copy still covers the latest local state.
  // Local writes after dispatch remain local; adoption never overwrites them.
  const latest=await access.dumpAll();guard();eligible(latest);
  check(same(meta(latest,TID_V2_CHECKPOINT),marker),'Подготовка устройства изменилась');
  const beforeMarker={...latest,meta:latest.meta.filter(r=>r.id!==TID_V2_CHECKPOINT)};
  check(hash(marker.localBackupDigest)&&await encryptedRecoverySnapshotDigest(beforeMarker)===marker.localBackupDigest,'Копия после подготовки устарела. Отмените подготовку, сохраните новую копию и подготовьте переход снова.');guard();
  await runtime.request('account-sync/v2/migrate','POST',{expectedRevision:marker.source.revision,expectedDigest:marker.source.digest,confirmed:true,backupVerified:true});guard();
 }else check(status.mode==='v2','Переход уже завершён или отменён');
 return adoptProtectedTidV2({runtime,access,permitted:allowed});
}
export async function cancelPreparedTidV2({runtime,access=db,confirmed=false,permitted=()=>true}){
 check(confirmed===true,'Подтвердите отмену');
 const allowed=actorGuard(runtime,permitted),guard=protectedGuard(access,allowed);guard();
 const current=await access.dumpAll();eligible(current);
 const marker=meta(current,TID_V2_CHECKPOINT);check(['prepared','joining'].includes(marker?.phase),'Нет незавершённой подготовки');
 const status=await runtime.request('account-sync/v2/status');guard();
 check(status.sourceBinding===marker.source.binding&&(marker.phase==='joining'||['v1','rolled-back'].includes(status.mode)),'Облако уже переключено');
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
 const {localBackupDigest:_,...prepared}=marker;
 const next={...prepared,phase:'active',binding:key.binding,generation:1,checkpoint:{binding:key.binding,revision:1,digest:verified.digest,data:verified.data}};
 await writeMarker(access,current,next,guard);
 return {binding:key.binding,revision:1};
}
const blank=()=>projectTidData(Object.fromEntries(names.map(n=>[n,n==='meta'?[defaultSettings()]:[]])));
async function context(runtime,guard){
 const status=await runtime.request('account-sync/v2/status');guard();
 check(status.mode==='v2'&&hash(status.sourceBinding)&&rev(status.sourceRevision)&&status.sourceRevision>0&&hash(status.anchorDigest),'Облако TID 8.2 не активно');
 const key=await runtime.request('account-sync/v2/key');guard();check(hash(key.binding)&&hash(key.key)&&rev(key.revision)&&key.revision>=1,'Некорректная привязка TID');
 return {status,key};
}
async function recover(runtime,key,guard){
 const cp=await recoverTidLedger({binding:key.binding,key:key.key,getHead:async()=>{guard();const h=await runtime.request('account-sync/v2/head');guard();return h;},getEntry:async r=>{guard();const p=await runtime.request('account-sync/v2/entry/'+r);guard();return {status:200,body:p};}});
 check(cp.revision>=key.revision&&cp.data,'Устаревшее облако');return cp;
}
async function oldBase(runtime,cp,status,guard){
 if(!cp)return blank();
 check(cp.binding===status.sourceBinding&&rev(cp.revision)&&cp.revision>0&&cp.revision<=status.sourceRevision,'Контрольная точка другого аккаунта или будущей ревизии');
 const key=await runtime.request('account-sync/v2/source-key');guard();
 check(key.binding===cp.binding&&hash(key.key)&&key.revision===status.sourceRevision,'Исходный ключ изменился');
 const p=await decryptBackup(cp.envelope,key.key);guard();
 check(p.app==='teachapp-tid-sync'&&p.version===1&&p.backupVersion===BACKUP_VERSION&&p.binding===cp.binding&&p.revision===cp.revision,'Некорректная исходная точка');
 const base=checkedTidProjection(p.data);
 if(cp.revision===status.sourceRevision)check(await tidDataDigest(base)===status.anchorDigest,'Исходный снимок не совпадает');
 return base;
}
async function replaceProtected(access,current,local,guard,{marker=null,v1=null,removeV2=false}={}){
 await access.syncTransaction(names,'readwrite',async stores=>{
  guard();const latest=await load(stores);eligible(latest);check(sameAll(current,latest),'Локальные данные изменились');
  const settings={...(meta(latest,'settings')??defaultSettings())};for(const k of fields)delete settings[k];Object.assign(settings,local.meta[0]);
  let extras=latest.meta.filter(r=>r.id!=='settings'&&r.id!==TID_V2_CHECKPOINT&&(!v1||r.id!==TID_CHECKPOINT));
  if(marker&&!removeV2)extras.push(marker);if(v1)extras.push(v1);
  const final={...local,coachLive:latest.coachLive,meta:extras.concat(settings)};
  validateBackup({app:'teachapp',version:BACKUP_VERSION,data:final});
  for(const n of names){const a=new Map(latest[n].map(r=>[r.id,r])),b=new Map(final[n].map(r=>[r.id,r]));for(const [id,r] of a)if(!b.has(id)||!same(r,b.get(id)))await stores[n].delete(id);for(const [id,r] of b)if(!a.has(id)||!same(r,a.get(id)))await stores[n].put(r);}
  guard();
 });
}
async function joinFingerprint(current,remote,source,phase){
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([phase,source,await tidDataDigest(projectTidData(current)),remote.binding,remote.revision,remote.digest])))),x=>x.toString(16).padStart(2,'0')).join('');
}
// Blank owner device joins without pairing or legacy credentials. Any existing
// sync metadata, non-default shared settings or records requires explicit review.
export async function joinBlankProtectedTidV2({runtime,access=db,permitted=()=>true,review=false}){
 const allowed=actorGuard(runtime,permitted),guard=protectedGuard(access,allowed);guard();
 const current=await access.dumpAll();guard();eligible(current);
 if(current.meta.some(r=>r.id.startsWith('sync-checkpoint-'))||!same(projectTidData(current),blank()))return {status:'setup',reason:'v2-join-review'};
 if(review)return {status:'setup',reason:'v2-join-review'};
 const {status,key}=await context(runtime,guard),remote=await recover(runtime,key,guard);guard();
 const marker={id:TID_V2_CHECKPOINT,phase:'active',binding:key.binding,generation:1,source:{kind:'new',binding:status.sourceBinding,revision:status.sourceRevision,digest:status.anchorDigest},checkpoint:remote,pending:null};
 await replaceProtected(access,current,remote.data,guard,{marker});
 return {status:'synced',revision:remote.revision,changed:true};
}
// A previously synchronized device has an authenticated common ancestor.
 // Automatic reattachment is read-only remotely and permits no deletions,
 // conflict choices or account changes. Preserve the original v1 checkpoint.
export async function joinKnownProtectedTidV2({runtime,access=db,permitted=()=>true}){
 const allowed=actorGuard(runtime,permitted),guard=protectedGuard(access,allowed);guard();
 const current=await access.dumpAll();guard();eligible(current);
 const cp=meta(current,TID_CHECKPOINT);
 if(!cp||meta(current,TID_V2_CHECKPOINT))return {status:'setup',reason:'v2-join-review'};
 const {status,key}=await context(runtime,guard);
 if(cp.binding!==status.sourceBinding)return {status:'review',reason:'different-account'};
 const base=await oldBase(runtime,cp,status,guard),remote=await recover(runtime,key,guard),local=projectTidData(current);
 const merged=reviewTidV2Merge({base,local,remote:remote.data,review:false,previousApproval:false});
 if(merged.stop)return {status:'review',reason:'v2-join-review'};
 const source={binding:cp.binding,revision:cp.revision,digest:await tidDataDigest(base)};
 const marker={id:TID_V2_CHECKPOINT,phase:'active',binding:key.binding,generation:1,source,checkpoint:remote,pending:null};
 guard();await replaceProtected(access,current,merged.next,guard,{marker});
 return {status:'synced',revision:remote.revision,changed:true};
}
// A nonempty or formerly v1 device must first prove an independent copy.
// No remote write during staging; the common ancestor is the authenticated
// historical local v1 checkpoint, not the migration's later anchor.
export async function prepareJoinProtectedTidV2({runtime,access=db,backupFile,backupPassword,confirmed=false,permitted=()=>true}){
 check(confirmed===true,'Подтвердите подключение');
 const allowed=actorGuard(runtime,permitted),guard=protectedGuard(access,allowed);guard();
 const current=await access.dumpAll();eligible(current);check(!meta(current,TID_V2_CHECKPOINT),'Устройство уже подготовлено');
 const cp=meta(current,TID_CHECKPOINT);
 check(cp||!current.meta.some(r=>r.id.startsWith('sync-checkpoint-')),'Сначала согласуйте старый relay');
 await verifyCurrentEncryptedRecoveryCopy({data:current,file:backupFile,backupPassword});guard();
 const {status,key}=await context(runtime,guard),base=await oldBase(runtime,cp,status,guard);
 const source=cp?{binding:cp.binding,revision:cp.revision,digest:await tidDataDigest(base)}:{kind:'new',binding:status.sourceBinding,revision:status.sourceRevision,digest:status.anchorDigest};
 const marker={id:TID_V2_CHECKPOINT,phase:'joining',binding:key.binding,generation:0,source,checkpoint:null,pending:null};
 await writeMarker(access,current,marker,guard);return {status:'review',reason:'v2-join-review'};
}
export async function finishJoinProtectedTidV2({runtime,access=db,permitted=()=>true,review=false,resolution=null,initialize=false}){
 const allowed=actorGuard(runtime,permitted),guard=protectedGuard(access,allowed);guard();
 const current=await access.dumpAll();eligible(current);
 const marker=meta(current,TID_V2_CHECKPOINT),cp=meta(current,TID_CHECKPOINT);check(marker?.phase==='joining','Подключение не подготовлено');
 const {status,key}=await context(runtime,guard);
 check(marker.binding===key.binding&&marker.source.binding===status.sourceBinding,'Другая привязка TID');
 const base=await oldBase(runtime,cp,status,guard);
 check(cp?cp.revision===marker.source.revision&&await tidDataDigest(base)===marker.source.digest:marker.source.kind==='new'&&marker.source.revision===status.sourceRevision&&marker.source.digest===status.anchorDigest,'Исходная точка изменилась');
 const remote=await recover(runtime,key,guard),local=projectTidData(current);
 if(!initialize&&!review&&!resolution)return {status:'review',reason:'v2-join-review'};
 const fp=await joinFingerprint(current,remote,marker.source,'join');
 const merged=reviewTidV2Merge({base,local,remote:remote.data,resolution,review,fp});
 if(merged.stop)return merged.stop;
 // Require the review fingerprint even if there are no conflicts.
 if(!resolution)return {status:'review',reason:'v2-join-review'};
 const next={...marker,phase:'active',generation:1,checkpoint:remote};
 await replaceProtected(access,current,merged.next,guard,{marker:next});
 return {status:'synced',revision:remote.revision,changed:true};
}
// Forward rollback is server-authoritative. A device may not forget an
// unacknowledged outbox; its exact receipt must be reconciled first.
export async function finishProtectedTidV2Rollback({runtime,access=db,permitted=()=>true,review=false,resolution=null}){
 const allowed=actorGuard(runtime,permitted),guard=protectedGuard(access,allowed);guard();
 const current=await access.dumpAll();eligible(current);const marker=meta(current,TID_V2_CHECKPOINT);
 check(marker?.phase==='active'&&!marker.pending,'Сначала согласуйте очередь изменений TID');
 const status=await runtime.request('account-sync/v2/status');guard();
 check(status.mode==='rolled-back'&&status.sourceBinding===marker.source.binding&&status.revision>=marker.checkpoint.revision,'Серверный откат не подтверждён');
 const info=await runtime.request('account-sync/key'),remote=await runtime.request('account-sync/snapshot');guard();
 check(info.binding===marker.source.binding&&hash(info.key)&&rev(remote.revision)&&remote.revision>=status.rollbackRevision&&remote.revision>=info.revision,'Некорректный снимок отката');
 const p=await decryptBackup(remote.envelope,info.key);guard();
 check(p.app==='teachapp-tid-sync'&&p.version===1&&p.backupVersion===BACKUP_VERSION&&p.binding===info.binding&&p.revision===remote.revision,'Некорректный снимок 8.1');
 const cloud=checkedTidProjection(p.data),base=checkedTidProjection(marker.checkpoint.data);
 check(await tidDataDigest(base)===marker.checkpoint.digest,'Контрольная точка повреждена');
 const fp=await joinFingerprint(current,{binding:info.binding,revision:remote.revision,digest:await tidDataDigest(cloud)},marker,'rollback');
 const merged=reviewTidV2Merge({base,local:projectTidData(current),remote:cloud,resolution,review,fp});
 if(merged.stop)return merged.stop;
 if(!resolution)return {status:'review',reason:'v2-rollback-review'};
 const v1={id:TID_CHECKPOINT,binding:info.binding,revision:remote.revision,envelope:remote.envelope,successfulAt:new Date().toISOString()};
 await replaceProtected(access,current,merged.next,guard,{v1,removeV2:true});
 // Returning the local profile does not send its unconfirmed changes.
 // Keep the indicator pending until v1 acknowledges the merged snapshot.
 return {status:'synced',revision:remote.revision,changed:true,pendingLocal:!same(merged.next,cloud)};
}
export function createProtectedTidV2Store({access=db,binding,permitted=()=>true}){
 check(hash(binding),'Некорректная привязка TID');const guard=protectedGuard(access,permitted);let captured=null;
 function view(d){
  eligible(d);const m=meta(d,TID_V2_CHECKPOINT),archive=meta(d,TID_GRADE_CONFLICTS);
  check(m?.phase==='active'&&m.binding===binding,'Устройство не подготовлено для TID v2');
  const openGrade=archive?.open?{...archive.open,entry:archive.entries.find(r=>r.id===archive.open.entryId)}:null;
  return {binding,generation:m.generation,local:projectTidData(d),checkpoint:structuredClone(m.checkpoint),pending:structuredClone(m.pending),...(openGrade?{openGrade:structuredClone(openGrade)}:{})};
 }
 return {
  async read(){guard();const data=await access.dumpAll();guard();const row=view(data);captured={row:structuredClone(row),marker:structuredClone(meta(data,TID_V2_CHECKPOINT))};return row;},
  async captureGradeConflicts(generation,entries,allowed=()=>true,open=null,refreshId=null){
   guard();const old=captured;
   if(!old||old.row.generation!==generation)return false;
   check(entries.length>0&&entries.length<=tidGradeConflictLimit,'Слишком много конфликтов для локального архива');
   const from=(projection,{studentId,lessonId})=>({
    grade:gradeState(projection.marks.find(r=>r.studentId===studentId&&r.lessonId===lessonId)),
    history:projection.workRecords.find(r=>r.id===lessonHistoryKey(studentId,lessonId))??null
   });
   const refreshed=refreshId===null?null:old.row.openGrade;
   if(refreshId!==null)check(!open&&refreshed?.entryId===refreshId&&entries.length===1,'Открытый спор изменился');
   check(old.row.checkpoint&&entries.every(entry=>{
    const ancestor=refreshed?.entry;
    return (ancestor?entry.studentId===ancestor.studentId&&entry.lessonId===ancestor.lessonId&&entry.baseRevision===ancestor.baseRevision&&same(entry.base,ancestor.base):
     entry.baseRevision===old.row.checkpoint.revision&&same(entry.base,from(old.row.checkpoint.data,entry)))&&same(entry.local,from(old.row.local,entry));
   }),'Основание конфликта изменилось');
   return access.syncTransaction(names,'readwrite',async stores=>{
    guard();check(allowed(),'Обмен прерван');const latest=await load(stores),row=view(latest);
    if(!same(row,old.row)||!same(meta(latest,TID_V2_CHECKPOINT),old.marker))return false;
    const previous=meta(latest,TID_GRADE_CONFLICTS);
    if(previous)check(previous.binding===binding,'Архив конфликтов привязан к другой базе');
    const seen=new Set(previous?.entries.map(x=>x.id)??[]),fresh=entries.filter(x=>!seen.has(x.id));
    if(open){
     check(!row.pending&&!previous?.open&&entries.some(e=>e.id===open.entryId)&&same(row.checkpoint.data.marks.find(r=>r.id===open.baseMark.id),open.baseMark),'Нельзя открыть спор с изменённой базой');
    }
    if(!fresh.length&&!open)return true;
    const archive=validateTidGradeConflictArchive({id:TID_GRADE_CONFLICTS,binding,entries:[...(previous?.entries??[]),...fresh],...(open?{open}:previous?.open?{open:previous.open}:{})});
    await stores.meta.put(archive);guard();check(allowed(),'Обмен прерван');return true;
   });
  },
  async compareAndSwap(generation,next,allowed=()=>true){
   guard();const old=captured;check(old&&next.binding===binding&&rev(generation)&&rev(generation+1),'Некорректная запись TID');
   if(old.row.generation!==generation)return false;
   const local=checkedTidProjection(next.local);
   return access.syncTransaction(names,'readwrite',async stores=>{
    guard();check(allowed(),'Обмен прерван');const latest=await load(stores),row=view(latest);
    if(!same(row,old.row)||!same(meta(latest,TID_V2_CHECKPOINT),old.marker))return false;
    const settings={...(meta(latest,'settings')??defaultSettings())};for(const k of fields)delete settings[k];Object.assign(settings,local.meta[0]);
    const marker={...old.marker,generation:generation+1,checkpoint:structuredClone(next.checkpoint),pending:structuredClone(next.pending)};
    const closeGrade=next.closeOpenGrade??null;
    if(closeGrade!==null)check(row.openGrade?.entryId===closeGrade&&!next.pending&&(!row.pending||row.pending.acked&&row.pending.openGradeResolution===closeGrade),'Спор нельзя закрыть до проверки записи');
    if(row.openGrade&&next.pending)check((next.pending.openGradeResolution??next.pending.openGradeBatch)===row.openGrade.entryId,'Очередь не привязана к спору');
    const extras=latest.meta.filter(r=>!['settings',TID_V2_CHECKPOINT].includes(r.id)).map(r=>{
     if(!closeGrade||r.id!==TID_GRADE_CONFLICTS)return r;
     const {open,...archived}=r;return archived;
    });
    const final={...local,coachLive:latest.coachLive,meta:extras.concat(settings,marker)};
    validateBackup({app:'teachapp',version:BACKUP_VERSION,data:final});
    for(const n of names){const a=new Map(latest[n].map(r=>[r.id,r])),b=new Map(final[n].map(r=>[r.id,r]));for(const [id,r] of a)if(!b.has(id)||!same(r,b.get(id)))await stores[n].delete(id);for(const [id,r] of b)if(!a.has(id)||!same(r,a.get(id)))await stores[n].put(r);}
    guard();check(allowed(),'Обмен прерван');return true;
   });
  }
 };
}
