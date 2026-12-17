/* Protected v2 adapter for the existing TID session. Not enabled by the production config. */
import * as db from './db.js';
import {createProtectedTidV2Store,TID_V2_CHECKPOINT,finishProtectedTidV2Rollback} from './tid-v2-storage.js';
import {createTidClientLab} from './tid-v2-client.js';
import {createTidBackupLab,verifyTidBackup,restoreTidRecordsLab} from './tid-v2-backup.js';
import {recoverTidLedger} from './tid-v2-recovery.js';
import {TID_LEDGER_LIMITS as ledgerLimits,TID_KEY_EPOCH_SIZE,TID_KEY_EPOCHS,tidEpochBoundary} from './tid-v2-wire.js';
import {TID_BACKUP_LIMITS as backupLimits} from './tid-v2-backup-wire.js';
import {verifyCurrentEncryptedRecoveryCopy} from './encrypted-storage.js';
import {TID_GRADE_CONFLICTS} from './device-checkpoint-migration.js';
import {tidV2PilotClientAllowed,tidV2ProductionClientAllowed} from './rollout-policy.js';
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export function tidV2RuntimeAllowed(config,location=globalThis.location){return config?.tidV2Lab===true&&config.origin==='https://platform-ui.example.invalid'&&config.apiOrigin==='https://platform-api.example.invalid'&&config.firebase?.projectId==='teachapp-synthetic'&&location?.origin===config.origin||tidV2PilotClientAllowed(config,location)||tidV2ProductionClientAllowed(config,location);}
export async function runProtectedTidV2({runtime,access=db,permitted=()=>true,options={},enabled=false}){
 check(enabled===true&&access.isEncryptedStorage()&&access.encryptedStorageAllowed(),'TID v2 не активирован или хранилище закрыто');
 const actor=runtime.status();check(runtime.nativeSyncEnabled&&actor?.member?.role==='owner','Требуется владелец TID');
 const allowed=()=>{const a=runtime.status();return permitted()&&access.encryptedStorageAllowed()&&a?.uid===actor.uid&&a?.workspace===actor.workspace&&a?.deviceId===actor.deviceId&&a?.member?.role==='owner';};
 check(allowed(),'Сеанс закрыт');const data=await access.dumpAll();check(allowed(),'Сеанс закрыт');
 const marker=data.meta.find(r=>r.id===TID_V2_CHECKPOINT);check(marker?.phase==='active','Устройство не перенесено');
 // The server exposes the ordinary key only while v2 is active. The
 // successful key read already checks the same fence as a separate status
 // request. On an inactive response, verify rollback before doing anything.
 let info,rolledBack=false;
 try{info=await runtime.request('account-sync/v2/key');}
 catch(error){
  if(error?.status!==409||error.code!=='tid-v2-inactive')throw error;
  check(allowed(),'Сеанс закрыт');
  const state=await runtime.request('account-sync/v2/status');check(allowed(),'Сеанс закрыт');
  if(state.mode!=='rolled-back')throw error;
  if(data.meta.find(r=>r.id===TID_GRADE_CONFLICTS)?.open)return {status:'review',reason:'open-grade-rollback'};
  check(state.sourceBinding===marker.source.binding&&state.revision>=marker.checkpoint.revision,'Серверный откат не подтверждён');
  if(!marker.pending)return finishProtectedTidV2Rollback({runtime,access,permitted:allowed,review:options.review,resolution:options.resolution});
  rolledBack=true;info=await runtime.request('account-sync/v2/rollback-key');check(info.revision===state.revision,'Серверный откат изменился');
 }
 check(allowed()&&hash(info?.key)&&info.binding===marker.binding,'Другая привязка TID');
 async function request(path,method='GET',body){
  check(allowed(),'Сеанс закрыт');
  try{const value=await runtime.request('account-sync/v2/'+path,method,body);check(allowed(),'Сеанс закрыт');return {status:path==='append'?(value.replayed?200:201):200,body:value};}
  catch(e){check(allowed(),'Сеанс закрыт');if(e.status===409&&e.code==='revision')return {status:409,body:{error:'revision'}};if(e.status===410)return {status:410,body:{error:'compacted'}};if(e.status===507&&['ledger-full','epoch-rotation-required','receipt-limit'].includes(e.code))return {status:507,body:{error:e.code}};throw e;}
 }
 const transport=rolledBack?{receipt:p=>request('rollback-receipt','POST',p)}:{head:()=>request('head'),entry:r=>request('entry/'+r),append:p=>request('append','PUT',p)};
 const run=createTidClientLab({store:createProtectedTidV2Store({access,binding:info.binding,permitted:allowed}),transport,binding:info.binding,key:info.key,permitted:allowed,online:()=>globalThis.navigator?.onLine!==false,receiptOnly:rolledBack,captureGradeConflicts:!rolledBack&&runtime.canCaptureSyntheticGradeConflicts?.()===true,fenceGradeConflicts:!rolledBack&&runtime.canFenceSyntheticGradeConflicts?.()===true,partiallySyncGrades:!rolledBack&&runtime.canPartiallySyncSyntheticGrades?.()===true});
 const result=await run(options);
 // Receipt resolution is not the rollback itself: require a new explicit
 // review against the current v1 snapshot after the pending packet is settled.
 if(rolledBack&&(result.status==='synced'||result.status==='retry'&&result.reason==='remote-changed'))return {status:'review',reason:'v2-rollback-review',changed:result.changed===true};
 if(!rolledBack&&result.status==='synced'&&!result.pendingLocal&&!options.review&&!options.resolution&&options.maintenance!==false){
  // Backup failures never turn a confirmed sync into a failed sync. A bounded
  // foreground throttle avoids fetching the archive index every minute.
  try{const maintenance=await automaticMaintenance({runtime,access,permitted:allowed,enabled});if(maintenance)return {...result,maintenance};}
  catch{return {...result,maintenance:{status:'retry'}};}
 }
 return result;
}

