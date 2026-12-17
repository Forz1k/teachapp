/* 8.2.5 LAB, no real cloud/DB integration. Restore is an additive local edit,
 * not a rollback of remote revision. Existing entries are never overwritten. */
import {SCHEMA} from './db.js';
import {gradeState,lessonHistoryKey} from './grade-history.js';
import {syncValuesEqual as same} from './sync.js';
import {checkedTidProjection,tidDataDigest} from './tid-v2-delta.js';
import {recoverTidLedger} from './tid-v2-recovery.js';
import {sealTidBackup,openTidBackup,TID_BACKUP_LIMITS as L} from './tid-v2-backup-wire.js';
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const rid=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const exact=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const randomId=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
export async function verifyTidBackup(row,{binding,key}){
 check(exact(row,['id','revision','createdAt','bytes','packet'])&&rid(row.id)&&Number.isSafeInteger(row.revision)&&row.revision>0&&row.packet?.requestId===row.id&&row.packet.expectedRevision+1===row.revision,'invalid copy metadata');
 const value=await openTidBackup(row.packet,key,binding);
 check(exact(value,['format','binding','revision','digest','data'])&&value.format===1&&value.binding===binding&&value.revision===row.revision&&hash(value.digest),'invalid backup context');
 const data=checkedTidProjection(value.data);
 check(await tidDataDigest(data)===value.digest,'backup digest mismatch');
 return {id:row.id,binding,revision:row.revision,digest:value.digest,data};
}
export async function createTidBackupLab({binding,key,transport,ledger,checkpoint=null,now=Date.now(),manual=false,permitted=()=>true,requestId=randomId}){
 const guard=()=>check(permitted(),'backup interrupted');guard();
 const listed=await transport.list();guard();check(listed?.status===200&&listed.body?.binding===binding&&Array.isArray(listed.body.copies),'backup list denied');
 const newest=listed.body.copies[0];
 if(newest&&!manual&&now-newest.createdAt<L.interval)return {status:'not-due'};
 // A protected local checkpoint still has to authenticate its retained
 // entry and the final head. It saves refetching old encrypted packets,
 // not validating the prefix against the server's committed digest.
 const current=await recoverTidLedger({...ledger,binding,key,checkpoint,incremental:checkpoint!==null});guard();
 if(!current.revision)return {status:'empty'};
 if(newest?.revision===current.revision){
  const existing=await transport.copy(newest.id);guard();check(existing.status===200,'backup read denied');
  const verified=await verifyTidBackup(existing.body,{binding,key});
  check(verified.digest===current.digest,'existing backup differs');
  return {status:'verified',id:verified.id,revision:verified.revision};
 }
 const value={format:1,binding,revision:current.revision,digest:current.digest,data:current.data};
 const packet=await sealTidBackup(value,key,{binding,requestId:requestId(),revision:current.revision});guard();
 const ack=await transport.put(packet);guard();
 if(![200,201].includes(ack?.status))return {status:'retry',reason:ack?.body?.error??'backup-write'};
 check(ack.body.id===packet.requestId&&ack.body.revision===current.revision,'invalid backup acknowledgement');
 const read=await transport.copy(packet.requestId);guard();
 check(read?.status===200&&same(read.body.packet,packet),'backup readback mismatch');
 const verified=await verifyTidBackup(read.body,{binding,key});guard();check(verified.digest===current.digest,'backup readback digest mismatch');
 return {status:'verified',id:verified.id,revision:verified.revision};
}
const allowed=new Set(Object.keys(SCHEMA).filter(n=>!['meta','coachLive'].includes(n)));
async function restorePlan(row,copy,selection){
 check(row.binding===copy.binding&&!row.pending&&row.checkpoint&&row.checkpoint.revision>=copy.revision,'sync or resolve outbox before restore');
 check(await tidDataDigest(copy.data)===copy.digest,'invalid verified copy');
 const data=checkedTidProjection(row.local);
 check(Array.isArray(selection)&&selection.length>0&&selection.length<=1000,'invalid restore selection');
 const seen=new Set(),planned=new Set(),added=[],skipped=[],conflicts=[];
 const indexes=Object.fromEntries(Object.keys(data).map(store=>[store,new Map(data[store].map(row=>[row.id,row]))]));
 const sourceIndexes=Object.fromEntries(Object.keys(copy.data).map(store=>[store,new Map(copy.data[store].map(row=>[row.id,row]))]));
 function add(store,source,{dependency=false,compatible=same}={}){
  const id=source.id,k=JSON.stringify([store,id]);if(planned.has(k))return;
  const existing=indexes[store].get(id);
  if(existing){if(!compatible(existing,source))conflicts.push({store,id});else if(!dependency)skipped.push({store,id});return;}
  check(added.length<1000,'Слишком много связанных записей. Восстановите их меньшими группами.');
  planned.add(k);indexes[store].set(id,source);data[store].push(structuredClone(source));added.push({store,id});
 }
 function bringLessonContext(mark){
  const pupil=sourceIndexes.students.get(mark.studentId),lesson=sourceIndexes.lessons.get(mark.lessonId);
  const contextualClass=sourceIndexes.classes.get(pupil?.classId);
  check(pupil&&lesson&&contextualClass&&pupil.classId===lesson.classId,'invalid lesson context in copy');
  // Do not change existing rows to old names/content. A moved pupil or a
  // different lesson in the same slot requires a separate explicit review.
  add('classes',contextualClass,{dependency:true,compatible:(live,old)=>live.gradeLevel===old.gradeLevel});
  add('students',pupil,{dependency:true,compatible:(live,old)=>live.classId===old.classId&&(live.lineageId??live.id)===(old.lineageId??old.id)});
  add('lessons',lesson,{dependency:true,compatible:(live,old)=>live.classId===old.classId&&live.date===old.date&&(live.slot??null)===(old.slot??null)});
  const id=lessonHistoryKey(mark.studentId,mark.lessonId),history=sourceIndexes.workRecords.get(id),current=indexes.workRecords.get(id);
  // A stale archive must not reattach an old grade to a newer history head.
  if(history){
   if(!same(history.events.at(-1)?.after,gradeState(mark)))conflicts.push({store:'workRecords',id});
   else add('workRecords',history,{dependency:true});
  }else if(current&&!same(current.events.at(-1)?.after,gradeState(mark)))conflicts.push({store:'workRecords',id});
 }

 for(const item of selection){
  check(exact(item,['store','id'])&&allowed.has(item.store)&&typeof item.id==='string'&&item.id.length>0,'invalid restore item');
  const {store,id}=item,k=JSON.stringify([store,id]);check(!seen.has(k),'duplicate restore item');seen.add(k);
  const source=sourceIndexes[store].get(id);check(source,'record not in copy');
  const existing=indexes[store].get(id);
  // Only ordinary missing numerical grades. Participation, assessments with
  // extra evidence and other entity graphs keep their existing restore rules.
  if(store==='marks'&&!existing&&['1','2','3','4','5'].includes(source.value)&&!source.flag&&source.source==='manual'&&
     Object.keys(source).every(k=>['id','studentId','lessonId','value','flag','weight','source'].includes(k))){
   const duplicate=data.marks.find(r=>r.studentId===source.studentId&&r.lessonId===source.lessonId);
   if(duplicate){conflicts.push({store,id:duplicate.id});continue;}
   bringLessonContext(source);
  }
  add(store,source);
 }
 if(conflicts.length)return {status:'conflict',conflicts,added:[],skipped};
 const next=checkedTidProjection(data);
 const digest=await tidDataDigest(next);
 const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([row.binding,row.generation,row.checkpoint.revision,copy.id,copy.revision,copy.digest,selection,digest])))),x=>x.toString(16).padStart(2,'0')).join('');
 return {status:'review',fingerprint,added,skipped,next};
}
export async function restoreTidRecordsLab({store,transport,binding,key,copyId,selection,confirm=null,permitted=()=>true}){
 check(rid(copyId)&&permitted(),'restore interrupted');
 const row=await store.read(),read=await transport.copy(copyId);
 check(permitted()&&row?.binding===binding&&read?.status===200&&read.body?.id===copyId,'restore denied');
 const copy=await verifyTidBackup(read.body,{binding,key}),plan=await restorePlan(row,copy,selection);
 if(plan.status!=='review')return plan;
 const {next,...preview}=plan;
 if(confirm===null)return preview;
 if(confirm!==plan.fingerprint)return {status:'review',reason:'changed'};
 if(!plan.added.length)return {status:'restored',added:0};
 check(permitted(),'restore interrupted');
 return await store.compareAndSwap(row.generation,{...row,local:next},permitted)?{status:'restored',added:plan.added.length}:{status:'retry',reason:'local-changed'};
}
