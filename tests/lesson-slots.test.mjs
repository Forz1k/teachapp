import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import * as db from '../js/db.js';
import * as S from '../js/store.js';
import * as M from '../js/model.js';
import {validateBackup,BACKUP_VERSION} from '../js/backup.js';
test('double lessons preserve legacy IDs, separate marks and reject duplicate slots',async()=>{
 await db.replaceAll(Object.fromEntries(Object.keys(db.SCHEMA).map(k=>[k,[]])));await db.put('meta',M.defaultSettings());await db.put('classes',{id:'c',name:'7А'});await db.put('students',{id:'s',classId:'c',fullName:'Synthetic student',number:1});await S.load();
 const date='2026-09-01',first=await S.addLesson('c',date);
 await S.setMark('s',first.id,{value:'5'});
 const rows=[{id:'r1',classId:'c',slot:2,time:'09:00'},{id:'r2',classId:'c',slot:3,time:'10:00'}];
 assert.equal(M.matchScheduledLessons(rows,[first]).get('r1').id,first.id);
 const second=await S.addLesson('c',date,null,'',{slot:3,time:'10:00'});
 assert.notEqual(second.id,first.id);
 assert.equal((await S.addLesson('c',date,null,'',{slot:3})).id,second.id);
 await assert.rejects(S.addLesson('c',date),/несколько уроков/);
 await S.setMark('s',second.id,{value:'3'});
 assert.equal(S.markMap('c').get(first.id+'|s').value,'5');
 assert.equal(S.markMap('c').get(second.id+'|s').value,'3');
 await S.updateLesson(first.id,{slot:2});
 await assert.rejects(S.updateLesson(second.id,{slot:2}),/таким номером/);
 await S.load();assert.deepEqual(S.lessonsOfClass('c').map(l=>l.id),[first.id,second.id]);
 assert.equal(M.matchScheduledLessons(rows,S.lessonsOfClass('c')).get('r2').id,second.id);
 const data=await db.dumpAll();validateBackup({app:'teachapp',version:BACKUP_VERSION,data});
 data.lessons.push({...data.lessons[1],id:'dup'});assert.throws(()=>validateBackup({app:'teachapp',version:BACKUP_VERSION,data}),/Повтор номера/);
 await S.updateLesson(second.id,{date:'2026-09-02'});assert.equal(S.markMap('c').get(second.id+'|s').value,'3');
});
test('planner creates only the missing scheduled slot without duplicating legacy lesson',()=>{
 const date='2026-09-01',rules=[{id:'a',classId:'c',weekday:M.weekdayOf(date),slot:2,time:'09:00'},{id:'b',classId:'c',weekday:M.weekdayOf(date),slot:3,time:'10:00'}];
 const entries=M.planLessonEntries({classId:'c',from:date,to:date,rules,overrides:[],holidays:[],days:new Set()});
 assert.deepEqual(entries.map(r=>r.slot),[2,3]);
 assert.deepEqual(M.missingLessonEntries(entries,[{id:'legacy',classId:'c',date}]).map(r=>r.slot),[3]);
 assert.deepEqual(M.missingLessonEntries(entries,[{id:'legacy',classId:'c',date},{id:'explicit',classId:'c',date,slot:3}]),[]);
});

test('bulk planner stores the start of timetable ranges for 22 lessons and retains the original schedule',async()=>{
 await db.replaceAll(Object.fromEntries(Object.keys(db.SCHEMA).map(k=>[k,[]])));
 await db.put('meta',M.defaultSettings());
 await db.put('classes',{id:'c',name:'6_2'});
 await S.load();
 const rules=[{id:'tue',classId:'c',weekday:2,slot:'2',time:'08:30-09:15'},{id:'thu',classId:'c',weekday:4,slot:3,time:'10.00 – 10.45'}];
 const args={classId:'c',from:'2026-09-01',to:'2026-11-15',rules,overrides:[],holidays:[{from:'2026-11-16',to:'2026-11-22'}],days:new Set()};
 const ktp=await S.addKtp({name:'Synthetic plan',classIds:['c']});
 for(let i=1;i<=22;i++)await S.addTopic('Topic '+i,i,ktp.id);
 const topics=S.topicsForClass('c');
 const entries=M.missingLessonEntries(M.planLessonEntries(args),S.lessonsOfClass('c'));
 assert.equal(entries.length,22);
 for(const [i,row] of entries.entries()){
  assert.ok(M.validLessonSlot(row.slot)&&M.validLessonTime(row.time));
  await S.addLesson('c',row.date,topics[i].id,'',{slot:row.slot,time:row.time});
 }
 await S.load();
 assert.equal(S.lessonsOfClass('c').length,22);
 assert.deepEqual(S.lessonsOfClass('c').map(l=>l.topicId),topics.map(t=>t.id));
 assert.deepEqual(S.lessonsOfClass('c').slice(0,2).map(l=>[l.slot,l.time]),[[2,'08:30'],[3,'10:00']]);
 assert.equal(rules[0].time,'08:30-09:15');
 assert.deepEqual(M.missingLessonEntries(M.planLessonEntries(args),S.lessonsOfClass('c')),[]);
});
test('planner normalizes moved and added ranges but leaves invalid data detectable',()=>{
 const date='2026-09-01',classId='c';
 const rules=[{id:'r',classId,weekday:2,slot:1,time:'08:00-08:45'}];
 const args={classId,from:date,to:date,rules,holidays:[],days:new Set(),overrides:[
 {id:'move',date,ruleId:'r',action:'move',slot:2,time:'09:00-09:45'},
 {id:'extra',date,action:'add',classId,slot:3,time:'10:00-10:45'}
 ]};
 assert.deepEqual(M.planLessonEntries(args).map(r=>[r.slot,r.time]),[[2,'09:00'],[3,'10:00']]);
 assert.deepEqual(M.planLessonEntries({...args,holidays:[{from:date,to:date}]}),[]);
 for(const time of ['08:30-25:15','10:00-09:00','bad']){
  const row=M.planLessonEntries({...args,overrides:[],rules:[{...rules[0],time}]})[0];
  assert.equal(M.validLessonTime(row.time),false);
 }
});