const lastMaintenance=new WeakMap();
const safeInt=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
export function tidV2Capacity(head,copies){
 check(safeInt(head?.revision,1,ledgerLimits.receipts)&&safeInt(head.count,1,ledgerLimits.entries)&&safeInt(head.bytes,1,ledgerLimits.total)&&Array.isArray(copies)&&copies.length<=backupLimits.copies,'Некорректные лимиты TID');
 check(copies.every((c,i)=>typeof c.id==='string'&&/^[a-f0-9]{32}$/.test(c.id)&&safeInt(c.revision,1,head.revision)&&safeInt(c.bytes,1,backupLimits.packet)&&safeInt(c.createdAt,0,Number.MAX_SAFE_INTEGER)&&(!i||copies[i-1].revision>c.revision)),'Некорректная история TID');
 const backupBytes=copies.reduce((n,c)=>n+c.bytes,0),epoch=Math.ceil(head.revision/TID_KEY_EPOCH_SIZE),epochUsed=head.revision-(epoch-1)*TID_KEY_EPOCH_SIZE,rotationRequired=tidEpochBoundary(head.revision),receiptHardLimit=head.revision>=ledgerLimits.receipts;
 check(backupBytes<=backupLimits.bytes,'Некорректный объём копий');
 return {entries:head.count,entryLimit:ledgerLimits.entries,ledgerBytes:head.bytes,ledgerLimit:ledgerLimits.total,receiptRevision:head.revision,receiptLimit:ledgerLimits.receipts,copies:copies.length,copyLimit:backupLimits.copies,backupBytes,backupLimit:backupLimits.bytes,compactRecommended:!receiptHardLimit&&(rotationRequired||head.count>=Math.floor(ledgerLimits.entries*.75)||head.bytes>=Math.floor(ledgerLimits.total*.75)),backupNearLimit:copies.length>=backupLimits.copies-1||backupBytes>=backupLimits.bytes-backupLimits.packet,epoch,epochLimit:TID_KEY_EPOCHS,epochUsed,epochSize:TID_KEY_EPOCH_SIZE,rotationRequired,receiptHardLimit,receiptNearLimit:epochUsed>=Math.floor(TID_KEY_EPOCH_SIZE*.9)};
}
async function maintenanceContext({runtime,access=db,permitted=()=>true,enabled=false}){
 check(enabled===true&&access.isEncryptedStorage()&&access.encryptedStorageAllowed(),'Требуется открытое защищённое хранилище TID');
 const actor=runtime.status();
 check(runtime.nativeSyncEnabled&&actor?.member?.role==='owner','Требуется владелец TID');
 const allowed=()=>{const a=runtime.status();return permitted()&&access.encryptedStorageAllowed()&&globalThis.navigator?.onLine!==false&&a?.uid===actor.uid&&a?.workspace===actor.workspace&&a?.deviceId===actor.deviceId&&a?.member?.role==='owner';};
 const guard=()=>check(allowed(),'Операция TID прервана');
 guard();const current=await access.dumpAll();guard();const marker=current.meta.find(r=>r.id===TID_V2_CHECKPOINT);
 check(marker?.phase==='active'&&!marker.pending&&!current.coachLive.length,'Сначала завершите матч и обмен TID');
 const status=await runtime.request('account-sync/v2/status');guard();
 check(status.mode==='v2'&&status.sourceBinding===marker.source.binding,'Облако TID 8.2 не активно');
 const info=await runtime.request('account-sync/v2/key');guard();
 check(hash(info.key)&&info.binding===marker.binding&&safeInt(info.revision,marker.checkpoint.revision,ledgerLimits.receipts),'Некорректная привязка TID');
 const {binding,key}=info;
 const request=async(path,method='GET',body)=>{
  guard();
  try{const value=await runtime.request('account-sync/v2/'+path,method,body);guard();return {status:method==='PUT'?(value.replayed?200:201):200,body:value};}
  catch(e){guard();if([409,410,507].includes(e.status))return {status:e.status,body:{error:e.code}};throw e;}
 };
 const transport={list:()=>request('backups'),copy:id=>request('backup/'+id),put:p=>request('backup','PUT',p)};
 const ledger={getHead:async()=>{const r=await request('head');check(r.status===200,'Не удалось прочитать журнал');return r.body;},getEntry:r=>request('entry/'+r)};
 return {binding,key,guard,allowed,current,marker,transport,ledger,request,store:createProtectedTidV2Store({access,binding,permitted:allowed})};
}
export async function protectedTidV2Maintenance(args,{action='history',copyId,selection,confirm,backupFile,backupPassword,confirmed=false,manual=true,now=Date.now()}={}){
 const c=await maintenanceContext(args);const {binding,key,guard,allowed,transport,ledger,request,store}=c;
 if(['restore','compact','rollback'].includes(action))check(!c.current.meta.find(r=>r.id===TID_GRADE_CONFLICTS)?.open,'Сначала завершите сверку спорной оценки');
 const history=async()=>{const head=await ledger.getHead(),r=await transport.list();guard();check(r.status===200&&r.body.binding===binding,'История недоступна');return {head,copies:r.body.copies,capacity:tidV2Capacity(head,r.body.copies)};};
 if(action==='history')return history();
 if(action==='backup'){
  const backup=await createTidBackupLab({binding,key,transport,ledger,checkpoint:c.marker.checkpoint,manual,now,permitted:allowed});
  return {...backup,...await history()};
 }
 check(typeof copyId==='string'&&/^[a-f0-9]{32}$/.test(copyId)||['compact','rollback'].includes(action),'Некорректная резервная копия');
 if(action==='verify'){
  const r=await transport.copy(copyId);guard();check(r.status===200&&r.body.id===copyId,'Копия недоступна');
  const verified=await verifyTidBackup(r.body,{binding,key});guard();return verified;
 }
 if(action==='restore')return restoreTidRecordsLab({store,transport,binding,key,copyId,selection,confirm:confirm??null,permitted:allowed});
 if(action==='prune'){
  check(confirmed===true,'Подтвердите удаление копии');
  const h=await history(),copy=h.copies.find(x=>x.id===copyId);
  check(copy&&copy.revision!==1&&h.copies[0].id!==copyId&&confirm===h.copies[0].id,'История изменилась или копия защищена');
  const newest=await transport.copy(confirm);guard();check(newest.status===200&&newest.body.id===confirm,'Последняя копия недоступна');
  await verifyTidBackup(newest.body,{binding,key});guard();
  const r=await request('backup/prune','POST',{id:copyId,expectedNewest:confirm,confirmed:true});
  check(r.status===200&&r.body.deleted===copyId,'Удаление не подтверждено');return history();
 }
 if(['compact','rollback'].includes(action)){
  check(confirmed===true,'Подтвердите изменение протокола или сокращение журнала');
  await verifyCurrentEncryptedRecoveryCopy({data:c.current,file:backupFile,backupPassword});guard();
  const remote=await recoverTidLedger({...ledger,binding,key,checkpoint:c.marker.checkpoint,incremental:true});guard();
  // Maintenance changes only the cloud representation. Unsent local edits
  // are not pushed, overwritten or cleared; independent local copy covers them.
  // A subsequent ordinary sync / explicit rollback review reconciles them.
  if(action==='compact')check(remote.revision<ledgerLimits.receipts,'Достигнут общий предел журнала: нужен согласованный возврат на 8.1');
  const backup=await createTidBackupLab({binding,key,transport,ledger,checkpoint:remote,manual:true,permitted:allowed});
  check(backup.status==='verified'&&backup.revision===remote.revision,'Нужна проверенная облачная копия текущей ревизии');guard();
  const r=await request(action,'POST',{expectedRevision:remote.revision,expectedDigest:remote.digest,confirmed:true,backupVerified:true});
  if(action==='rollback'){
   check(r.status===200&&r.body.mode==='rolled-back'&&r.body.retainedV2Revision===remote.revision,'Серверный возврат не подтверждён');
   return {status:'rolled-back',revision:r.body.revision};
  }
  check(r.status===200&&r.body.revision===remote.revision+1&&r.body.digest===remote.digest,'Сокращение не подтверждено');
  return {...await history(),status:'compacted',revision:r.body.revision};
 }
 throw Error('Неизвестная операция TID');
}
async function automaticMaintenance(args){
 // Abortable transports wrap the runtime on every attempt but retain its
 // status function, so account-scoped maintenance throttling survives retries.
 const scope=args.runtime.status,now=Date.now(),actor=scope(),id=JSON.stringify([actor.uid,actor.workspace,actor.deviceId]),prior=lastMaintenance.get(scope);
 if(prior?.id===id&&now>=prior.at&&now-prior.at<300000)return null;
 lastMaintenance.set(scope,{id,at:now});
 const r=await protectedTidV2Maintenance(args,{action:'backup',manual:false,now});
 return {status:r.status,reason:r.reason,capacity:r.capacity};
}
