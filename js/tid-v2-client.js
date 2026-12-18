/* 8.2.4 LAB client. Transport and isolated durable store injected.
 * No production API or DB, no background guarantee, no account key persisted.
 */
import {SCHEMA} from './db.js';
import {defaultSettings} from './model.js';
import {gradeState,lessonHistoryKey} from './grade-history.js';
import {projectTidData,mergeTidData} from './tid-sync.js';
import {syncValuesEqual as same} from './sync.js';
import {checkedTidProjection,tidDataDigest,buildTidDelta,applyTidDelta} from './tid-v2-delta.js';
import {makeTidAnchor,recoverTidLedger} from './tid-v2-recovery.js';
import {sealTidLedgerPacket,openTidLedgerPacket,normalizeTidLedgerPacket,TID_LEDGER_LIMITS,tidEpochBoundary} from './tid-v2-wire.js';
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const blank=()=>projectTidData(Object.fromEntries(Object.keys(SCHEMA).map(n=>[n,n==='meta'?[defaultSettings()]:[]])));
const randomId=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
const result=(status,extra={})=>({status,...extra});
const removed=(before,after)=>Object.keys(before).filter(n=>n!=='meta').reduce((count,n)=>{const ids=new Set(after[n].map(r=>r.id));return count+before[n].filter(r=>!ids.has(r.id)).length;},0);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
async function fingerprint(row,remote,phase){
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([phase,row.binding,row.generation,remote.revision,remote.digest,await tidDataDigest(row.local),row.pending?.packet.requestId??null])))),x=>x.toString(16).padStart(2,'0')).join('');
}
// A lesson grade and its history are edited by the same journal transaction.
// Do not let a conflict review make its newest history event describe the
// other device's grade. This guard does not pick or merge branches itself.
function verifyLinkedGradeChoices(details,choices){
 const histories=new Map(details.filter(d=>d.store==='workRecords'&&[d.base,d.local,d.remote].filter(Boolean).every(row=>row.kind==='gradeHistory'&&row.scope==='lesson')).map(d=>[d.id,d]));
 for(const detail of details){
  if(detail.store!=='marks')continue;
  const rows=[detail.base,detail.local,detail.remote].filter(Boolean);
  const related=new Set(rows.map(row=>lessonHistoryKey(row.studentId,row.lessonId)));
  for(const id of related){
   const history=histories.get(id);
   if(history&&Object.hasOwn(choices,detail.key)&&Object.hasOwn(choices,history.key))
    check(choices[detail.key]===choices[history.key],'Выберите одну версию для оценки и её истории');
  }
 }
}
export function reviewTidV2Merge({base,local,remote,resolution,review,fp,previousApproval=false,postAck=false,capture=false}){
 if(resolution&&resolution.fingerprint!==fp)return {stop:result('review',{reason:'changed'})};
 const policy={mergeIndependentClassFields:true,reportLinkedSchoolConflicts:true};
 const first=mergeTidData(base,local,remote,{},policy);
 const choices=resolution?.choices??{};
 check(choices&&typeof choices==='object'&&!Array.isArray(choices)&&Object.values(choices).every(x=>x==='local'||x==='remote'),'invalid conflict choices');
 const keys=new Set(first.details?.map(x=>x.key)??[]);
 check(Object.keys(choices).every(k=>keys.has(k)),'unknown conflict choice');
 verifyLinkedGradeChoices(first.details??[],choices);
 const merged=first.conflicts?mergeTidData(base,local,remote,choices,policy):first;
 if(merged.linkedSchoolConflict)return {stop:result('review',{reason:'linked-school-records'})};
 if(merged.conflicts)return {stop:result('conflict',{conflicts:merged.conflicts,...(review?{details:merged.details,fingerprint:fp}:{})}),...(capture?{captureDetails:merged.details}:{})};
 const next=checkedTidProjection(merged.data);
 // Accepted cloud deletions can follow the checkpoint. New deletions of
 // remote rows or a conflicting local row require explicit review.
 const deletes=Math.max(removed(remote,next),removed(local,next));
 const newDelete=(!postAck&&removed(remote,next)>0)||removed(local,next)>0&&(!previousApproval||first.conflicts>0);
 if(review)return {stop:result('review-ready',{fingerprint:fp,deletes})};
 if(newDelete&&resolution?.allowDeletes!==true)return {stop:result('review',{reason:'deletion',deletes})};
 return {next,...(capture?{captureDetails:first.details??[]}:{})};
}
async function gradeConflictEvidence({local,cloud,checkpoint,cloudRevision,details,binding}){
 if(!checkpoint)return [];
 const base=checkpoint.data;
 const source=[base,local,cloud],histories=source.map(d=>new Map(d.workRecords.map(r=>[r.id,r])));
 const entries=[];
 for(const detail of details){
  if(detail.store!=='marks')continue;
  const rows=[detail.base,detail.local,detail.remote],mark=rows[0];
  if(!mark||!rows.every(r=>r&&r.studentId===mark.studentId&&r.lessonId===mark.lessonId&&['1','2','3','4','5'].includes(r.value))||rows[1].value===rows[2].value)continue;
  const {studentId,lessonId}=mark,historyKey=lessonHistoryKey(studentId,lessonId);
  const versions=rows.map((r,i)=>({grade:gradeState(r),history:histories[i].get(historyKey)??null}));
  // A later unrelated revision must not create another copy of this dispute.
  const id=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([binding,studentId,lessonId,versions])))),b=>b.toString(16).padStart(2,'0')).join('');
  entries.push({id,studentId,lessonId,baseRevision:checkpoint.revision,cloudRevision,base:versions[0],local:versions[1],cloud:versions[2]});
 }
 return entries;
}
// Safe subset for a held grade: another class or an ordinary
// grade of a different pupil/lesson/class, with an append-only history event.
// Use the same rule for planning and for reopening a sealed outbox packet.
function independentGradeBatch({common,source,base,target,ops,dispute}){
 const child=base.students.find(x=>x.id===dispute.studentId),lesson=base.lessons.find(x=>x.id===dispute.lessonId);
 if(!ops.length||!child?.classId||lesson?.classId!==child.classId)return false;
 const tables=[common,source,base,target];
 const classes=new Set(ops.filter(x=>x.store==='classes').map(x=>x.id)),pairs=new Set();
 const historyOps=new Map(ops.filter(x=>x.store==='workRecords').map(x=>[x.id,x]));
 for(const op of ops){
  if(op.value===null||!['classes','marks','workRecords'].includes(op.store))return false;
  if(op.store==='classes'&&op.id===child.classId)return false;
  if(op.store!=='marks')continue;
  const old=base.marks.find(r=>r.id===op.id),next=op.value;
  const ordinary=r=>r&&['1','2','3','4','5'].includes(r.value)&&r.source==='manual'&&!r.flag&&
   Object.keys(r).every(k=>['id','studentId','lessonId','value','flag','weight','source'].includes(k));
  if(!ordinary(next)||old&&(!ordinary(old)||old.value===next.value))return false;
  const withoutValue=({value:_,...r})=>r;
  if(old&&!same(withoutValue(old),withoutValue(next)))return false;
  const {studentId,lessonId}=next;
  if(!old&&base.marks.some(r=>r.studentId===studentId&&r.lessonId===lessonId))return false;
  const pupil=base.students.find(r=>r.id===studentId),l=base.lessons.find(r=>r.id===lessonId);
  const c=base.classes.find(r=>r.id===pupil?.classId);
  if(!c||l?.classId!==c.id||studentId===dispute.studentId||lessonId===dispute.lessonId||c.id===child.classId||classes.has(c.id))return false;
  const relevant=r=>r.studentId===studentId&&r.lessonId===lessonId;
  if(tables.some(d=>!same(d.students.find(r=>r.id===studentId),pupil)||!same(d.lessons.find(r=>r.id===lessonId),l)||!same(d.classes.find(r=>r.id===c.id),c)||
   d.participation.some(relevant)||d.normResults.some(relevant)||
   d.activityRestrictions.some(r=>r.studentId===studentId)||d.exemptions.some(r=>r.studentId===studentId)))return false;
  const id=lessonHistoryKey(studentId,lessonId),history=historyOps.get(id)?.value,prior=base.workRecords.find(r=>r.id===id);
  if(!history||pairs.has(id)||history.kind!=='gradeHistory'||history.scope!=='lesson'||history.studentId!==studentId||history.lessonId!==lessonId)return false;
  const event=history.events.at(-1),historyBody=({events:_,...r})=>r;
  if(!event||event.source!=='manual'||Object.hasOwn(event,'undoOf')||!same(event.before,gradeState(old))||!same(event.after,gradeState(next))||
   !same(history.events.slice(0,-1),prior?.events??[])||prior&&!same(historyBody(prior),historyBody(history))||
   !same(common.marks.find(r=>r.id===op.id),old)||!same(common.workRecords.find(r=>r.id===id),prior)||
   !same(source.marks.find(r=>r.id===op.id),next)||!same(source.workRecords.find(r=>r.id===id),history))return false;
  pairs.add(id);
 }
 return pairs.size===historyOps.size;
}
// Plan only verified independent edits. A caller must already hold an
// authenticated durable fence before staging. The baseline stays cloud.
export async function planTidPartialLessonGrade({base,local,cloud,binding,revision}){
 const policy={mergeIndependentClassFields:true};
 const first=mergeTidData(base,local,cloud,{},policy),details=first.details??[];
 const marks=details.filter(d=>d.store==='marks');
 if(marks.length!==1||details.length!==2)return null;
 const mark=marks[0],branches=[mark.base,mark.local,mark.remote];
 if(branches.some(r=>!r||!['1','2','3','4','5'].includes(r.value)||r.flag||r.osv||r.baseMark||r.participationId||
   Object.keys(r).some(k=>!['id','studentId','lessonId','value','flag','weight','extraGrades','uniform','source'].includes(k))||
   r.source&&r.source!=='manual'))return null;
 const {studentId,lessonId}=branches[0];
 if(branches.some(r=>r.id!==mark.id||r.studentId!==studentId||r.lessonId!==lessonId))return null;
 const key=lessonHistoryKey(studentId,lessonId);
 const history=details.find(d=>d.store==='workRecords'&&d.id===key);
 if(!history||!history.local||!history.remote||!same(history.local.events.at(-1)?.after,gradeState(mark.local))||!same(history.remote.events.at(-1)?.after,gradeState(mark.remote)))return null;
 const pupil=base.students.find(r=>r.id===studentId),lesson=base.lessons.find(r=>r.id===lessonId);
 if(!pupil||!lesson||!pupil.classId||lesson.classId!==pupil.classId)return null;
 for(const side of [local,cloud]){
  if(!same(side.students.find(r=>r.id===studentId),pupil)||!same(side.lessons.find(r=>r.id===lessonId),lesson)||
   !same(side.classes.find(r=>r.id===pupil.classId),base.classes.find(r=>r.id===pupil.classId)))return null;
 }
 const source=checkedTidProjection({...local,marks:local.marks.map(r=>r.id===mark.id?mark.remote:r),
  workRecords:local.workRecords.map(r=>r.id===key?history.remote:r)});
 const merged=reviewTidV2Merge({base,local:source,remote:cloud,previousApproval:true});
 if(merged.stop)return null;
 const delta=await buildTidDelta(cloud,merged.next,{binding,baseRevision:revision});
 if(!independentGradeBatch({common:base,source,base:cloud,target:merged.next,ops:delta.ops,dispute:{studentId,lessonId}}))return null;
 const fence=Object.freeze({markId:mark.id,historyId:key,baseDigest:await tidDataDigest(base),
  localSnapshotDigest:await tidDataDigest(checkedTidProjection({...source,marks:local.marks,workRecords:local.workRecords})),
  cloudDigest:delta.baseHash});
 return {delta,source,fence};
}

