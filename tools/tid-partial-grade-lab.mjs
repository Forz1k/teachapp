/* Synthetic proof only. Excluded from the static package and PWA. */
import {mergeTidData} from '../js/tid-sync.js';
import {syncValuesEqual as same} from '../js/sync.js';
import {buildTidDelta,checkedTidProjection,tidDataDigest} from '../js/tid-v2-delta.js';
import {gradeState,lessonHistoryKey} from '../js/grade-history.js';
import {reviewTidV2Merge} from '../js/tid-v2-client.js';

// Pure, closed proof of a conservative partition. Never enqueue its packet
// without a durable open-dispute fence. The authenticated baseline stays cloud.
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
 // First lab scope: only another class, no structural deletion, no related
 // journal/attendance/consent records and no settings in this packet.
 if(!delta.ops.length||delta.ops.some(op=>op.store!=='classes'||op.id===pupil.classId||op.value===null))return null;
 const fence=Object.freeze({markId:mark.id,historyId:key,baseDigest:await tidDataDigest(base),
  localSnapshotDigest:await tidDataDigest(checkedTidProjection({...source,marks:local.marks,workRecords:local.workRecords})),
  cloudDigest:delta.baseHash});
 return {delta,source,fence};
}
