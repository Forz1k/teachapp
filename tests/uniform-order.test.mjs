import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../js/store.js';
import * as M from '../js/model.js';
import * as db from '../js/db.js';
import {lessonHistoryKey} from '../js/grade-history.js';
import {buildSummary, buildFlat} from '../js/export.js';

test('Ф follows lesson order, corrects the sole remaining warning and preserves grades across reload and undo',async()=>{
  await db.clearAll();await S.load();
  await S.saveSettings({year:{from:'2026-09-01',to:'2027-08-31'}});
  const c=await S.addClass('7А'),p=await S.addStudent(c.id,'Тестовый ученик',1),q=await S.addStudent(c.id,'Другой ученик',2);
  const a=await S.addLesson(c.id,'2026-12-01'),b=await S.addLesson(c.id,'2026-12-03'),nextYear=await S.addLesson(c.id,'2027-09-12');
  const get=(l,s=p)=>S.state.marks.find(m=>m.studentId===s.id&&m.lessonId===l.id), flag=(l,s)=>get(l,s)?.uniform;
  const options={classId:c.id,from:a.date,to:b.date};
  const monthly=()=>M.computeMonthly({lessons:[a,b],marks:S.state.marks.filter(m=>m.studentId===p.id)});
  await S.setMark(p.id,b.id,{value:'5',weight:2});
  await S.setMark(p.id,b.id,{value:'4',gradeEdit:{action:'append'}});
  await S.setMark(p.id,b.id,{uniform:true});
  await S.setMark(p.id,nextYear.id,{uniform:true});
  await S.setMark(q.id,b.id,{uniform:true});
  await S.setMark(p.id,a.id,{uniform:true}); // backfill earlier lesson
  assert.deepEqual([flag(a),flag(b),flag(nextYear),flag(b,q)],['warning','penalty','warning','warning']);
  assert.equal(monthly().count,3);
  assert.deepEqual(buildSummary(options).rows[0].slice(2,5),['Ф','5, 4, 2 (Ф)','3,67']);
  const remove=await S.setMark(p.id,a.id,{uniform:false});
  assert.deepEqual([flag(a),flag(b)],[undefined,'warning']);
  assert.equal(monthly().raw,4.5);
  assert.deepEqual(buildFlat({...options,includeMonthly:false}).filter(r=>r[1]===p.fullName).map(r=>r.slice(3)),[['5',''],['4',''],['','Ф']]);
  assert.equal(get(b).weight,2);assert.deepEqual(get(b).extraGrades,['4']);
  const earlier=(await db.get('workRecords',lessonHistoryKey(p.id,a.id))).events.at(-1);
  const later=(await db.get('workRecords',lessonHistoryKey(p.id,b.id))).events.at(-1);
  assert.equal(later.source,'uniform');
  await assert.rejects(S.undoGradeHistory(p.id,b.id,later.id,true),/последовательност/);
  await S.load();
  assert.equal(flag(b),'warning');
  await S.undoGradeHistory(p.id,a.id,earlier.id,true);
  assert.deepEqual([flag(a),flag(b)],['warning','penalty']);
  const f=await S.setMark(p.id,a.id,{uniform:false});
  assert.equal(flag(b),'warning');await f.undo();assert.equal(flag(b),'penalty');
  const copy=await S.makeBackup();await S.restoreBackup(copy);
  assert.deepEqual([flag(a),flag(b)],['warning','penalty']);
});

test('Moving and deleting a lesson reclassifies only existing Ф for the affected pupils',async()=>{
  await db.clearAll();await S.load();
  await S.saveSettings({year:{from:'2026-09-01',to:'2027-08-31'}});
  const c=await S.addClass('7А'),p=await S.addStudent(c.id,'Тестовый ученик',1),q=await S.addStudent(c.id,'Другой ученик',2);
  const a=await S.addLesson(c.id,'2026-12-01',null,'',{slot:2}),b=await S.addLesson(c.id,'2026-12-01',null,'',{slot:3});
  const get=(l,s=p)=>S.state.marks.find(m=>m.studentId===s.id&&m.lessonId===l.id), state=(l,s)=>get(l,s)?.uniform;
  await S.setMark(p.id,a.id,{uniform:true});
  await S.setMark(p.id,b.id,{uniform:true});
  await S.setMark(q.id,b.id,{uniform:true});
  assert.deepEqual([state(a),state(b),state(b,q)],['warning','penalty','warning']);
  await S.updateLesson(a.id,{slot:4});
  assert.deepEqual([state(a),state(b),state(b,q)],['penalty','warning','warning']);
  await S.deleteLesson(b.id);
  assert.deepEqual([state(a),state(b),state(b,q)],['warning',undefined,undefined]);
  assert.equal((await db.get('workRecords',lessonHistoryKey(p.id,a.id))).events.at(-1).source,'uniform');
});

test('Loading old data does not silently regrade; confirmed recalculation repairs an old orphaned penalty',async()=>{
  await db.clearAll();await S.load();
  await S.saveSettings({year:{from:'2026-09-01',to:'2027-08-31'}});
  const c=await S.addClass('7А'),p=await S.addStudent(c.id,'Тестовый ученик',1),l=await S.addLesson(c.id,'2026-12-03');
  const {mark}=await S.setMark(p.id,l.id,{value:'5',weight:2});
  await db.put('marks',{...mark,uniform:'penalty'});
  await S.load();assert.equal(S.state.marks[0].uniform,'penalty');
  const corrected=(await S.setMark(p.id,l.id,{recheckUniform:true})).mark;
  assert.equal(corrected.uniform,'warning');assert.equal(corrected.value,'5');assert.equal(corrected.weight,2);
  assert.equal((await db.get('workRecords',lessonHistoryKey(p.id,l.id))).events.at(-1).source,'uniform');
});

test('Same-day lessons use the visible journal order, including a legacy lesson without a number',async()=>{
  await db.clearAll();await S.load();
  const c=await S.addClass('7А'),p=await S.addStudent(c.id,'Тестовый ученик',1);
  const a=await S.addLesson(c.id,'2026-12-01'),b=await S.addLesson(c.id,'2026-12-01',null,'',{slot:2});
  await S.setMark(p.id,b.id,{uniform:true});
  await S.setMark(p.id,a.id,{uniform:true});
  assert.equal(S.state.marks.find(m=>m.lessonId===a.id).uniform,'warning');
  assert.equal(S.state.marks.find(m=>m.lessonId===b.id).uniform,'penalty');
});
