import test from 'node:test';import assert from 'node:assert/strict';import {filterJournalLessons,periodMarks} from '../js/journal-filters.js';
const rows=[{id:'a',date:'2026-11-24',topicId:'t',held:true},{id:'b',date:'2026-11-25',slot:1},{id:'c',date:'2026-11-25',slot:2,topicId:'t',held:true},{id:'d',date:'2026-11-26'}],ctx={today:'2026-11-25',topics:new Map([['t',{name:'Волейбол'}]])};
test('filters preserve double lessons, match topic and distinguish past and future',()=>{assert.deepEqual(filterJournalLessons(rows,{status:'today'},ctx).map(x=>x.id),['b','c']);assert.deepEqual(filterJournalLessons(rows,{status:'pending'},ctx).map(x=>x.id),['b']);assert.deepEqual(filterJournalLessons(rows,{status:'held',query:'волей'},ctx).map(x=>x.id),['a','c']);assert.deepEqual(filterJournalLessons(rows,{status:'future'},ctx).map(x=>x.id),['d']);assert.deepEqual(filterJournalLessons(rows,{from:'2026-11-26',to:'2026-11-25'},ctx),[]);});
test('period average is independent of visible lessons',()=>{const marks=new Map([['a|p',{value:'5'}],['c|p',{value:'3'}]]);assert.equal(periodMarks(rows,marks,'p'),4);assert.equal(periodMarks(rows,marks,'missing'),null);});

test('Journal density is device-local, validated, and defaults safely',async()=>{
 const {readJournalDensity,saveJournalDensity}=await import('../js/journal-filters.js');const map=new Map(),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};
 assert.equal(readJournalDensity(storage),'standard');assert.equal(saveJournalDensity('compact',storage),'compact');assert.equal(readJournalDensity(storage),'compact');
 assert.throws(()=>saveJournalDensity('unknown',storage));map.set('teachapp.journal.density','bad');assert.equal(readJournalDensity(storage),'standard');
});

import {planJournalPaste} from '../js/journal-filters.js';
test('Journal TSV respects explicit anchor and preserves blanks and same-day lesson IDs',()=>{const pupils=[{id:'p',fullName:'P'},{id:'q',fullName:'Q'}],plan=planJournalPaste('5\t\n\tН\n',pupils,rows,{studentId:'p',lessonId:'b'});assert.deepEqual(plan.entries.map(x=>[x.studentId,x.lessonId,x.value]),[['p','b','5'],['q','c','Н']]);assert.throws(()=>planJournalPaste('5\t4\n3',pupils,rows,{studentId:'p',lessonId:'b'}));assert.throws(()=>planJournalPaste('5\t4',pupils,rows,{studentId:'p',lessonId:'d'}));assert.throws(()=>planJournalPaste('=SUM(A1)',pupils,rows,{studentId:'p',lessonId:'b'}));});

import {journalAttendanceSnapshot,journalRefreshPlan} from '../js/journal-filters.js';
import {buildAttendanceIndex} from '../js/attendance-index.js';
test('Journal incremental attendance refresh scopes ordinary edits and invalidates shared evidence and filters',()=>{
 const today='2026-11-25',lessons=[{id:'a',date:'2026-11-20'},{id:'b',date:'2026-11-21',held:true},{id:'c',date:'2026-11-26'}],students=Array.from({length:30},(_,i)=>({id:'p'+i}));
 const marks=[{lessonId:'b',studentId:'p0',value:'4',source:'manual'}],snapshot=(date=today)=>{const a=buildAttendanceIndex(lessons,lessons,marks,[],date);return {a,s:journalAttendanceSnapshot(lessons,a.held,date)};};
 const before=snapshot();marks[0].value='5';const edit=snapshot(),plan=journalRefreshPlan(before.s,edit.s,students,['p0','p0','outside']);
 assert.equal(plan.rebuild,false);assert.deepEqual(plan.rows,['p0']);assert.equal(plan.changed.size,2);
 for(const st of students.slice(1))assert.deepEqual(before.a.forStudents([st]),edit.a.forStudents([st]));
 marks.push({lessonId:'a',studentId:'p0',value:'5',source:'manual'});const first=snapshot();
 assert.deepEqual(journalRefreshPlan(edit.s,first.s,students,['p0']).rows,students.map(s=>s.id));
 assert.equal(first.a.forStudents([students[1]]).unknown,2);assert.equal(edit.a.forStudents([students[1]]).unknown,1);
 for(const status of ['held','pending'])assert.equal(journalRefreshPlan(edit.s,first.s,students,['p0'],status).rebuild,true);
 assert.equal(journalRefreshPlan(edit.s,first.s,students,['p0'],'all').rebuild,false);
 marks.pop();const removed=snapshot();assert.deepEqual(journalRefreshPlan(first.s,removed.s,students,['p0']).rows,students.map(s=>s.id));
 assert.equal(journalRefreshPlan(removed.s,snapshot('2026-11-26').s,students,['p0']).rebuild,true);
});

import {journalSwipeAxis} from '../js/journal-filters.js';
import {readLastSchoolClass,saveLastSchoolClass} from '../js/design.js';
test('Journal swipe leaves taps and ambiguous diagonals alone, and recognizes a deliberate swipe either way',()=>{
 assert.equal(journalSwipeAxis(9,-9),null);
 for(const [x,y] of [[15,19],[-14,-10],[30,-31],[2,-10],[10,10]])assert.equal(journalSwipeAxis(x,y),'y');
 for(const [x,y] of [[18,3],[-32,-11],[-10,0]])assert.equal(journalSwipeAxis(x,y),'x');
});
test('Last school class is an optional device-only preference checked against available classes',()=>{
 const map=new Map(),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)},classes=[{id:'a',name:'6-2'},{id:'b',name:'7-5'}];
 assert.equal(readLastSchoolClass(classes,storage),null);
 saveLastSchoolClass('b',storage);
 assert.deepEqual([...map.values()],['b']);
 assert.equal(readLastSchoolClass(classes,storage),'b');
 assert.equal(readLastSchoolClass(classes.slice(0,1),storage),null);
 assert.equal(readLastSchoolClass(classes,{getItem(){throw Error('blocked');}}),null);
 assert.doesNotThrow(()=>saveLastSchoolClass('a',{setItem(){throw Error('blocked');}}));
});

test('journal header preserves the real bell range or the school 40-minute fallback', async()=>{
 const {journalLessonHeading}=await import('../js/journal-filters.js');
 const lesson={date:'2026-12-03',classId:'7-5',slot:10,time:'15:50'};
 const schedule=[{classId:'7-5',slot:10,time:'15:50 – 16:35'},{classId:'other',slot:10,time:'15:50-16:20'}];
 assert.deepEqual(journalLessonHeading(lesson,schedule),{date:'03.12',time:'15:50 – 16:35'});
 assert.equal(journalLessonHeading({...lesson,time:'16:00'},schedule).time,'16:00 – 16:40');
 assert.equal(journalLessonHeading({...lesson,slot:9},schedule).time,'15:50 – 16:30');
 assert.equal(journalLessonHeading({...lesson,time:'14:00-14:35'},schedule).time,'14:00 – 14:35');
 assert.equal(journalLessonHeading({...lesson,time:''},schedule).time,'—');
 assert.equal(journalLessonHeading({...lesson,time:'23:55'},schedule).time,'23:55 – …');
});
