import test from 'node:test';
import assert from 'node:assert/strict';
import data from '../js/training-catalog-data.js';
import {catalogEntries,filterTrainingRows,templatePlan,trainingSource,participantNotice,liveSnapshot,remainingMs,clockLabel} from '../js/training-studio.js';
import {catalog} from '../js/health.js';
const rows=catalogEntries(data);
test('catalog preserves 400 unique exercises, 48 editorial recommendations and 108 scene templates',()=>{
  assert.equal(rows.length,400);
  assert.equal(new Set(rows.map(r=>r.id)).size,400);
  assert.equal(new Set(rows.map(r=>r.name)).size,400);
  assert.equal(data.categories.length,12);
  assert.equal(Object.keys(data.scenes).length,108);
  assert.equal(rows.filter(r=>r.featured).length,48);
  assert.equal(new Set(rows.filter(r=>r.featured).map(r=>r.featuredRank)).size,48);
  for(const r of rows){
    assert.ok(r.scene&&r.description&&r.catalogItem.coachingCue&&r.catalogItem.safety);
    assert.ok(r.catalogItem.participants.min<=r.catalogItem.participants.max);
    assert.ok(catalog.some(a=>a.id===r.activityId));assert.ok(r.name.length<=200);
    assert.equal(r.catalogItem.reviewStatus,'draft_coach_review');
  }
});
test('recommendations are prioritized in every filtered view without mutating input',()=>{
  const before=rows.map(r=>r.id);
  for(const category of ['',...data.categories.map(x=>x.id)]){
    const hits=filterTrainingRows(rows,{category});
    const featured=hits.filter(r=>r.featured);
    assert.deepEqual(hits.slice(0,featured.length),featured);
    assert.deepEqual(featured.map(r=>r.featuredRank),featured.map(r=>r.featuredRank).sort((a,b)=>a-b));
  }
  assert.equal(filterTrainingRows(rows,{featuredOnly:true}).length,48);
  assert.ok(filterTrainingRows(rows,{query:'прием'}).length);
  assert.ok(filterTrainingRows(rows,{level:'2'}).every(r=>r.catalogItem.level===2));
  assert.deepEqual(rows.map(r=>r.id),before);
});
test('all 15 templates resolve against the catalog and fit their exact duration',()=>{
  assert.equal(data.templates.length,15);
  for(const t of data.templates){
    const plan=templatePlan(t,rows);
    assert.equal(plan.exercises.reduce((n,x)=>n+x.minutes,0),t.durationMinutes);
    for(const x of plan.exercises)assert.ok(trainingSource(rows,x));
  }
  assert.throws(()=>templatePlan({items:[{exerciseId:'missing',minutes:1}]},rows));
});
test('source resolution keeps explicit matches, rejects ambiguous names and handles saved legacy records',()=>{
  const r=rows[0],x={name:r.name,activityId:r.activityId,minutes:r.minutes};
  assert.equal(trainingSource(rows,x),r);
  const duplicated=[...rows,{...r,id:'local'}];
  assert.equal(trainingSource(duplicated,x),null);
  assert.equal(trainingSource(duplicated,{...x,sourceId:r.id}),r);
  assert.equal(trainingSource(rows,{...x,name:'Изменено',sourceId:r.id}),null);
  assert.ok(participantNotice(r,0));assert.equal(participantNotice(r,r.catalogItem.participants.min),'');
});
test('live snapshot is independent of edits and time uses a deadline',()=>{
  const plan=[{name:'Подача',minutes:10}];
  const snapshot=liveSnapshot(plan);plan[0].name='Другое';assert.equal(snapshot[0].name,'Подача');
  assert.throws(()=>liveSnapshot([]));assert.throws(()=>liveSnapshot([{name:'',minutes:2}]));
  assert.throws(()=>liveSnapshot([{name:'A',minutes:601}]));
  assert.equal(remainingMs(2000,2500),0);assert.equal(clockLabel(61001),'1:02');assert.equal(clockLabel(0),'0:00');
});

import {validateWorkRecord} from '../js/workbench.js';
import {workExercise,catalogTopicFromWorkId} from '../js/training-studio.js';
import {trainingRecommendations} from '../js/match-tactics.js';
test('all catalog cards can be used as strict workbench snapshots',()=>{
  const work=rows.map(workExercise);
  for(const entry of work){assert.doesNotThrow(()=>validateWorkRecord(entry));assert.ok(catalogTopicFromWorkId(entry.id));}
  assert.equal(new Set(work.map(e=>e.id)).size,400);
  const rec=trainingRecommendations({detailed:10,rallies:20,errors:[{kind:'serveError',count:3}]},work);
  assert.equal(rec.length,1);assert.equal(rec[0].exercises.length,5);
  assert.ok(rec[0].exercises.every(e=>catalogTopicFromWorkId(e.id)==='serve'));
  assert.equal(trainingRecommendations({detailed:9,rallies:20,errors:[{kind:'serveError',count:3}]},work).length,0);
});
