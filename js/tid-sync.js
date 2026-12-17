/* TID owner sync: private encrypted full workspace, never the spectator site.
 * The key is server-managed and held in memory for this operation only.
 * Existing relay checkpoints are preserved; no implicit destructive migration. */
import * as db from './db.js';
import {BACKUP_VERSION,validateBackup} from './backup.js';
import {defaultSettings} from './model.js';
import {projectScope,mergeScopes,syncValuesEqual as same} from './sync.js';
import {encryptBackup,decryptBackup,isEncryptedBackup,encryptedEnvelopeBytes} from './privacy.js';
import {accountRuntime} from './account-runtime.js';
export const TID_CHECKPOINT='sync-checkpoint-tid-v1';
export const TID_INTERVAL=60000;
const LIMIT=8*1024*1024,names=Object.keys(db.SCHEMA),hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),rev=x=>Number.isSafeInteger(x)&&x>=0;
const sorted=rows=>structuredClone(rows).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const settingsKeys=['id','year','trimesters','rules','holidays','healthGroups'];
export function projectTidData(data){
 const out=Object.fromEntries(names.map(n=>[n,n==='coachLive'?[]:n==='meta'?projectScope(data,'school').meta:sorted(data[n])]));
 return validateTidData(out);
}
function validateTidData(data){
 check(data&&Object.keys(data).length===names.length&&names.every(n=>Array.isArray(data[n]))&&data.coachLive.length===0,'Неподдерживаемый состав данных TID');
 check(data.meta.length===1&&data.meta[0].id==='settings'&&Object.keys(data.meta[0]).every(k=>settingsKeys.includes(k)),'Некорректные общие настройки');
 validateBackup({app:'teachapp',version:BACKUP_VERSION,data});
 projectScope(data,'school');projectScope(data,'coach');
 return data;
}
const empty=()=>projectTidData(Object.fromEntries(names.map(n=>[n,n==='meta'?[defaultSettings()]:[]])));
const checkpoint=data=>data.meta.find(r=>r.id===TID_CHECKPOINT)??null;
const pendingMigration=data=>data.meta.some(r=>r.id.startsWith('sync-checkpoint-migration-')||r.id.startsWith('sync-checkpoint-')&&r.protocol==='delta-v3');
const payload=(data,binding,revision)=>({app:'teachapp-tid-sync',version:1,backupVersion:BACKUP_VERSION,binding,revision,data});
async function openPacket(row,key,binding){
 check(row&&rev(row.revision)&&row.revision>0&&isEncryptedBackup(row.envelope),'Повреждён облачный пакет TID');
 const p=await decryptBackup(row.envelope,key);
 check(p?.app==='teachapp-tid-sync'&&p.version===1&&p.backupVersion===BACKUP_VERSION&&p.binding===binding&&p.revision===row.revision,'Пакет TID не соответствует аккаунту или версии');
 return validateTidData(p.data);
}
function byId(rows){return new Map(rows.map(r=>[r.id,r]));}
function shared(data,school,coach){
 const included=new Set([...school.workRecords,...coach.workRecords].map(x=>x.id));
 return data.workRecords.filter(x=>!included.has(x.id));
}
function mergeRows(b,l,r,choices){
 const [base,local,remote]=[b,l,r].map(byId),rows=[],conflicts=[];
 for(const id of [...new Set([...base.keys(),...local.keys(),...remote.keys()])].sort()){
  const a=base.get(id)??null,x=local.get(id)??null,y=remote.get(id)??null;
  let v;if(same(x,y))v=x;else if(same(x,a))v=y;else if(same(y,a))v=x;else{const key=JSON.stringify(['workRecords',id]),choice=Object.hasOwn(choices,key)?choices[key]:null;if(choice==='local')v=x;else if(choice==='remote')v=y;else{conflicts.push({key,store:'workRecords',id,base:a,local:x,remote:y});continue;}}
  if(v!==null)rows.push(structuredClone(v));
 }
 return {rows,conflicts};
}
function missingSchoolLinks(data){
 const pupils=byId(data.students),classes=byId(data.classes),lessons=byId(data.lessons);
 const pair=row=>pupils.has(row.studentId)&&lessons.has(row.lessonId)&&pupils.get(row.studentId).classId===lessons.get(row.lessonId).classId;
 return data.students.some(row=>!classes.has(row.classId))||data.lessons.some(row=>!classes.has(row.classId))||
  ['marks','participation','normResults'].some(store=>data[store].some(row=>!pair(row)))||
  ['monthly','exemptions','activityRestrictions','finalGrades'].some(store=>data[store].some(row=>!pupils.has(row.studentId)))||
  data.studentHealthProfiles.some(row=>!pupils.has(row.id));
}
export function mergeTidData(base,local,remote,choices={}, {firstUnion=false,mergeIndependentClassFields=false,reportLinkedSchoolConflicts=false}={}){
 for(const d of [base,local,remote])validateTidData(d);
 const scopes=[base,local,remote].map(d=>[projectScope(d,'school'),projectScope(d,'coach')]);
 const schoolScopes=scopes.map(s=>s[0]);
 // An uninitialized device has no historical common ancestor. Its synthetic
 // default calendar must never be treated as evidence of a year rollover.
 // Settings are one indivisible record; different first-union settings require
 // an explicit choice, while all school records still use the normal union.
 let settingsConflict=null;
 if(firstUnion){
  check(same(base,empty()),'Первое объединение требует пустой базы');
  const [,left,right]=schoolScopes.map(s=>s.meta[0]);
  const key=JSON.stringify(['meta','settings']),choice=Object.hasOwn(choices,key)?choices[key]:null;
  if(!same(left,right)&&choice!=='local'&&choice!=='remote')settingsConflict={key,store:'meta',id:'settings',base:null,local:left,remote:right};
  const selected=choice==='remote'?right:left;
  for(const scope of schoolScopes)scope.meta=[selected];
 }
 const school=mergeScopes(...schoolScopes,'school',choices,{mergeIndependentClassFields:!firstUnion&&mergeIndependentClassFields}),coach=mergeScopes(...scopes.map(s=>s[1]),'coach',choices);
 const common=mergeRows(...[base,local,remote].map((d,i)=>shared(d,...scopes[i])),choices);
 const details=[...(settingsConflict?[settingsConflict]:[]),...school.conflicts,...coach.conflicts,...common.conflicts];
 if(details.length)return {conflicts:details.length,details};
 const data={...school.snapshot,...coach.snapshot,workRecords:sorted([...school.snapshot.workRecords,...coach.snapshot.workRecords,...common.rows])};
 // Each input has already passed complete validation. Report a structural
 // conflict discovered only in the combination; do not prune children,
 // resurrect their parent, or make this bypass the full validator.
 if(reportLinkedSchoolConflicts&&missingSchoolLinks(data))return {linkedSchoolConflict:true};
 return {conflicts:0,data:validateTidData(data)};
}
function removed(before,after){
 return names.filter(n=>n!=='meta').reduce((count,n)=>{const ids=byId(after[n]);return count+before[n].filter(r=>!ids.has(r.id)).length;},0);
}
function localResult(current,cloud,cp){
 const localSettings=current.meta.find(r=>r.id==='settings')||defaultSettings(),settings={...localSettings};
 for(const key of settingsKeys)delete settings[key];
 Object.assign(settings,cloud.meta[0]);
 return {...structuredClone(cloud),coachLive:current.coachLive,meta:current.meta.filter(r=>r.id!=='settings'&&r.id!==TID_CHECKPOINT).concat(settings,cp)};
}
const result=(status,extra={})=>({area:'tid',status,...extra});
export function createTidSyncEngine({access=db,now=()=>new Date().toISOString()}={}){
 return async function sync({runtime,initialize=false,autoEnroll=false,permitted=()=>true,review=false,resolution=null}){
  const actor=runtime.status();
  if(!runtime.nativeSyncEnabled||actor?.member?.role!=='owner')return result('setup',{reason:'sign-in'});
  const stillAllowed=()=>{const s=runtime.status();return permitted()&&s?.uid===actor.uid&&s?.workspace===actor.workspace&&s?.deviceId===actor.deviceId&&s?.member?.role==='owner';};
  const guard=()=>check(stillAllowed(),'Синхронизация TID прервана');
  guard();const current=await access.dumpAll(),cp=checkpoint(current);
  if(current.meta.some(r=>r.id==='sync-checkpoint-tid-v2'))return result('review',{reason:'v2-pending'});
  if(pendingMigration(current))return result('review',{reason:'legacy-migration'});
  if(current.coachLive.length)return result('review',{reason:'active-match'});
  const local=projectTidData(current);
  const info=await runtime.request('account-sync/key');guard();
  check(hash(info?.binding)&&hash(info.key)&&rev(info.revision),'Некорректный ответ TID');
  const {binding,key}=info;
  if(cp&&cp.binding!==binding)return result('review',{reason:'different-account'});
  const remote=await runtime.request('account-sync/snapshot');guard();
  check(rev(remote?.revision)&&remote.revision>=info.revision&&(remote.revision?isEncryptedBackup(remote.envelope):remote.envelope===null),'Облачная ревизия TID некорректна');
  let cloud=remote.revision?await openPacket(remote,key,binding):empty(),next,base=null;
  guard();
  const fingerprint=review||resolution?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([binding,local,cp,remote])))),b=>b.toString(16).padStart(2,'0')).join(''):null;
  if(resolution&&resolution.fingerprint!==fingerprint)return result('review',{reason:'changed'});
  const choices=resolution?.choices??{};
  check(choices&&typeof choices==='object'&&!Array.isArray(choices)&&Object.values(choices).every(x=>x==='local'||x==='remote'),'Некорректный выбор версий');
  const conflict=merged=>result('conflict',{conflicts:merged.conflicts,...(review?{details:merged.details,fingerprint}:{})});
  if(cp){
   check(rev(cp.revision)&&cp.revision>0&&remote.revision>=cp.revision,'Облако вернуло устаревшую ревизию; данные сохранены');
   if(cp.revision===remote.revision)check(same(cp.envelope,remote.envelope),'Подмена ранее принятой ревизии TID');
   base=cp.revision===remote.revision?cloud:await openPacket(cp,key,binding);
   if(same(local,cloud))next=local;
   else{const merged=mergeTidData(base,local,cloud,choices);if(merged.conflicts)return conflict(merged);next=merged.data;}
  }else{
   const blank=empty(),localEmpty=same(local,blank),cloudEmpty=same(cloud,blank);
   if(same(local,cloud))next=local;
   else if(localEmpty)next=cloud;
   else if(!initialize&&!(autoEnroll&&!review&&remote.revision===0&&cloudEmpty))return result('setup',{reason:'first-sync'});
   else if(cloudEmpty)next=local;
   else{
    // One explicitly authorized first union without a common ancestor.
    // No deletion or silent same-ID replacement is possible.
    const merged=mergeTidData(blank,local,cloud,choices,{firstUnion:true});
    if(merged.conflicts)return conflict(merged);
    next=merged.data;
   }
  }
  const deletes=Math.max(removed(local,next),removed(cloud,next),base?removed(base,next):0);
  if(review)return result('review-ready',{fingerprint,deletes,revision:remote.revision});
  // A deletion already accepted in the authenticated cloud need not be confirmed again on every device.
  const newDeletion=removed(cloud,next)>0||!cp&&removed(local,next)>0;
  if(deletes&&newDeletion&&resolution?.allowDeletes!==true)return result('review',{reason:'deletion',deletes});
  const unchanged=remote.revision>0&&same(next,cloud);
  const revision=unchanged?remote.revision:remote.revision+1;
  const packet=payload(next,binding,revision);
  if(!unchanged&&encryptedEnvelopeBytes(packet)+100>LIMIT)return result('review',{reason:'packet-too-large'});
  const envelope=unchanged?remote.envelope:await encryptBackup(packet,key);
  guard();
  const checkCurrent=data=>{
   guard();
   check(!data.meta.some(r=>r.id==='sync-checkpoint-tid-v2')&&!pendingMigration(data)&&data.coachLive.length===0&&same(checkpoint(data),cp)&&same(projectTidData(data),local),'Локальные данные изменились; повторите синхронизацию');
  };
  checkCurrent(await access.dumpAll());
  const nextCheckpoint={id:TID_CHECKPOINT,binding,revision,envelope,successfulAt:now()};
  if(!unchanged){
   const ack=await runtime.request('account-sync/snapshot','PUT',{expectedRevision:remote.revision,envelope});guard();
   check(ack?.revision===revision&&same(ack.envelope,envelope),'Сервер не подтвердил новую ревизию TID');
  }
  const changed=!same(local,next);
  await access.syncTransaction(names,'readwrite',async stores=>{
   const latest=Object.fromEntries(await Promise.all(names.map(async n=>[n,await stores[n].getAll()])));
   checkCurrent(latest);
   const final=localResult(latest,next,nextCheckpoint);
   validateBackup({app:'teachapp',version:BACKUP_VERSION,data:final});
   // Delete only changed keys before insert, preserving the device settings,
   // old relay checkpoints, and private local-only records.
   for(const n of names){
    const a=byId(latest[n]),b=byId(final[n]);
    for(const [id,row] of a)if(!b.has(id)||!same(row,b.get(id)))await stores[n].delete(id);
    for(const [id,row] of b)if(!a.has(id)||!same(row,a.get(id)))await stores[n].put(row);
   }
   guard();
  });
  return result('synced',{revision,changed,successfulAt:nextCheckpoint.successfulAt});
 };
}
let report={phase:'idle',areas:[],at:null},reportEpoch=0;
const engine=createTidSyncEngine();
async function configuredEngine(options){
 const {runtime}=options;
 if(runtime.tidV2LabEnabled===true&&runtime.status()?.member?.role==='owner'){
  const actor=runtime.status(),allowed=()=>{const a=runtime.status();return options.permitted()&&a?.uid===actor.uid&&a?.workspace===actor.workspace&&a?.deviceId===actor.deviceId&&a?.member?.role==='owner';};
  const guard=()=>check(allowed(),'Синхронизация TID прервана');
  guard();let marker=await db.get('meta','sync-checkpoint-tid-v2');guard();
  const active=async(changed=false)=>{
   const {runProtectedTidV2}=await import('./tid-v2-runtime.js');
   try{const r=await runProtectedTidV2({runtime,permitted:allowed,enabled:true,options});return result(r.status,{...r,changed:changed||r.changed===true,successfulAt:r.status==='synced'?new Date().toISOString():undefined});}
   catch(error){if(!changed)throw error;return result('retry',{reason:'check',changed:true});}
  };
  if(marker?.phase==='joining'){
   const {finishJoinProtectedTidV2}=await import('./tid-v2-storage.js');
   const r=await finishJoinProtectedTidV2({...options,runtime,permitted:allowed});
   if(r.status==='synced'&&!options.review)return active(true);
   return result(r.status,r);
  }
  if(marker?.phase==='active')return active();
  const state=await runtime.request('account-sync/v2/status');guard();
  if(state.mode==='v2'){
   if(!db.isEncryptedStorage()||!db.encryptedStorageAllowed())return result('setup',{reason:'protected-storage'});
   const {joinBlankProtectedTidV2,joinKnownProtectedTidV2,adoptProtectedTidV2}=await import('./tid-v2-storage.js');
   if(options.review)return result('setup',{reason:'v2-join-review'});
   if(marker?.phase==='prepared'){await adoptProtectedTidV2({runtime,permitted:allowed});guard();return active(true);}
   if(!marker){
    let r=await joinBlankProtectedTidV2({...options,runtime,permitted:allowed});
    if(r.reason==='v2-join-review')r=await joinKnownProtectedTidV2({runtime,permitted:allowed});
    if(r.status==='synced')return active(true);
    return result(r.status,r);
   }
  }
 }
 return engine(options);
}
export const tidSyncStatus=()=>structuredClone(report);
function update(value){report=value;globalThis.window?.dispatchEvent(new Event('teachapp:tid-sync-status'));return tidSyncStatus();}
export async function reviewTidSync({runtime=accountRuntime(),permitted=()=>true,resolution=null}={}){
 if(report.phase==='running')throw Error('Дождитесь завершения синхронизации');
 return configuredEngine({runtime,initialize:true,permitted,review:true,resolution});
}
export async function runTidSync({runtime=accountRuntime(),initialize=false,autoEnroll=true,permitted=()=>true,resolution=null}={}){
 if(report.phase==='running')return tidSyncStatus();
 if(globalThis.navigator?.onLine===false)return update({phase:'offline',areas:[],at:null});
 if(!permitted())return update({phase:'interrupted',areas:[],at:null});
 update({phase:'running',areas:[],at:null});
 const epoch=reportEpoch;let row;
 try{row=await configuredEngine({runtime,initialize,autoEnroll,permitted,resolution});}
 catch(error){
  if(epoch!==reportEpoch)return tidSyncStatus();
  if(!permitted())return update({phase:'interrupted',areas:[],at:null});
  const code=error?.status;
  const reason=code===404?'disabled':code===401?'sign-in':code===413?'packet-too-large':code===409?'revision':code===429?'rate-limit':'check';
  const retryable=code===429||[502,503,504].includes(code);
  row=result('error',{reason,...(retryable?{retryable:true,retryAfter:code===429?error.retryAfter:null}:{})});
 }
 if(epoch!==reportEpoch)return tidSyncStatus();
 return update({phase:'finished',areas:[row],at:new Date().toISOString()});
}
// Two foreground quick follow-ups at most. Larger outages fall back to
// the normal interval; no retries of unclassified, permission or review errors.
export function protectedTidRetryDelay(report,attempt=0,random=Math.random){
 const row=report?.phase==='finished'?report.areas?.[0]:null;
 if(!row||!Number.isInteger(attempt)||attempt<0||attempt>1)return null;
 const later=row.status==='synced'&&row.pendingLocal===true;
 const stale=row.status==='retry'&&['remote-changed','local-changed'].includes(row.reason);
 const temporary=row.status==='error'&&row.retryable===true;
 if(!later&&!stale&&!temporary)return null;
 const base=(temporary?[5000,15000]:[1000,3000])[attempt];
 const retryAfter=Number.isInteger(row.retryAfter)&&row.retryAfter>=1&&row.retryAfter<=60?row.retryAfter*1000:0;
 return Math.max(base,retryAfter)+Math.floor(Math.max(0,Math.min(1,random()))*500);
}
export function clearTidSyncReport(){reportEpoch++;return update({phase:'idle',areas:[],at:null});}
// Only a completed first-enrollment block can offer explicit first-merge review.
export const tidNeedsFirstReview=status=>status?.phase==='finished'&&status.areas?.some(row=>row.status==='setup'&&row.reason==='first-sync')===true;
export function tidSyncLabel(status=tidSyncStatus()){
 if(status.phase==='running')return 'Синхронизация…';
 if(status.phase==='offline')return 'Нет сети · данные сохранены';
 const row=status.areas[0];
 if(!row)return 'Синхронизация через TID';
 if(row.pendingLocal===true)return 'Есть изменения на устройстве · ждут отправки';
 if(row.status==='synced')return 'Синхронизировано · '+new Date(row.successfulAt).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});
 if(row.reason==='open-grade')return 'Спорная оценка сохранена. Откройте сверку, чтобы выбрать версию.';
 if(row.reason==='open-grade-changed')return 'После начала сверки оценка или её история изменилась. Ничего не заменено.';
 if(row.reason==='open-grade-rollback')return 'Откат остановлен: осталась открытая сверка оценки.';
 if(row.reason==='linked-school-records')return 'Ученик или урок изменён на одном устройстве, а связанная оценка, участие или ограничение — на другом. Обмен не заменил ни одну версию.';
 if(row.status==='conflict')return 'Данные на устройствах различаются · конфликтов: '+row.conflicts+'. Ничего не заменено.';
 const labels={'rate-limit':'Облако ограничило частоту запросов. Изменения сохранены на устройстве.','local-changed':'Есть изменения на устройстве · ждут отправки','remote-changed':'Другое устройство отправило изменения. Повторим сверку.','protected-storage':'Для облачных данных требуется открытое защищённое хранилище.','v2-join-review':'Подготовьте устройство и проверьте объединение данных TID 8.2.','v2-rollback-review':'Подтвердите сверку при возврате на 8.1.','pending-ack':'Сначала выполните синхронизацию для проверки ожидающего подтверждения.','outbox-pending':'Подтверждение ожидает проверки. Локальные данные сохранены.','v2-pending':'Подготовлен переход на TID 8.2. Старый обмен остановлен.','first-sync':'Подтвердите первое объединение данных.','sign-in':'Войдите в TID.','different-account':'Устройство связано с другим аккаунтом. Данные сохранены.','legacy-migration':'Сначала завершите прежний экспериментальный перенос.','active-match':'Обмен после завершения активного матча.','deletion':'Есть удаления, требующие отдельного согласования.','changed':'Данные изменились после проверки. Проверьте ещё раз.','ledger-full':'Журнал заполнен. Правки сохранены локально. Создайте независимую копию и сократите журнал в TeachApp ID.','epoch-rotation-required':'Требуется смена ключа журнала. Правки сохранены. Создайте независимую копию и сократите журнал в TeachApp ID.','receipt-limit':'Достигнут общий предел квитанций. Правки сохранены. Нужен согласованный возврат на 8.1.','packet-too-large':'Данные превышают лимит сервера.','disabled':'Облачная синхронизация TID пока не активирована.','revision':'Другое устройство изменило данные. Повторим сверку.','check':'Не удалось завершить обмен. Данные сохранены.'};
 return labels[row.reason]||'Требуется проверка синхронизации.';
}