async function validateCheckpoint(cp,binding){
 if(cp===null)return;
 check(exact(cp,['binding','revision','data','digest'])&&cp.binding===binding&&rev(cp.revision)&&cp.revision>0&&hash(cp.digest)&&await tidDataDigest(cp.data)===cp.digest,'invalid checkpoint');
}
async function pendingTarget(p,key,binding){
 check(exact(p,['packet','source','base','targetDigest','acked',...(p&&Object.hasOwn(p,'openGradeResolution')?['openGradeResolution']:[]),...(p&&Object.hasOwn(p,'openGradeBatch')?['openGradeBatch']:[])])&&(!Object.hasOwn(p,'openGradeResolution')||hash(p.openGradeResolution))&&(!Object.hasOwn(p,'openGradeBatch')||hash(p.openGradeBatch)&&!Object.hasOwn(p,'openGradeResolution'))&&normalizeTidLedgerPacket(p.packet,binding)&&['anchor','delta'].includes(p.packet.kind)&&hash(p.targetDigest)&&typeof p.acked==='boolean','invalid outbox');
 const source=checkedTidProjection(p.source),base=checkedTidProjection(p.base),packet=p.packet;
 const value=await openTidLedgerPacket(packet,key,binding);
 let data;
 if(packet.kind==='anchor'){
  check(packet.expectedRevision===0&&same(base,blank()),'invalid first outbox');
  data=checkedTidProjection(value.data);
  check(same(value,await makeTidAnchor(data,{binding,revision:1})),'invalid outbox anchor');
 }else{
  check(packet.expectedRevision>0,'invalid delta outbox');
  data=await applyTidDelta(base,value,{binding,revision:packet.expectedRevision,allowDeletes:true});
 }
 check(await tidDataDigest(data)===p.targetDigest,'outbox digest mismatch');
 return {source,data,value};
}
function gradeBranch(data,{studentId,lessonId}){
 return {grade:gradeState(data.marks.find(r=>r.studentId===studentId&&r.lessonId===lessonId)),
  history:data.workRecords.find(r=>r.id===lessonHistoryKey(studentId,lessonId))??null};
}
// Receive only audited independent changes while the cloud side of the
// held grade is unchanged. The merge overlay is local-only, not a ledger head.
async function receiveIndependentWithOpenGrade({row,local,remote,binding}){
 const checkpoint=row.checkpoint,entry=row.openGrade?.entry,cloud=remote.data;
 if(!entry||!checkpoint||!cloud||remote.revision<=checkpoint.revision||
  !same(gradeBranch(checkpoint.data,entry),entry.cloud)||!same(gradeBranch(cloud,entry),entry.cloud))return null;
 const difference=await buildTidDelta(checkpoint.data,cloud,{binding,baseRevision:checkpoint.revision});
 if(!independentGradeBatch({common:checkpoint.data,source:cloud,base:checkpoint.data,target:cloud,ops:difference.ops,dispute:entry}))return null;
 const historyId=lessonHistoryKey(entry.studentId,entry.lessonId),isMark=r=>r.studentId===entry.studentId&&r.lessonId===entry.lessonId;
 const mark=local.marks.find(isMark),history=local.workRecords.find(r=>r.id===historyId);
 if(!mark||!history)return null;
 const overlay=data=>checkedTidProjection({...data,marks:[...data.marks.filter(r=>!isMark(r)),mark],workRecords:[...data.workRecords.filter(r=>r.id!==historyId),history]});
 return reviewTidV2Merge({base:overlay(checkpoint.data),local,remote:overlay(cloud),previousApproval:true}).next??null;
}
function openGradeBase(base,{baseMark,entry}){
 const historyId=lessonHistoryKey(entry.studentId,entry.lessonId);
 const marks=base.marks.filter(r=>r.id!==baseMark.id);marks.push(baseMark);
 const workRecords=base.workRecords.filter(r=>r.id!==historyId);
 if(entry.base.history)workRecords.push(entry.base.history);
 return checkedTidProjection({...base,marks,workRecords});
}
function fenceFromDetails(details,entries){
 if(details?.length!==2||entries.length!==1)return null;
 const mark=details.find(r=>r.store==='marks'),history=details.find(r=>r.store==='workRecords');
 const entry=entries[0],baseMark=mark?.base;
 if(!baseMark||history?.id!==lessonHistoryKey(entry.studentId,entry.lessonId)||
   [mark.base,mark.local,mark.remote].some(r=>!r||r.id!==mark.id||r.flag||r.source&&r.source!=='manual'||
    Object.keys(r).some(k=>!['id','studentId','lessonId','value','flag','weight','extraGrades','uniform','source'].includes(k))))return null;
 return {entryId:entry.id,baseMark};
}
export function createTidClientLab({store,transport,binding,key,permitted=()=>true,online=()=>true,requestId=randomId,receiptOnly=false,captureGradeConflicts=false,fenceGradeConflicts=false,partiallySyncGrades=false}){
 check(hash(binding)&&hash(key),'invalid client context');
 let busy=false;
 const guard=()=>check(permitted()&&online(),'sync interrupted');
 const save=async(row,next)=>{guard();return store.compareAndSwap(row.generation,next,()=>permitted()&&online());};
 const stale=()=>result('retry',{reason:'local-changed'});
 const recover=checkpoint=>recoverTidLedger({binding,key,checkpoint,incremental:true,getHead:async()=>{guard();const r=await transport.head();guard();check(r?.status===200,'head denied');return r.body;},getEntry:async r=>{guard();const x=await transport.entry(r);guard();return x;}});
 async function finishPending(row,{review,resolution}){
  const p=row.pending,openId=row.openGrade?.entryId??null,partial=Object.hasOwn(p,'openGradeBatch');
  check((p.openGradeBatch??p.openGradeResolution??null)===openId,'Очередь не привязана к спору');
  if(partial&&!fenceGradeConflicts)return result('review',{reason:'open-grade'});
  const {source,data,value}=await pendingTarget(p,key,binding);
  if(partial){
   const evidence=row.openGrade.entry;
   check(p.packet.kind==='delta'&&independentGradeBatch({common:row.checkpoint.data,source,base:p.base,target:data,ops:value.ops,dispute:evidence})&&
    same(gradeBranch(p.base,evidence),evidence.cloud)&&same(gradeBranch(source,evidence),evidence.cloud)&&same(gradeBranch(data,evidence),evidence.cloud),'Пакет затрагивает спорную оценку или связанную запись');
  }
  const cp={binding,revision:p.packet.expectedRevision+1,digest:p.targetDigest,data};
  check(!row.checkpoint||cp.revision>row.checkpoint.revision,'outbox stale');
  if(row.checkpoint&&row.checkpoint.revision===p.packet.expectedRevision)check(await tidDataDigest(p.base)===row.checkpoint.digest,'outbox base mismatch');
  if(!p.acked||receiptOnly){
   if(!p.acked&&review)return result('review',{reason:'pending-ack'});
   if(!p.acked&&resolution)return result('review',{reason:'changed'});
   // In rollback mode this transport is a read-only receipt lookup, never PUT.
   guard();const ack=await (receiptOnly?transport.receipt(p.packet):transport.append(p.packet));guard();
   if(ack?.status===409&&ack.body?.error==='revision'){
    check(!p.acked,'acknowledged receipt missing');
    // Exact request not committed (server checks receipts before CAS).
    return await save(row,{...row,pending:null})?result('retry',{reason:'remote-changed'}):stale();
   }
   // Server checks exact receipts and CAS before its capacity fence. A known
   // denial proves the packet did not commit and cannot commit after compact
   // advances the head. Preserve local edits; ambiguous failures stay staged.
   if(!receiptOnly&&ack?.status===507&&['ledger-full','epoch-rotation-required','receipt-limit'].includes(ack.body?.error)){
    check(!p.acked,'acknowledged receipt missing');
    return await save(row,{...row,pending:null})?result('capacity',{reason:ack.body.error}):stale();
   }
   if(![200,201].includes(ack?.status))return result('retry',{reason:'outbox-pending',code:ack?.status??null});
   check(exact(ack.body,['revision','headRevision','replayed'])&&ack.body.revision===cp.revision&&rev(ack.body.headRevision)&&ack.body.headRevision>=cp.revision&&ack.body.replayed===(ack.status===200),'invalid acknowledgement');
   if(receiptOnly)check(ack.status===200&&ack.body.replayed===true,'invalid rollback receipt');
   if(!p.acked){
    if(!await save(row,{...row,pending:{...p,acked:true}}))return stale();
    // Reload: an edit may have committed during acknowledgement.
    row=await store.read();guard();
    if(!row?.pending?.acked||!same(row.pending.packet,p.packet))return stale();
   }
  }
  const fp=await fingerprint(row,cp,'ack');
  const merged=reviewTidV2Merge({base:source,local:checkedTidProjection(row.local),remote:data,resolution,review,fp,previousApproval:true,postAck:true});
  if(merged.stop)return merged.stop;
  const settled=await save(row,{...row,local:merged.next,checkpoint:cp,pending:null,...(openId&&!partial?{closeOpenGrade:openId}:{})});
  if(!settled)return stale();
  if(partial)return result('conflict',{conflicts:1,reason:'open-grade',revision:cp.revision,pushed:true,changed:!same(row.local,merged.next)});
  return result('synced',{revision:cp.revision,pushed:true,changed:!same(row.local,merged.next),pendingLocal:!same(merged.next,data)});
 }
 return async function run({initialize=false,review=false,resolution=null}={}){
  if(busy)return result('busy');
  if(!online())return result('offline');
  if(!permitted())return result('interrupted');
  busy=true;
  try{
   guard();const row=await store.read();guard();
   check(row?.binding===binding&&rev(row.generation),'different account or invalid local state');
   const local=checkedTidProjection(row.local);
   await validateCheckpoint(row.checkpoint,binding);
   if(row.pending)return await finishPending(row,{review,resolution});
   if(receiptOnly)return stale(); // Never recover or create a packet after rollback.
   const remote=await recover(row.checkpoint);guard();
   const empty=blank(),cloud=remote.data??empty,open=row.openGrade;
   if(!row.checkpoint&&!same(local,empty)&&!same(local,cloud)&&!initialize)return result('setup',{reason:'first-sync'});
   const drift=open&&(!same(gradeBranch(local,open.entry),open.entry.local)||!same(gradeBranch(cloud,open.entry),open.entry.cloud));
   if(open&&!review&&!resolution&&(!partiallySyncGrades||!fenceGradeConflicts))return result('conflict',{conflicts:1,reason:'open-grade'});
   if(drift&&(!fenceGradeConflicts||!captureGradeConflicts||!review&&!resolution))return result('review',{reason:'open-grade-changed'});
   const checkpointBase=row.checkpoint?.data??empty,base=open?openGradeBase(checkpointBase,open):checkpointBase;
   let freshEvidence=null;
   if(drift){
    // Re-review only the same ordinary grade/history pair. Do not substitute
    // either changed branch or let a new unrelated conflict escape review.
    const current=mergeTidData(base,local,cloud,{},{mergeIndependentClassFields:true});
    const details=current.details??[];
    const entries=await gradeConflictEvidence({local,cloud,checkpoint:{data:base,revision:open.entry.baseRevision},cloudRevision:remote.revision,details,binding});
    const fence=fenceFromDetails(details,entries),latest=entries[0];
    const tailMatches=branch=>branch?.history&&same(branch.history.events.at(-1)?.after,branch.grade);
    if(!fence||!same(fence.baseMark,open.baseMark)||latest.studentId!==open.entry.studentId||latest.lessonId!==open.entry.lessonId||
     !same(latest.base,open.entry.base)||!tailMatches(latest.local)||!tailMatches(latest.cloud))return result('review',{reason:'open-grade-changed'});
    freshEvidence=entries;
   }
   if(open&&!review&&!resolution){
    const plan=await planTidPartialLessonGrade({base,local,cloud,binding,revision:remote.revision});
    if(!plan){
     const received=await receiveIndependentWithOpenGrade({row,local,remote,binding});
     if(!received)return result('conflict',{conflicts:1,reason:'open-grade'});
     return await save(row,{...row,local:received,checkpoint:remote})?result('conflict',{conflicts:1,reason:'open-grade',revision:remote.revision,pushed:false,changed:!same(local,received)}):stale();
    }
    if(remote.revision>=TID_LEDGER_LIMITS.receipts)return result('capacity',{reason:'receipt-limit'});
    if(tidEpochBoundary(remote.revision))return result('capacity',{reason:'epoch-rotation-required'});
    const packet=await sealTidLedgerPacket(plan.delta,key,{binding,requestId:requestId(),kind:'delta',expectedRevision:remote.revision});
    const pending={packet,source:plan.source,base:cloud,targetDigest:plan.delta.targetHash,acked:false,openGradeBatch:open.entryId};
    if(!await save(row,{...row,pending}))return stale();
    const staged=await store.read();guard();
    if(!same(staged?.pending?.packet,packet))return stale();
    return await finishPending(staged,{review:false,resolution:null});
   }
   const fp=await fingerprint(row,remote,open?'open-grade:'+open.entryId:'merge');
   const capture=captureGradeConflicts&&!open&&!review&&!!row.checkpoint;
   const merged=reviewTidV2Merge({base,local,remote:cloud,resolution,review,fp,previousApproval:!!row.checkpoint,capture});
   if(capture&&merged.captureDetails?.length&&(!merged.stop||merged.stop.status==='conflict')){
    const entries=await gradeConflictEvidence({local,cloud,checkpoint:row.checkpoint,cloudRevision:remote.revision,details:merged.captureDetails,binding});
    if(entries.length){
     const newOpen=fenceGradeConflicts&&!resolution&&merged.stop?fenceFromDetails(merged.captureDetails,entries):null;
     guard();if(!await store.captureGradeConflicts(row.generation,entries,()=>permitted()&&online(),newOpen))return stale();guard();
    }
   }
   if(merged.stop)return merged.stop;
   if(freshEvidence){
    check(resolution&&!review,'Требуется явная сверка изменившейся оценки');
    guard();if(!await store.captureGradeConflicts(row.generation,freshEvidence,()=>permitted()&&online(),null,open.entryId))return stale();guard();
   }
   const next=merged.next;
   if(same(next,cloud)){
    if(freshEvidence){
     const latest=await recover(remote);guard();
     if(latest.revision!==remote.revision||latest.digest!==remote.digest)return result('review',{reason:'changed'});
    }
    const cp=remote.revision?remote:null;
    if(!open&&same(row.local,next)&&same(row.checkpoint,cp))return result('synced',{revision:remote.revision,pushed:false,changed:false});
    return await save(row,{...row,local:next,checkpoint:cp,...(open?{closeOpenGrade:open.entryId}:{})})?result('synced',{revision:remote.revision,pushed:false,changed:!same(row.local,next)}):stale();
   }
   if(remote.revision>=TID_LEDGER_LIMITS.receipts)return result('capacity',{reason:'receipt-limit'});
   if(tidEpochBoundary(remote.revision))return result('capacity',{reason:'epoch-rotation-required'});
   const kind=remote.revision?'delta':'anchor',revision=remote.revision+1;
   const value=remote.revision?await buildTidDelta(cloud,next,{binding,baseRevision:remote.revision}):await makeTidAnchor(next,{binding,revision});
   const packet=await sealTidLedgerPacket(value,key,{binding,requestId:requestId(),kind,expectedRevision:remote.revision});
   const pending={packet,source:local,base:cloud,targetDigest:await tidDataDigest(next),acked:false,...(open?{openGradeResolution:open.entryId}:{})};
   if(!await save(row,{...row,pending}))return stale();
   const staged=await store.read();guard();
   if(!same(staged?.pending?.packet,packet))return stale();
   return await finishPending(staged,{review:false,resolution:null});
  }finally{busy=false;}
 };
}
// Foreground scheduling only; no guarantee once the PWA is closed.
export function createTidClientLabScheduler({run,events,clock,interval=60000,onResult=()=>{},onError=()=>{}}){
 check(typeof run==='function'&&Number.isSafeInteger(interval)&&interval>=1000,'invalid scheduler');
 let timer=null,active=false,running=false;
 const tick=async()=>{if(!active||running)return;running=true;try{const r=await run();if(active)onResult(r);}catch(e){if(active)onError(e);}finally{running=false;}};
 return {start(){if(active)return;active=true;events.addEventListener('online',tick);timer=clock.setInterval(tick,interval);void tick();},stop(){if(!active)return;active=false;events.removeEventListener('online',tick);clock.clearInterval(timer);timer=null;},syncNow:tick};
}
